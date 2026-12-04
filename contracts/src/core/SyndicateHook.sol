// Layout of Contract:
// version
// imports
// errors
// interfaces, libraries, contracts
// Type declarations
// State variables
// Events
// Modifiers
// Functions

// Layout of Functions:
// constructor
// receive function (if exists)
// fallback function (if exists)
// external
// public
// internal
// private
// internal & private view & pure functions
// external & public view & pure functions

// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BaseHook} from "@openzeppelin/uniswap-hooks/base/BaseHook.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {BalanceDelta, BalanceDeltaLibrary} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {BeforeSwapDelta, BeforeSwapDeltaLibrary} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {SwapParams, ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";

import {Action, ExitReason, SyndicateHookData} from "../libraries/SyndicateTypes.sol";
import {PriceMath} from "../libraries/PriceMath.sol";

error SyndicateHook__OnlyDeployer();
error SyndicateHook__ZeroAddress();
error SyndicateHook__RouterAlreadySet();
error SyndicateHook__MissingAction();
error SyndicateHook__InvalidAction(Action action);
error SyndicateHook__SyndicateAlreadyOpen(uint256 syndicateId);
error SyndicateHook__SyndicateNotOpen(uint256 syndicateId);
error SyndicateHook__PriceDeviation(uint160 sqrtPriceX96, uint160 snapshotSqrtPriceX96);
error SyndicateHook__RangeExcludesPrice(int24 tick, int24 tickLower, int24 tickUpper);
error SyndicateHook__RebalanceCooldown(uint256 readyAt);

/**
 * @title SyndicateHook
 * @author Muzammil Quraishi
 * @notice The referee of Syndicate, copy-LP for Uniswap v4: a leader opens a position with his own capital and
 * followers join it. The router keeps the books; this hook enforces the rules on every pool action
 * (DESIGN_PROBLEMS.md P11):
 *  1. Block-start snapshot: the first hook call in each block stores the price, tick and active liquidity before
 *     any in-block manipulation. The router values joins with it (P19); the hook checks Syndicate adds against it.
 *  2. Mandatory rules for Syndicate positions (`sender == router`): every call carries a valid action label, adds
 *     are price-checked, and rebalances must contain the current tick and respect a cooldown (P13).
 *  3. History (P17, P24): per Syndicate (tokens in/out, fees, rebalances, follower joins, exit reason, net result
 *     vs HODL) and per leader, so followers can browse leaders before joining.
 * Other LPs and swappers use the pool normally; for them the hook only takes the snapshot.
 * @dev No delta-returning permissions are enabled, so the hook can never move anyone's funds.
 * The snapshot lives in regular storage, not transient storage: it must survive across transactions in a block.
 */
contract SyndicateHook is BaseHook {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;
    using BalanceDeltaLibrary for BalanceDelta;

    /*//////////////////////////////////////////////////////////////
                            TYPE DECLARATIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice A pool's state at the start of a block.
     * @dev Packed: blockNumber (64) + sqrtPriceX96 (160) + tick (24) = 248 bits in one slot; liquidity in a second.
     */
    struct Snapshot {
        uint64 blockNumber;
        uint160 sqrtPriceX96;
        int24 tick;
        uint128 liquidity;
    }

    /**
     * @notice The verifiable history of one Syndicate, measured at the position level (the leader manages the
     * whole position).
     * @dev `netVsHodl` is in token1 units and set when the Syndicate closes.
     */
    struct SyndicateRecord {
        address leader;
        uint64 openedAt;
        uint64 closedAt;
        uint32 rebalanceCount;
        uint32 followerJoins;
        ExitReason exitReason;
        PoolId poolId;
        uint128 amount0In;
        uint128 amount1In;
        uint128 amount0Out;
        uint128 amount1Out;
        uint128 fees0;
        uint128 fees1;
        uint64 lastRebalanceAt;
        int256 netVsHodl;
    }

    /// @notice A leader's track record across all of their Syndicates.
    struct LeaderStats {
        uint32 syndicatesOpened;
        uint32 syndicatesClosed;
        uint32 followerJoins;
        uint32 autoExits;
        int256 sumNetVsHodl;
    }

    /*//////////////////////////////////////////////////////////////
                            STATE VARIABLES
    //////////////////////////////////////////////////////////////*/

    uint256 private constant BPS = 10_000;
    uint256 private constant HOOK_DATA_LENGTH = 96; // abi.encode(Action, uint256, address)

    /// @dev Max |sqrtPrice − block-start sqrtPrice| on Syndicate adds, in bps of the snapshot sqrtPrice.
    uint16 private immutable i_maxSqrtPriceDeviationBps;
    /// @dev Minimum seconds between two rebalances of the same Syndicate.
    uint32 private immutable i_rebalanceCooldown;
    /// @dev The only account allowed to wire the router.
    address private immutable i_deployer;

    /// @dev The only sender whose positions are Syndicate positions. Set once (circular deploy dependency).
    address private s_router;
    mapping(PoolId poolId => Snapshot snapshot) internal s_snapshots;
    mapping(uint256 syndicateId => SyndicateRecord record) internal s_syndicates;
    mapping(address leader => LeaderStats stats) internal s_leaderStats;

    /*//////////////////////////////////////////////////////////////
                                EVENTS
    //////////////////////////////////////////////////////////////*/

    event RouterSet(address indexed router);
    event SnapshotTaken(PoolId indexed poolId, uint64 blockNumber, uint160 sqrtPriceX96, int24 tick, uint128 liquidity);
    event SyndicateOpened(
        uint256 indexed syndicateId, address indexed leader, PoolId indexed poolId, uint128 amount0, uint128 amount1
    );
    event SyndicateJoined(uint256 indexed syndicateId, address indexed actor, uint128 amount0, uint128 amount1);
    event SyndicateRebalanced(uint256 indexed syndicateId, int24 tickLower, int24 tickUpper);
    event SyndicateClosed(uint256 indexed syndicateId, address indexed leader, ExitReason reason, int256 netVsHodl);

    /*//////////////////////////////////////////////////////////////
                                FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @param poolManager_ The Uniswap v4 PoolManager.
     * @param deployer The account allowed to call `setRouter` once.
     * @param maxSqrtPriceDeviationBps Max sqrtPrice deviation from the block-start snapshot on Syndicate adds, in bps.
     * 100 bps on sqrtPrice ≈ 2% on price: room for an action's own swap impact, not for manipulation.
     * @param rebalanceCooldown Minimum seconds between rebalances of one Syndicate.
     * @dev The deployment address must encode this hook's permissions (BaseHook validates it).
     */
    constructor(IPoolManager poolManager_, address deployer, uint16 maxSqrtPriceDeviationBps, uint32 rebalanceCooldown)
        BaseHook(poolManager_)
    {
        if (deployer == address(0)) revert SyndicateHook__ZeroAddress();
        i_deployer = deployer;
        i_maxSqrtPriceDeviationBps = maxSqrtPriceDeviationBps;
        i_rebalanceCooldown = rebalanceCooldown;
    }

    /*//////////////////////////////////////////////////////////////
                            EXTERNAL FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Wires the Syndicate router. Callable once, by the deployer.
     * @dev The hook address must be mined before the router exists, so the link is set after both are deployed.
     * @param router The SyndicateRouter address.
     */
    function setRouter(address router) external {
        if (msg.sender != i_deployer) revert SyndicateHook__OnlyDeployer();
        if (router == address(0)) revert SyndicateHook__ZeroAddress();
        if (s_router != address(0)) revert SyndicateHook__RouterAlreadySet();
        s_router = router;
        emit RouterSet(router);
    }

    /**
     * @notice Returns this block's block-start snapshot, taking it if nobody has touched the pool yet this block.
     * @dev Safe for anyone to call: every price or liquidity change passes through this hook's before-callbacks
     * first, so if no snapshot exists for this block, the live state is the block-start state.
     * @param key The pool.
     * @return The block-start snapshot.
     */
    function snapshot(PoolKey calldata key) external returns (Snapshot memory) {
        return _takeSnapshot(key.toId());
    }

    /**
     * @notice Like `snapshot`, but returns only the block-start price and active liquidity as plain values.
     * @param key The pool.
     * @return sqrtPriceX96 The block-start sqrt price.
     * @return liquidity The block-start active liquidity.
     */
    function snapshotPrice(PoolKey calldata key) external returns (uint160 sqrtPriceX96, uint128 liquidity) {
        Snapshot memory snap = _takeSnapshot(key.toId());
        return (snap.sqrtPriceX96, snap.liquidity);
    }

    /*//////////////////////////////////////////////////////////////
                            INTERNAL FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /// @inheritdoc BaseHook
    /// @dev Snapshot only. Never alters the swap.
    function _beforeSwap(address, PoolKey calldata key, SwapParams calldata, bytes calldata)
        internal
        override
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        _takeSnapshot(key.toId());
        return (this.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
    }

    /// @inheritdoc BaseHook
    /// @dev Snapshot, then for router adds: price check (P13 cap 3) and, for rebalances, range + cooldown (caps 1, 2).
    function _beforeAddLiquidity(
        address sender,
        PoolKey calldata key,
        ModifyLiquidityParams calldata params,
        bytes calldata hookData
    ) internal override returns (bytes4) {
        PoolId poolId = key.toId();
        Snapshot memory snap = _takeSnapshot(poolId);
        if (sender != s_router) return this.beforeAddLiquidity.selector;

        (Action action, uint256 syndicateId,) = _decode(hookData);
        if (action != Action.OPEN && action != Action.JOIN && action != Action.REBALANCE_ADD) {
            revert SyndicateHook__InvalidAction(action);
        }

        (uint160 sqrtPriceX96, int24 tick,,) = poolManager.getSlot0(poolId);
        _checkDeviation(sqrtPriceX96, snap.sqrtPriceX96);

        if (action == Action.OPEN) {
            if (s_syndicates[syndicateId].openedAt != 0) revert SyndicateHook__SyndicateAlreadyOpen(syndicateId);
        } else if (action == Action.REBALANCE_ADD) {
            SyndicateRecord storage rec = _requireOpen(syndicateId);
            if (tick < params.tickLower || tick >= params.tickUpper) {
                revert SyndicateHook__RangeExcludesPrice(tick, params.tickLower, params.tickUpper);
            }
            uint256 readyAt = uint256(rec.lastRebalanceAt) + i_rebalanceCooldown;
            if (rec.lastRebalanceAt != 0 && block.timestamp < readyAt) {
                revert SyndicateHook__RebalanceCooldown(readyAt);
            }
            rec.lastRebalanceAt = uint64(block.timestamp);
            rec.rebalanceCount++;
            emit SyndicateRebalanced(syndicateId, params.tickLower, params.tickUpper);
        } else {
            _requireOpen(syndicateId);
        }
        return this.beforeAddLiquidity.selector;
    }

    /// @inheritdoc BaseHook
    /// @dev Opens the record on OPEN; counts tokens in on OPEN and JOIN; records fees on every router add.
    function _afterAddLiquidity(
        address sender,
        PoolKey calldata key,
        ModifyLiquidityParams calldata,
        BalanceDelta delta,
        BalanceDelta feesAccrued,
        bytes calldata hookData
    ) internal override returns (bytes4, BalanceDelta) {
        if (sender != s_router) return (this.afterAddLiquidity.selector, BalanceDeltaLibrary.ZERO_DELTA);

        (Action action, uint256 syndicateId, address actor) = _decode(hookData);
        // Principal is negative (owed to the pool), net of any fees realized by the same modification.
        uint128 in0 = _abs(delta.amount0() - feesAccrued.amount0());
        uint128 in1 = _abs(delta.amount1() - feesAccrued.amount1());

        if (action == Action.OPEN) {
            SyndicateRecord storage rec = s_syndicates[syndicateId];
            rec.leader = actor;
            rec.openedAt = uint64(block.timestamp);
            rec.poolId = key.toId();
            rec.amount0In = in0;
            rec.amount1In = in1;
            s_leaderStats[actor].syndicatesOpened++;
            emit SyndicateOpened(syndicateId, actor, rec.poolId, in0, in1);
        } else {
            SyndicateRecord storage rec = _requireOpen(syndicateId);
            _recordFees(rec, feesAccrued);
            if (action == Action.JOIN) {
                rec.amount0In += in0;
                rec.amount1In += in1;
                if (actor != rec.leader) {
                    rec.followerJoins++;
                    s_leaderStats[rec.leader].followerJoins++;
                }
                emit SyndicateJoined(syndicateId, actor, in0, in1);
            }
        }
        return (this.afterAddLiquidity.selector, BalanceDeltaLibrary.ZERO_DELTA);
    }

    /// @inheritdoc BaseHook
    /// @dev Snapshot, then for router removals: the label must be a valid removal action on an open Syndicate.
    function _beforeRemoveLiquidity(
        address sender,
        PoolKey calldata key,
        ModifyLiquidityParams calldata,
        bytes calldata hookData
    ) internal override returns (bytes4) {
        _takeSnapshot(key.toId());
        if (sender != s_router) return this.beforeRemoveLiquidity.selector;

        (Action action, uint256 syndicateId,) = _decode(hookData);
        if (
            action != Action.POKE && action != Action.REBALANCE_REMOVE && action != Action.LEAVE
                && !_isClose(action)
        ) revert SyndicateHook__InvalidAction(action);
        _requireOpen(syndicateId);
        return this.beforeRemoveLiquidity.selector;
    }

    /// @inheritdoc BaseHook
    /// @dev Records fees, tokens out (leaves and closes only) and closes the record on CLOSE_* actions.
    function _afterRemoveLiquidity(
        address sender,
        PoolKey calldata key,
        ModifyLiquidityParams calldata,
        BalanceDelta delta,
        BalanceDelta feesAccrued,
        bytes calldata hookData
    ) internal override returns (bytes4, BalanceDelta) {
        if (sender != s_router) return (this.afterRemoveLiquidity.selector, BalanceDeltaLibrary.ZERO_DELTA);

        (Action action, uint256 syndicateId,) = _decode(hookData);
        SyndicateRecord storage rec = _requireOpen(syndicateId);
        _recordFees(rec, feesAccrued);

        if (action == Action.LEAVE || _isClose(action)) {
            // Principal leaving the position. Rebalance removals move liquidity internally and don't count.
            rec.amount0Out += _abs(delta.amount0() - feesAccrued.amount0());
            rec.amount1Out += _abs(delta.amount1() - feesAccrued.amount1());
        }
        if (_isClose(action)) _close(rec, syndicateId, action, key.toId());
        return (this.afterRemoveLiquidity.selector, BalanceDeltaLibrary.ZERO_DELTA);
    }

    /**
     * @dev Stores the live pool state as this block's snapshot, unless one was already taken this block.
     * @param poolId The pool.
     * @return snap The block-start snapshot.
     */
    function _takeSnapshot(PoolId poolId) internal returns (Snapshot memory snap) {
        snap = s_snapshots[poolId];
        if (snap.blockNumber == block.number) return snap;
        snap = _liveState(poolId);
        s_snapshots[poolId] = snap;
        emit SnapshotTaken(poolId, snap.blockNumber, snap.sqrtPriceX96, snap.tick, snap.liquidity);
    }

    /**
     * @dev Closes a record: exit reason, close time and net result vs HODL, valued at the block-start price
     * (which can't be moved within the block). Updates the leader's stats.
     */
    function _close(SyndicateRecord storage rec, uint256 syndicateId, Action action, PoolId poolId) internal {
        ExitReason reason = action == Action.CLOSE_LEADER ? ExitReason.LEADER_CLOSED : ExitReason.AUTO_EXIT;

        uint160 sqrtP = s_snapshots[poolId].sqrtPriceX96;
        uint256 hodlValue = PriceMath.valueInToken1(rec.amount0In, rec.amount1In, sqrtP);
        uint256 syndicateValue =
            PriceMath.valueInToken1(uint256(rec.amount0Out) + rec.fees0, uint256(rec.amount1Out) + rec.fees1, sqrtP);
        int256 net = int256(syndicateValue) - int256(hodlValue);

        rec.closedAt = uint64(block.timestamp);
        rec.exitReason = reason;
        rec.netVsHodl = net;

        LeaderStats storage stats = s_leaderStats[rec.leader];
        stats.syndicatesClosed++;
        stats.sumNetVsHodl += net;
        if (reason == ExitReason.AUTO_EXIT) stats.autoExits++;
        emit SyndicateClosed(syndicateId, rec.leader, reason, net);
    }

    /// @dev Adds a modification's realized fees to the record.
    function _recordFees(SyndicateRecord storage rec, BalanceDelta feesAccrued) internal {
        rec.fees0 += _abs(feesAccrued.amount0());
        rec.fees1 += _abs(feesAccrued.amount1());
    }

    /*//////////////////////////////////////////////////////////////
                    INTERNAL & PRIVATE VIEW & PURE FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /// @dev The pool's current price, tick and active liquidity, stamped with this block number.
    function _liveState(PoolId poolId) internal view returns (Snapshot memory snap) {
        (uint160 sqrtPriceX96, int24 tick,,) = poolManager.getSlot0(poolId);
        snap = Snapshot({
            blockNumber: uint64(block.number),
            sqrtPriceX96: sqrtPriceX96,
            tick: tick,
            liquidity: poolManager.getLiquidity(poolId)
        });
    }

    /// @dev Returns an open record or reverts.
    function _requireOpen(uint256 syndicateId) internal view returns (SyndicateRecord storage rec) {
        rec = s_syndicates[syndicateId];
        if (rec.openedAt == 0 || rec.exitReason != ExitReason.OPEN) revert SyndicateHook__SyndicateNotOpen(syndicateId);
    }

    /// @dev Reverts if `sqrtPriceX96` is further than the cap from the block-start snapshot.
    function _checkDeviation(uint160 sqrtPriceX96, uint160 snapSqrtPriceX96) internal view {
        uint256 diff =
            sqrtPriceX96 > snapSqrtPriceX96 ? sqrtPriceX96 - snapSqrtPriceX96 : snapSqrtPriceX96 - sqrtPriceX96;
        if (diff * BPS > uint256(snapSqrtPriceX96) * i_maxSqrtPriceDeviationBps) {
            revert SyndicateHook__PriceDeviation(sqrtPriceX96, snapSqrtPriceX96);
        }
    }

    /**
     * @dev Decodes the router's label. Mandatory: a router call without a valid label reverts; it is never treated
     * as "not a Syndicate action" (the CoPool lesson).
     */
    function _decode(bytes calldata hookData)
        internal
        pure
        returns (Action action, uint256 syndicateId, address actor)
    {
        if (hookData.length != HOOK_DATA_LENGTH) revert SyndicateHook__MissingAction();
        (action, syndicateId, actor) = SyndicateHookData.decode(hookData);
        if (action == Action.NONE) revert SyndicateHook__MissingAction();
    }

    function _isClose(Action action) internal pure returns (bool) {
        return action == Action.CLOSE_LEADER || action == Action.CLOSE_AUTO_EXIT;
    }

    function _abs(int128 x) internal pure returns (uint128) {
        // forge-lint: disable-next-line(unsafe-typecast)
        return x < 0 ? uint128(-x) : uint128(x);
    }

    /*//////////////////////////////////////////////////////////////
                    EXTERNAL & PUBLIC VIEW & PURE FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice A pool's block-start snapshot without writing state.
     * @dev Returns the stored snapshot if one was taken this block, else the live state (equal, see `snapshot`).
     * @param poolId The pool.
     * @return snap The block-start snapshot.
     */
    function peekSnapshot(PoolId poolId) external view returns (Snapshot memory snap) {
        snap = s_snapshots[poolId];
        if (snap.blockNumber != block.number) snap = _liveState(poolId);
    }

    /**
     * @notice The history of one Syndicate.
     * @param syndicateId The Syndicate (same id as in the router).
     * @return The record.
     */
    function getSyndicateRecord(uint256 syndicateId) external view returns (SyndicateRecord memory) {
        return s_syndicates[syndicateId];
    }

    /**
     * @notice A leader's track record across all of their Syndicates.
     * @param leader The leader.
     * @return The leader's stats.
     */
    function getLeaderStats(address leader) external view returns (LeaderStats memory) {
        return s_leaderStats[leader];
    }

    /// @notice The SyndicateRouter whose positions this hook polices.
    function getRouter() external view returns (address) {
        return s_router;
    }

    /// @notice The account allowed to wire the router.
    function getDeployer() external view returns (address) {
        return i_deployer;
    }

    /// @notice Max sqrtPrice deviation from the block-start snapshot on Syndicate adds, in bps.
    function getMaxSqrtPriceDeviationBps() external view returns (uint16) {
        return i_maxSqrtPriceDeviationBps;
    }

    /// @notice Minimum seconds between rebalances of one Syndicate.
    function getRebalanceCooldown() external view returns (uint32) {
        return i_rebalanceCooldown;
    }

    /// @inheritdoc BaseHook
    function getHookPermissions() public pure override returns (Hooks.Permissions memory) {
        return Hooks.Permissions({
            beforeInitialize: false,
            afterInitialize: false,
            beforeAddLiquidity: true, // snapshot + Syndicate add rules
            afterAddLiquidity: true, // history: tokens in, follower joins
            beforeRemoveLiquidity: true, // snapshot + action validation
            afterRemoveLiquidity: true, // history: tokens out, fees, close
            beforeSwap: true, // snapshot only
            afterSwap: false,
            beforeDonate: false,
            afterDonate: false,
            beforeSwapReturnDelta: false,
            afterSwapReturnDelta: false,
            afterAddLiquidityReturnDelta: false,
            afterRemoveLiquidityReturnDelta: false
        });
    }
}
