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

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams, ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TransientStateLibrary} from "@uniswap/v4-core/src/libraries/TransientStateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {SqrtPriceMath} from "@uniswap/v4-core/src/libraries/SqrtPriceMath.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {LiquidityAmounts} from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";
import {CurrencySettler} from "@openzeppelin/uniswap-hooks/utils/CurrencySettler.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";

import {SyndicateHook} from "./SyndicateHook.sol";
import {Action, SyndicateHookData} from "../libraries/SyndicateTypes.sol";
import {PriceMath} from "../libraries/PriceMath.sol";

error SyndicateRouter__NotPoolManager();
error SyndicateRouter__WrongHook();
error SyndicateRouter__NativeCurrencyUnsupported();
error SyndicateRouter__InvalidParams();
error SyndicateRouter__NotLeader();
error SyndicateRouter__SyndicateNotOpen(uint256 syndicateId);
error SyndicateRouter__InsufficientShares(uint256 requested, uint256 available);
error SyndicateRouter__CapacityReached(uint256 leaderShares, uint256 totalSharesAfter, uint16 minSkinBps);
error SyndicateRouter__SharesBelowMinimum(uint256 shares, uint256 minShares);
error SyndicateRouter__InsufficientLiquidity(uint128 liquidity, uint128 minLiquidity);
error SyndicateRouter__FeeAboveLimit(uint16 cutBps, uint16 maxCutBps);
error SyndicateRouter__BelowMinimumJoin(uint256 value, uint256 minJoinValue);
error SyndicateRouter__NotOrderBook();
error SyndicateRouter__NotDeployer();
error SyndicateRouter__OrderBookAlreadySet();
error SyndicateRouter__ZeroAddress();

/**
 * @title SyndicateRouter
 * @author Muzammil Quraishi
 * @notice A market for Uniswap v4 liquidity management with skin in the game.
 *  - Managers (leaders) open Syndicates: one v4 position funded with their own capital, a minimum skin fixed for
 *    the Syndicate's life, and public terms (fee, minimum join) for new followers, editable at any time.
 *  - Followers join a Syndicate on its public terms, or post an order in the SyndicateOrderBook with their own
 *    terms; a manager fills it there, which opens a Syndicate here (`openFor`) with them as first follower at
 *    their own fee (`joinFor`).
 * Everyone in a Syndicate shares the same position and the same impermanent loss. Each follower's fee is locked
 * when they join (DESIGN_PROBLEMS.md P25–P29).
 * @notice This contract keeps the books: one v4 position per Syndicate (salt = syndicateId),
 * shares, a gross fee accumulator with per-follower fees, per-share payouts at close and claimable balances.
 * SyndicateHook enforces the rules on every pool action and records every manager's history.
 * @dev Invariant: token balance ≥ Σ idle dust + Σ claimable balances + Σ followers' unsettled
 * fees (gross) + Σ followers' close payouts. Every PoolManager call is labelled for the hook. ERC-20 pools only.
 */
contract SyndicateRouter is IUnlockCallback, ReentrancyGuardTransient {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;
    using TransientStateLibrary for IPoolManager;
    using CurrencySettler for Currency;
    using SafeERC20 for IERC20;

    /*//////////////////////////////////////////////////////////////
                            TYPE DECLARATIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice A manager's terms for new followers. Editable at any time; followers keep the fee they joined with.
     * @param cutBps Share of a new follower's fees paid to the manager (1_500 = 15%).
     * @param minJoinValue Minimum value a new follower must add, in token1 units at the block-start price.
     */
    struct PublicTerms {
        uint16 cutBps;
        uint128 minJoinValue;
    }

    /**
     * @notice Everything a manager provides to open a Syndicate (directly, or by filling an order).
     * @param amount0 Manager's currency0.
     * @param amount1 Manager's currency1.
     * @param minSkinBps Minimum share of the position the manager always holds (3_000 = 30%). Fixed for life.
     * @param minLiquidity Slippage limit on the manager's own add.
     */
    struct OpenParams {
        uint128 amount0;
        uint128 amount1;
        int24 tickLower;
        int24 tickUpper;
        uint16 minSkinBps;
        uint128 minLiquidity;
        PublicTerms publicTerms;
    }

    /**
     * @notice A join request.
     * @param amount0 currency0 to add.
     * @param amount1 currency1 to add.
     * @param minShares Slippage limit: the minimum shares to receive.
     * @param maxCutBps The highest public fee the caller accepts; the join reverts if it's higher (P27).
     */
    struct JoinParams {
        uint128 amount0;
        uint128 amount1;
        uint128 minShares;
        uint16 maxCutBps;
    }




    /**
     * @notice One manager's shared position.
     * @param minSkinBps Minimum share of the position the manager always holds. Fixed for the Syndicate's life.
     * @param publicTerms Terms for new followers (P27).
     * @param totalShares Manager's and followers' shares; the position's liquidity is split pro-rata by them.
     * @param idle0 Leftover dust owned pro-rata (P14).
     * @param accGross0X128 Followers' gross fees per follower share, X128 (P20, P25).
     * @param closePerShare0X128 Followers' principal per follower share at close, X128 (P22).
     */
    struct Syndicate {
        address leader;
        bool open;
        uint16 minSkinBps;
        int24 tickLower;
        int24 tickUpper;
        uint128 liquidity;
        uint128 totalShares;
        uint128 leaderShares;
        uint128 idle0;
        uint128 idle1;
        PublicTerms publicTerms;
        uint256 accGross0X128;
        uint256 accGross1X128;
        uint256 closePerShare0X128;
        uint256 closePerShare1X128;
        PoolKey key;
    }

    /**
     * @notice A follower's stake in a Syndicate.
     * @param cutBps The fee this follower pays, locked at their first join (P25).
     * @param debt0 Gross fees already accounted for: `shares × accGross0X128 / 2^128` at the last settlement.
     */
    struct Follower {
        uint128 shares;
        uint16 cutBps;
        uint256 debt0;
        uint256 debt1;
    }

    /// @dev Inputs to the shared swap-and-add path (a struct keeps the stack shallow).
    struct AddParams {
        uint256 syndicateId;
        uint256 amount0;
        uint256 amount1;
        int24 tickLower;
        int24 tickUpper;
        uint128 minLiquidity;
        Action action;
        address actor;
    }

    /// @dev Scratch values for a join's pricing.
    struct JoinScratch {
        uint160 sqrtP;
        uint256 valueBefore;
        uint256 valueAdded;
        uint128 liquidityAdded;
        uint256 left0;
        uint256 left1;
    }

    /// @dev Operations dispatched inside `unlockCallback`.
    enum Op {
        OPEN,
        JOIN,
        REBALANCE,
        POKE,
        LEAVE,
        CLOSE
    }

    /*//////////////////////////////////////////////////////////////
                            STATE VARIABLES
    //////////////////////////////////////////////////////////////*/

    uint16 private constant BPS = 10_000;
    uint256 private constant Q128 = 1 << 128;
    /// @dev Reference liquidity used to read a range's token mix.
    uint128 private constant UNIT_LIQUIDITY = 1e18;

    IPoolManager private immutable i_poolManager;
    SyndicateHook private immutable i_hook;

    /// @dev The account allowed to wire the order book (once).
    address private immutable i_deployer;

    /// @dev The SyndicateOrderBook, the only caller of `openFor` and `joinFor`. Set once.
    address private s_orderBook;
    uint256 private s_nextSyndicateId = 1;
    mapping(uint256 syndicateId => Syndicate syndicate) internal s_syndicates;
    mapping(uint256 syndicateId => mapping(address follower => Follower stake)) internal s_followers;
    mapping(address user => mapping(Currency currency => uint256 amount)) internal s_claimable;

    /*//////////////////////////////////////////////////////////////
                                EVENTS
    //////////////////////////////////////////////////////////////*/

    event SyndicateOpened(
        uint256 indexed syndicateId, address indexed leader, PoolId indexed poolId, uint16 minSkinBps, uint128 liquidity
    );
    event PublicTermsUpdated(uint256 indexed syndicateId, uint16 cutBps, uint128 minJoinValue);
    event Joined(uint256 indexed syndicateId, address indexed user, uint128 shares, uint16 cutBps);
    event Left(uint256 indexed syndicateId, address indexed user, uint128 shares);
    event FollowerSettled(uint256 indexed syndicateId, address indexed follower, uint256 net0, uint256 net1);
    event Rebalanced(uint256 indexed syndicateId, int24 tickLower, int24 tickUpper, uint128 liquidity);
    event FeesDistributed(uint256 indexed syndicateId, uint256 fees0, uint256 fees1);
    event SyndicateClosed(uint256 indexed syndicateId, Action reason);
    event Claimed(address indexed user, Currency indexed currency, uint256 amount);
    event OrderBookSet(address indexed orderBook);

    /*//////////////////////////////////////////////////////////////
                                MODIFIERS
    //////////////////////////////////////////////////////////////*/

    modifier onlyPoolManager() {
        if (msg.sender != address(i_poolManager)) revert SyndicateRouter__NotPoolManager();
        _;
    }

    modifier onlyOrderBook() {
        if (msg.sender != s_orderBook) revert SyndicateRouter__NotOrderBook();
        _;
    }

    /*//////////////////////////////////////////////////////////////
                                FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @param poolManager The Uniswap v4 PoolManager.
     * @param hook The SyndicateHook that Syndicate pools are created with.
     */
    constructor(IPoolManager poolManager, SyndicateHook hook) {
        i_poolManager = poolManager;
        i_hook = hook;
        i_deployer = msg.sender;
    }

    /*//////////////////////////////////////////////////////////////
                    EXTERNAL FUNCTIONS: MANAGERS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice A manager opens a Syndicate with his own capital and public terms for followers.
     * @param key A pool created with the SyndicateHook (ERC-20 pair).
     * @param p The manager's capital, range, minimum skin, slippage limit and public terms.
     * @return syndicateId The new Syndicate's id.
     */
    function openSyndicate(PoolKey calldata key, OpenParams calldata p)
        external
        nonReentrant
        returns (uint256 syndicateId)
    {
        _validatePool(key);
        uint128 a0 = _pull(key.currency0, msg.sender, p.amount0);
        uint128 a1 = _pull(key.currency1, msg.sender, p.amount1);
        syndicateId = _open(msg.sender, key, p, a0, a1);
    }

    /**
     * @notice Wires the SyndicateOrderBook. Callable once, by the deployer.
     * @param orderBook The SyndicateOrderBook address.
     */
    function setOrderBook(address orderBook) external {
        if (msg.sender != i_deployer) revert SyndicateRouter__NotDeployer();
        if (orderBook == address(0)) revert SyndicateRouter__ZeroAddress();
        if (s_orderBook != address(0)) revert SyndicateRouter__OrderBookAlreadySet();
        s_orderBook = orderBook;
        emit OrderBookSet(orderBook);
    }

    /**
     * @notice Order book only: opens a Syndicate for `leader`, who filled an order (P29). The order book has already
     * checked every order term and transferred the leader's capital to this contract.
     * @param leader The manager filling the order.
     * @param key The order's pool.
     * @param p The manager's range, minimum skin, slippage limit and public terms.
     * @param amount0 currency0 received from the manager.
     * @param amount1 currency1 received from the manager.
     * @return syndicateId The new Syndicate's id.
     */
    function openFor(address leader, PoolKey calldata key, OpenParams calldata p, uint128 amount0, uint128 amount1)
        external
        onlyOrderBook
        nonReentrant
        returns (uint256 syndicateId)
    {
        _validatePool(key);
        syndicateId = _open(leader, key, p, amount0, amount1);
    }

    /**
     * @notice Order book only: adds an order's escrow to a Syndicate, with the order's owner as follower at the
     * order's own fee (P25, P29). The order book has already transferred the escrow to this contract.
     * @param syndicateId The Syndicate (just opened by `openFor`).
     * @param follower The order's owner.
     * @param amount0 currency0 received from the escrow.
     * @param amount1 currency1 received from the escrow.
     * @param cutBps The order's fee, locked for this follower.
     * @return shares The shares minted.
     */
    function joinFor(uint256 syndicateId, address follower, uint128 amount0, uint128 amount1, uint16 cutBps)
        external
        onlyOrderBook
        nonReentrant
        returns (uint128 shares)
    {
        Syndicate storage s = _openSyndicate(syndicateId);
        shares = _join(syndicateId, follower, amount0, amount1, 0, cutBps, _blockStartPrice(s));
    }


    /**
     * @notice Updates the terms for new followers (P27). Existing followers keep the fee they joined with.
     * @param syndicateId The Syndicate.
     * @param publicTerms The new public fee and minimum join value.
     */
    function setPublicTerms(uint256 syndicateId, PublicTerms calldata publicTerms) external {
        Syndicate storage s = _openSyndicate(syndicateId);
        if (s.leader != msg.sender) revert SyndicateRouter__NotLeader();
        if (publicTerms.cutBps > BPS) revert SyndicateRouter__InvalidParams();
        s.publicTerms = publicTerms;
        emit PublicTermsUpdated(syndicateId, publicTerms.cutBps, publicTerms.minJoinValue);
    }

    /**
     * @notice The manager withdraws some of his shares. If that would leave him below his minimum skin, the whole
     * Syndicate is closed instead and every follower is paid out (Rule 2, P21): his own withdrawal is the trigger.
     * @param syndicateId The Syndicate.
     * @param shares The shares to withdraw.
     */
    function leaderWithdraw(uint256 syndicateId, uint128 shares) external nonReentrant {
        Syndicate storage s = _openSyndicate(syndicateId);
        if (s.leader != msg.sender) revert SyndicateRouter__NotLeader();
        if (shares == 0 || shares > s.leaderShares) revert SyndicateRouter__InsufficientShares(shares, s.leaderShares);

        uint256 leaderAfter = s.leaderShares - shares;
        uint256 totalAfter = s.totalShares - shares;
        if (totalAfter == 0) {
            _closeSyndicate(syndicateId, Action.CLOSE_LEADER);
        } else if (leaderAfter * BPS >= totalAfter * s.minSkinBps) {
            (uint256 out0, uint256 out1, uint128 liquidityOut) = _removeShares(s, syndicateId, shares, msg.sender);
            _credit(msg.sender, s.key.currency0, out0);
            _credit(msg.sender, s.key.currency1, out1);
            s.leaderShares -= shares;
            s.totalShares -= shares;
            s.liquidity -= liquidityOut;
            emit Left(syndicateId, msg.sender, shares);
        } else {
            _closeSyndicate(syndicateId, Action.CLOSE_AUTO_EXIT);
        }
    }

    /**
     * @notice The manager closes the Syndicate; he is paid out now, followers collect theirs with `leave` (P22).
     * @param syndicateId The Syndicate.
     */
    function leaderClose(uint256 syndicateId) external nonReentrant {
        Syndicate storage s = _openSyndicate(syndicateId);
        if (s.leader != msg.sender) revert SyndicateRouter__NotLeader();
        _closeSyndicate(syndicateId, Action.CLOSE_LEADER);
    }

    /**
     * @notice Moves the Syndicate to a new range (P5, P14): remove, collect and distribute fees, swap to the new
     * mix, add. The hook enforces the caps the manager can't override (P13).
     * @param syndicateId The Syndicate.
     * @param tickLower The new range's lower tick.
     * @param tickUpper The new range's upper tick.
     * @param minLiquidity Slippage limit.
     */
    function rebalance(uint256 syndicateId, int24 tickLower, int24 tickUpper, uint128 minLiquidity)
        external
        nonReentrant
    {
        Syndicate storage s = _openSyndicate(syndicateId);
        if (s.leader != msg.sender) revert SyndicateRouter__NotLeader();
        if (tickLower >= tickUpper) revert SyndicateRouter__InvalidParams();
        i_poolManager.unlock(abi.encode(Op.REBALANCE, syndicateId, abi.encode(tickLower, tickUpper, minLiquidity)));
    }

    /*//////////////////////////////////////////////////////////////
                    EXTERNAL FUNCTIONS: FOLLOWERS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Joins a Syndicate on its public terms (or, for its manager, adds capital). Shares are minted for the
     * value actually added, at the block-start price (P19). A follower's fee is locked at their first join (P25).
     * @param syndicateId The Syndicate.
     * @param p Amounts, slippage limit and the highest public fee accepted.
     * @return shares The shares minted.
     */
    function join(uint256 syndicateId, JoinParams calldata p) external nonReentrant returns (uint128 shares) {
        (uint128 a0, uint128 a1, uint16 cut, uint160 sqrtP) = _prepareJoin(syndicateId, p);
        shares = _join(syndicateId, msg.sender, a0, a1, p.minShares, cut, sqrtP);
    }

    /**
     * @notice A follower leaves, fully or partly, at any time (Rule 3). Works on open Syndicates (removes their
     * share of the position) and closed ones (collects their per-share payout, P22). Pending fees are settled too.
     * @param syndicateId The Syndicate.
     * @param shares The shares to redeem.
     */
    function leave(uint256 syndicateId, uint128 shares) external nonReentrant {
        Syndicate storage s = s_syndicates[syndicateId];
        Follower storage f = s_followers[syndicateId][msg.sender];
        if (shares == 0 || shares > f.shares) revert SyndicateRouter__InsufficientShares(shares, f.shares);

        if (!s.open) {
            _settleFollower(s, syndicateId, f, msg.sender);
            _credit(msg.sender, s.key.currency0, FullMath.mulDiv(shares, s.closePerShare0X128, Q128));
            _credit(msg.sender, s.key.currency1, FullMath.mulDiv(shares, s.closePerShare1X128, Q128));
            f.shares -= shares;
            _resetDebt(s, f);
            emit Left(syndicateId, msg.sender, shares);
            return;
        }

        (uint256 out0, uint256 out1, uint128 liquidityOut) = _removeShares(s, syndicateId, shares, msg.sender);
        _settleFollower(s, syndicateId, f, msg.sender); // fees realized by the removal are already in the accumulator
        _credit(msg.sender, s.key.currency0, out0);
        _credit(msg.sender, s.key.currency1, out1);
        f.shares -= shares;
        _resetDebt(s, f);
        s.totalShares -= shares;
        s.liquidity -= liquidityOut;
        emit Left(syndicateId, msg.sender, shares);
    }




    /*//////////////////////////////////////////////////////////////
                    EXTERNAL FUNCTIONS: ANYONE
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Collects the Syndicate's accrued fees and distributes them (P20). Anyone may call.
     * @param syndicateId The Syndicate.
     */
    function collectFees(uint256 syndicateId) external nonReentrant {
        _openSyndicate(syndicateId);
        i_poolManager.unlock(abi.encode(Op.POKE, syndicateId, bytes("")));
    }

    /**
     * @notice Settles a follower's accrued fees: their net to them, their fee to the manager (P25). Anyone may call
     * (e.g. the manager, to collect his fee from a follower who hasn't acted in a while).
     * @param syndicateId The Syndicate.
     * @param follower The follower.
     */
    function settleFor(uint256 syndicateId, address follower) external nonReentrant {
        _settleAndReset(s_syndicates[syndicateId], syndicateId, follower);
    }

    /**
     * @notice Settles many followers of one Syndicate in one transaction, e.g. the manager collecting his fee from
     * all of them at once. Same effect as calling `settleFor` for each; followers with nothing pending are skipped.
     * @param syndicateId The Syndicate.
     * @param followers The followers to settle.
     */
    function settleMany(uint256 syndicateId, address[] calldata followers) external nonReentrant {
        Syndicate storage s = s_syndicates[syndicateId];
        uint256 count = followers.length;
        for (uint256 i; i < count; ++i) {
            _settleAndReset(s, syndicateId, followers[i]);
        }
    }

    /**
     * @notice Withdraws the caller's claimable balance of one currency. Nothing is ever pushed (P7).
     * @param currency The currency to claim.
     * @return amount The amount sent.
     */
    function claim(Currency currency) external nonReentrant returns (uint256 amount) {
        amount = _claim(currency);
    }

    /**
     * @notice Withdraws the caller's claimable balances of several currencies in one transaction (e.g. both of a
     * pool's tokens after leaving). Currencies with nothing claimable are skipped.
     * @param currencies The currencies to claim.
     * @return amounts The amount sent per currency, in the same order.
     */
    function claimMany(Currency[] calldata currencies) external nonReentrant returns (uint256[] memory amounts) {
        uint256 count = currencies.length;
        amounts = new uint256[](count);
        for (uint256 i; i < count; ++i) {
            amounts[i] = _claim(currencies[i]);
        }
    }

    /**
     * @notice PoolManager callback. Runs the requested operation, then settles the net token movement.
     * @dev Only reachable through this contract's own `unlock` calls.
     * @param data abi.encode(Op, syndicateId, args).
     * @return result Operation-specific return data.
     */
    function unlockCallback(bytes calldata data) external onlyPoolManager returns (bytes memory result) {
        (Op op, uint256 syndicateId, bytes memory args) = abi.decode(data, (Op, uint256, bytes));
        Syndicate storage s = s_syndicates[syndicateId];

        if (op == Op.OPEN || op == Op.JOIN) {
            AddParams memory p;
            p.syndicateId = syndicateId;
            p.tickLower = s.tickLower;
            p.tickUpper = s.tickUpper;
            if (op == Op.OPEN) {
                (p.amount0, p.amount1, p.minLiquidity) = abi.decode(args, (uint256, uint256, uint128));
                (p.action, p.actor) = (Action.OPEN, s.leader);
            } else {
                (p.amount0, p.amount1, p.actor) = abi.decode(args, (uint256, uint256, address));
                p.action = Action.JOIN;
                _removeAndDistribute(s, syndicateId, 0, Action.POKE, s.leader); // fees at the old shares first
            }
            (uint128 liquidity, uint256 left0, uint256 left1) = _swapToMixAndAdd(s, p);
            result = abi.encode(liquidity, left0, left1);
        } else if (op == Op.REBALANCE) {
            _rebalance(s, syndicateId, args);
        } else if (op == Op.POKE) {
            _removeAndDistribute(s, syndicateId, 0, Action.POKE, s.leader);
        } else if (op == Op.LEAVE) {
            (uint128 liquidityOut, address actor) = abi.decode(args, (uint128, address));
            (uint256 p0, uint256 p1) = _removeAndDistribute(s, syndicateId, liquidityOut, Action.LEAVE, actor);
            result = abi.encode(p0, p1);
        } else {
            _close(s, syndicateId, abi.decode(args, (Action)));
        }

        _settle(s.key.currency0);
        _settle(s.key.currency1);
    }

    /*//////////////////////////////////////////////////////////////
                            INTERNAL FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @dev Pulls the caller's tokens. For a follower: the public fee must not exceed their limit (P27) and the deposit
     * must meet the minimum join, valued at the block-start price. Returns the amounts received and the fee to lock.
     * The manager topping up is exempt.
     */
    function _prepareJoin(uint256 syndicateId, JoinParams calldata p)
        internal
        returns (uint128 received0, uint128 received1, uint16 cut, uint160 sqrtP)
    {
        Syndicate storage s = _openSyndicate(syndicateId);
        received0 = _pull(s.key.currency0, msg.sender, p.amount0);
        received1 = _pull(s.key.currency1, msg.sender, p.amount1);
        sqrtP = _blockStartPrice(s);
        if (msg.sender == s.leader) return (received0, received1, 0, sqrtP);
        PublicTerms memory terms = s.publicTerms;
        if (terms.cutBps > p.maxCutBps) revert SyndicateRouter__FeeAboveLimit(terms.cutBps, p.maxCutBps);
        uint256 value = PriceMath.valueInToken1(received0, received1, sqrtP);
        if (value < terms.minJoinValue) revert SyndicateRouter__BelowMinimumJoin(value, terms.minJoinValue);
        cut = terms.cutBps;
    }


    /// @dev Creates a Syndicate from the manager's (already pulled) capital and adds its first liquidity.
    function _open(address leader, PoolKey memory key, OpenParams calldata p, uint128 amount0, uint128 amount1)
        internal
        returns (uint256 syndicateId)
    {
        if (
            p.minSkinBps == 0 || p.minSkinBps > BPS || p.publicTerms.cutBps > BPS || p.tickLower >= p.tickUpper
                || (amount0 == 0 && amount1 == 0)
        ) revert SyndicateRouter__InvalidParams();

        syndicateId = s_nextSyndicateId++;
        Syndicate storage s = s_syndicates[syndicateId];
        s.leader = leader;
        s.open = true;
        s.minSkinBps = p.minSkinBps;
        s.tickLower = p.tickLower;
        s.tickUpper = p.tickUpper;
        s.publicTerms.cutBps = p.publicTerms.cutBps;
        s.publicTerms.minJoinValue = p.publicTerms.minJoinValue;
        s.key = key;

        (uint128 liquidity, uint256 left0, uint256 left1) = abi.decode(
            i_poolManager.unlock(abi.encode(Op.OPEN, syndicateId, abi.encode(amount0, amount1, p.minLiquidity))),
            (uint128, uint256, uint256)
        );
        s.liquidity = liquidity;
        s.totalShares = liquidity;
        s.leaderShares = liquidity;
        s.idle0 = uint128(left0);
        s.idle1 = uint128(left1);
        emit SyndicateOpened(syndicateId, leader, key.toId(), p.minSkinBps, liquidity);
        emit PublicTermsUpdated(syndicateId, p.publicTerms.cutBps, p.publicTerms.minJoinValue);
    }

    /**
     * @dev Adds `user`'s (already received) tokens to the Syndicate. Shares for the value actually added (P19);
     * followers can't push the manager below his minimum skin (P21); a new follower's fee is locked to `cutBps`.
     */
    function _join(
        uint256 syndicateId,
        address user,
        uint128 amount0,
        uint128 amount1,
        uint128 minShares,
        uint16 cutBps,
        uint160 sqrtP
    ) internal returns (uint128 shares) {
        if (amount0 == 0 && amount1 == 0) revert SyndicateRouter__InvalidParams();
        Syndicate storage s = s_syndicates[syndicateId];
        shares = _addAndPrice(s, syndicateId, user, amount0, amount1, sqrtP);
        if (shares == 0 || shares < minShares) revert SyndicateRouter__SharesBelowMinimum(shares, minShares);
        _creditShares(s, syndicateId, user, shares, cutBps);
    }

    /**
     * @dev Adds the tokens to the position (collecting earlier fees for the existing holders first) and returns the
     * shares they're worth: `totalShares × valueAdded / valueBefore`, both at the block-start price (P19).
     */
    function _addAndPrice(
        Syndicate storage s,
        uint256 syndicateId,
        address user,
        uint128 amount0,
        uint128 amount1,
        uint160 sqrtP
    ) internal returns (uint128 shares) {
        // Intermediate values live in memory, not on the stack (keeps the IR stack shallow).
        JoinScratch memory j;
        j.sqrtP = sqrtP;
        j.valueBefore = _positionValue(s, s.liquidity, s.idle0, s.idle1, j.sqrtP);

        (j.liquidityAdded, j.left0, j.left1) = abi.decode(
            i_poolManager.unlock(abi.encode(Op.JOIN, syndicateId, abi.encode(amount0, amount1, user))),
            (uint128, uint256, uint256)
        );
        j.valueAdded = _positionValue(s, j.liquidityAdded, j.left0, j.left1, j.sqrtP);
        shares = uint128(FullMath.mulDiv(s.totalShares, j.valueAdded, j.valueBefore));
        s.liquidity += j.liquidityAdded;
        s.idle0 += uint128(j.left0);
        s.idle1 += uint128(j.left1);
    }

    /// @dev Credits new shares to the manager, or to a follower (capacity check, fee locked at first join, P21, P25).
    function _creditShares(Syndicate storage s, uint256 syndicateId, address user, uint128 shares, uint16 cutBps)
        internal
    {
        if (user == s.leader) {
            s.leaderShares += shares;
            s.totalShares += shares;
            emit Joined(syndicateId, user, shares, 0);
            return;
        }
        uint256 totalAfter = uint256(s.totalShares) + shares;
        if (uint256(s.leaderShares) * BPS < totalAfter * s.minSkinBps) {
            revert SyndicateRouter__CapacityReached(s.leaderShares, totalAfter, s.minSkinBps);
        }
        Follower storage f = s_followers[syndicateId][user];
        if (f.shares == 0) f.cutBps = cutBps; // locked at first join; top-ups keep it
        else _settleFollower(s, syndicateId, f, user);
        f.shares += shares;
        _resetDebt(s, f);
        s.totalShares += shares;
        emit Joined(syndicateId, user, shares, f.cutBps);
    }

    /**
     * @dev Removes `shares`' slice of the position and of the idle dust. Returns the tokens out (principal + dust)
     * and the liquidity removed. Fees realized by the removal are distributed at the old shares.
     */
    function _removeShares(Syndicate storage s, uint256 syndicateId, uint128 shares, address actor)
        internal
        returns (uint256 out0, uint256 out1, uint128 liquidityOut)
    {
        liquidityOut = uint128(FullMath.mulDiv(s.liquidity, shares, s.totalShares));
        uint128 idleOut0 = uint128(FullMath.mulDiv(s.idle0, shares, s.totalShares));
        uint128 idleOut1 = uint128(FullMath.mulDiv(s.idle1, shares, s.totalShares));
        (out0, out1) = abi.decode(
            i_poolManager.unlock(abi.encode(Op.LEAVE, syndicateId, abi.encode(liquidityOut, actor))), (uint256, uint256)
        );
        s.idle0 -= idleOut0;
        s.idle1 -= idleOut1;
        out0 += idleOut0;
        out1 += idleOut1;
    }

    function _closeSyndicate(uint256 syndicateId, Action reason) internal {
        i_poolManager.unlock(abi.encode(Op.CLOSE, syndicateId, abi.encode(reason)));
    }

    /// @dev Inside unlock: remove all, distribute fees, pay the manager his share, store followers' per-share payout.
    function _close(Syndicate storage s, uint256 syndicateId, Action reason) internal {
        (uint256 p0, uint256 p1) = _removeAndDistribute(s, syndicateId, s.liquidity, reason, s.leader);
        p0 += s.idle0;
        p1 += s.idle1;

        uint256 followerShares = s.totalShares - s.leaderShares;
        uint256 leader0 = FullMath.mulDiv(p0, s.leaderShares, s.totalShares);
        uint256 leader1 = FullMath.mulDiv(p1, s.leaderShares, s.totalShares);
        _credit(s.leader, s.key.currency0, leader0);
        _credit(s.leader, s.key.currency1, leader1);
        if (followerShares > 0) {
            s.closePerShare0X128 = FullMath.mulDiv(p0 - leader0, Q128, followerShares);
            s.closePerShare1X128 = FullMath.mulDiv(p1 - leader1, Q128, followerShares);
        }

        s.open = false;
        s.liquidity = 0;
        s.idle0 = 0;
        s.idle1 = 0;
        emit SyndicateClosed(syndicateId, reason);
    }

    /// @dev Inside unlock: leave the old range, then the shared swap-and-add path into the new one.
    function _rebalance(Syndicate storage s, uint256 syndicateId, bytes memory args) internal {
        AddParams memory p;
        (p.tickLower, p.tickUpper, p.minLiquidity) = abi.decode(args, (int24, int24, uint128));
        (p.syndicateId, p.action, p.actor) = (syndicateId, Action.REBALANCE_ADD, s.leader);
        (p.amount0, p.amount1) =
            _removeAndDistribute(s, syndicateId, s.liquidity, Action.REBALANCE_REMOVE, s.leader);
        p.amount0 += s.idle0;
        p.amount1 += s.idle1;
        (uint128 liquidity, uint256 left0, uint256 left1) = _swapToMixAndAdd(s, p);
        s.tickLower = p.tickLower;
        s.tickUpper = p.tickUpper;
        s.liquidity = liquidity;
        s.idle0 = uint128(left0);
        s.idle1 = uint128(left1);
        emit Rebalanced(syndicateId, p.tickLower, p.tickUpper, liquidity);
    }

    /**
     * @dev Inside unlock: removes `liquidity` from the position (0 = poke), distributes the realized fees (P20) and
     * returns the principal.
     */
    function _removeAndDistribute(
        Syndicate storage s,
        uint256 syndicateId,
        uint128 liquidity,
        Action action,
        address actor
    ) internal returns (uint256 principal0, uint256 principal1) {
        (BalanceDelta callerDelta, BalanceDelta fees) = i_poolManager.modifyLiquidity(
            s.key,
            ModifyLiquidityParams({
                tickLower: s.tickLower,
                tickUpper: s.tickUpper,
                liquidityDelta: -int256(uint256(liquidity)),
                salt: bytes32(syndicateId)
            }),
            SyndicateHookData.encode(action, syndicateId, actor)
        );
        _distributeFees(s, syndicateId, uint256(int256(fees.amount0())), uint256(int256(fees.amount1())));
        principal0 = uint256(int256(callerDelta.amount0() - fees.amount0()));
        principal1 = uint256(int256(callerDelta.amount1() - fees.amount1()));
    }

    /**
     * @dev The shared "swap to the range's mix, then add" path for open, join and rebalance (P14, P15, P19).
     * Runs inside `unlock`.
     * @return liquidity The liquidity added.
     * @return left0 Leftover currency0 (dust).
     * @return left1 Leftover currency1 (dust).
     */
    function _swapToMixAndAdd(Syndicate storage s, AddParams memory p)
        internal
        returns (uint128 liquidity, uint256 left0, uint256 left1)
    {
        PoolKey memory key = s.key;
        uint160 sqrtA = TickMath.getSqrtPriceAtTick(p.tickLower);
        uint160 sqrtB = TickMath.getSqrtPriceAtTick(p.tickUpper);

        _swapToMix(key, p, sqrtA, sqrtB);

        (uint160 sqrtP,,,) = i_poolManager.getSlot0(key.toId());
        liquidity = LiquidityAmounts.getLiquidityForAmounts(sqrtP, sqrtA, sqrtB, p.amount0, p.amount1);
        if (liquidity < p.minLiquidity || liquidity == 0) {
            revert SyndicateRouter__InsufficientLiquidity(liquidity, p.minLiquidity);
        }

        (BalanceDelta callerDelta, BalanceDelta fees) = i_poolManager.modifyLiquidity(
            key,
            ModifyLiquidityParams({
                tickLower: p.tickLower,
                tickUpper: p.tickUpper,
                liquidityDelta: int256(uint256(liquidity)),
                salt: bytes32(p.syndicateId)
            }),
            SyndicateHookData.encode(p.action, p.syndicateId, p.actor)
        );
        // On a join, the joiner's own swap earned the existing position fees, realized by this add. They belong
        // to the holders before the join (shares haven't changed yet), never to the joiner's leftover.
        _distributeFees(s, p.syndicateId, uint256(int256(fees.amount0())), uint256(int256(fees.amount1())));
        left0 = _applyDelta(p.amount0, callerDelta.amount0() - fees.amount0());
        left1 = _applyDelta(p.amount1, callerDelta.amount1() - fees.amount1());
    }

    /// @dev Swaps in the Syndicate's own pool so `p.amount0/1` match the range's mix; updates them in place.
    function _swapToMix(PoolKey memory key, AddParams memory p, uint160 sqrtA, uint160 sqrtB) internal {
        (bool zeroForOne, uint256 amountIn) = _swapNeeded(key.toId(), p.amount0, p.amount1, sqrtA, sqrtB);
        if (amountIn == 0) return;
        BalanceDelta swapDelta = i_poolManager.swap(
            key,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: -int256(amountIn),
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            SyndicateHookData.encode(Action.SWAP, p.syndicateId, p.actor)
        );
        p.amount0 = _applyDelta(p.amount0, swapDelta.amount0());
        p.amount1 = _applyDelta(p.amount1, swapDelta.amount1());
    }

    /**
     * @dev Splits fees by shares (P1, P20, P25): the manager's own share goes straight to him; the followers' gross
     * share raises their per-share accumulator. Each follower's fee is taken from their gross when they settle.
     */
    function _distributeFees(Syndicate storage s, uint256 syndicateId, uint256 fees0, uint256 fees1) internal {
        if (fees0 == 0 && fees1 == 0) return;
        uint256 followerShares = s.totalShares - s.leaderShares;
        if (followerShares == 0) {
            _credit(s.leader, s.key.currency0, fees0);
            _credit(s.leader, s.key.currency1, fees1);
        } else {
            uint256 gross0 = FullMath.mulDiv(fees0, followerShares, s.totalShares);
            uint256 gross1 = FullMath.mulDiv(fees1, followerShares, s.totalShares);
            s.accGross0X128 += FullMath.mulDiv(gross0, Q128, followerShares);
            s.accGross1X128 += FullMath.mulDiv(gross1, Q128, followerShares);
            _credit(s.leader, s.key.currency0, fees0 - gross0);
            _credit(s.leader, s.key.currency1, fees1 - gross1);
        }
        emit FeesDistributed(syndicateId, fees0, fees1);
    }

    /// @dev Settles a follower's gross fees since their last settlement: net to them, their fee to the manager.
    function _settleFollower(Syndicate storage s, uint256 syndicateId, Follower storage f, address user) internal {
        (uint256 net0, uint256 net1, uint256 cut0, uint256 cut1) = _pendingSplit(s, f);
        if (net0 + net1 + cut0 + cut1 == 0) return;
        _credit(user, s.key.currency0, net0);
        _credit(user, s.key.currency1, net1);
        _credit(s.leader, s.key.currency0, cut0);
        _credit(s.leader, s.key.currency1, cut1);
        emit FollowerSettled(syndicateId, user, net0, net1);
    }

    /// @dev Settles one follower's pending fees and marks them accounted for (`settleFor`, `settleMany`).
    function _settleAndReset(Syndicate storage s, uint256 syndicateId, address follower) internal {
        Follower storage f = s_followers[syndicateId][follower];
        _settleFollower(s, syndicateId, f, follower);
        _resetDebt(s, f);
    }

    /// @dev Sends the caller's whole claimable balance of `currency` (`claim`, `claimMany`). Zero is a no-op.
    function _claim(Currency currency) internal returns (uint256 amount) {
        amount = s_claimable[msg.sender][currency];
        if (amount == 0) return 0;
        s_claimable[msg.sender][currency] = 0;
        IERC20(Currency.unwrap(currency)).safeTransfer(msg.sender, amount);
        emit Claimed(msg.sender, currency, amount);
    }

    /// @dev Marks all of a follower's accrued gross fees as accounted for, at their current shares.
    function _resetDebt(Syndicate storage s, Follower storage f) internal {
        f.debt0 = FullMath.mulDiv(f.shares, s.accGross0X128, Q128);
        f.debt1 = FullMath.mulDiv(f.shares, s.accGross1X128, Q128);
    }

    /// @dev The single call site for the hook's block-start snapshot (price and active liquidity).
    function _snapshotOf(PoolKey memory key) internal returns (uint160 sqrtPriceX96, uint128 liquidity) {
        return i_hook.snapshotPrice(key);
    }

    /// @dev This block's block-start price for the Syndicate's pool (takes the hook's snapshot if needed).
    function _blockStartPrice(Syndicate storage s) internal returns (uint160) {
        (uint160 sqrtPriceX96,) = _snapshotOf(s.key);
        return sqrtPriceX96;
    }

    function _credit(address user, Currency currency, uint256 amount) internal {
        if (amount > 0) s_claimable[user][currency] += amount;
    }

    /// @dev Pays what this contract owes the PoolManager, or takes what it is owed.
    function _settle(Currency currency) internal {
        int256 delta = i_poolManager.currencyDelta(address(this), currency);
        if (delta < 0) currency.settle(i_poolManager, address(this), uint256(-delta), false);
        else if (delta > 0) currency.take(i_poolManager, address(this), uint256(delta), false);
    }

    /// @dev Balance-diff pull: returns the amount actually received (fee-on-transfer safe).
    function _pull(Currency currency, address from, uint128 amount) internal returns (uint128) {
        if (amount == 0) return 0;
        IERC20 token = IERC20(Currency.unwrap(currency));
        uint256 before = token.balanceOf(address(this));
        token.safeTransferFrom(from, address(this), amount);
        return uint128(token.balanceOf(address(this)) - before);
    }

    /*//////////////////////////////////////////////////////////////
                    INTERNAL & PRIVATE VIEW & PURE FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /// @dev Returns an open Syndicate or reverts.
    function _openSyndicate(uint256 syndicateId) internal view returns (Syndicate storage s) {
        s = s_syndicates[syndicateId];
        if (!s.open) revert SyndicateRouter__SyndicateNotOpen(syndicateId);
    }


    /// @dev A follower's gross fees since their last settlement, split into their net and the manager's fee.
    function _pendingSplit(Syndicate storage s, Follower storage f)
        internal
        view
        returns (uint256 net0, uint256 net1, uint256 cut0, uint256 cut1)
    {
        uint256 gross0 = FullMath.mulDiv(f.shares, s.accGross0X128, Q128) - f.debt0;
        uint256 gross1 = FullMath.mulDiv(f.shares, s.accGross1X128, Q128) - f.debt1;
        cut0 = FullMath.mulDiv(gross0, f.cutBps, BPS);
        cut1 = FullMath.mulDiv(gross1, f.cutBps, BPS);
        net0 = gross0 - cut0;
        net1 = gross1 - cut1;
    }

    /// @dev Value (token1 units, at `sqrtP`) of `liquidity` in the Syndicate's range plus loose tokens.
    function _positionValue(Syndicate storage s, uint128 liquidity, uint256 loose0, uint256 loose1, uint160 sqrtP)
        internal
        view
        returns (uint256)
    {
        (uint256 a0, uint256 a1) = _amountsForLiquidity(
            sqrtP, TickMath.getSqrtPriceAtTick(s.tickLower), TickMath.getSqrtPriceAtTick(s.tickUpper), liquidity
        );
        return PriceMath.valueInToken1(a0 + loose0, a1 + loose1, sqrtP);
    }

    /**
     * @dev Which token to sell, and how much, so the holdings match the range's token mix at the current price.
     * @return zeroForOne True to sell currency0.
     * @return amountIn Exact input to sell (0 = no swap needed).
     */
    function _swapNeeded(PoolId poolId, uint256 amount0, uint256 amount1, uint160 sqrtA, uint160 sqrtB)
        internal
        view
        returns (bool zeroForOne, uint256 amountIn)
    {
        (uint160 sqrtP,,,) = i_poolManager.getSlot0(poolId);
        (uint256 r0, uint256 r1) = _amountsForLiquidity(sqrtP, sqrtA, sqrtB, UNIT_LIQUIDITY);
        uint256 unitValue = PriceMath.valueInToken1(r0, r1, sqrtP);
        uint256 totalValue = PriceMath.valueInToken1(amount0, amount1, sqrtP);
        if (unitValue == 0 || totalValue == 0) return (zeroForOne, 0);

        uint256 target0 = FullMath.mulDiv(r0, totalValue, unitValue);
        if (amount0 > target0) return (true, amount0 - target0);
        uint256 target1 = FullMath.mulDiv(r1, totalValue, unitValue);
        if (amount1 > target1) return (false, amount1 - target1);
        return (zeroForOne, 0);
    }

    /// @dev Reverts unless the pool uses the SyndicateHook and is an ERC-20 pair.
    function _validatePool(PoolKey calldata key) internal view {
        if (address(key.hooks) != address(i_hook)) revert SyndicateRouter__WrongHook();
        if (key.currency0.isAddressZero()) revert SyndicateRouter__NativeCurrencyUnsupported();
    }


    /// @dev Token amounts backing `liquidity` in [sqrtA, sqrtB] at price sqrtP.
    function _amountsForLiquidity(uint160 sqrtP, uint160 sqrtA, uint160 sqrtB, uint128 liquidity)
        internal
        pure
        returns (uint256 amount0, uint256 amount1)
    {
        if (sqrtP <= sqrtA) {
            amount0 = SqrtPriceMath.getAmount0Delta(sqrtA, sqrtB, liquidity, false);
        } else if (sqrtP < sqrtB) {
            amount0 = SqrtPriceMath.getAmount0Delta(sqrtP, sqrtB, liquidity, false);
            amount1 = SqrtPriceMath.getAmount1Delta(sqrtA, sqrtP, liquidity, false);
        } else {
            amount1 = SqrtPriceMath.getAmount1Delta(sqrtA, sqrtB, liquidity, false);
        }
    }

    /// @dev Applies a signed PoolManager delta to an unsigned running amount.
    function _applyDelta(uint256 amount, int128 delta) internal pure returns (uint256) {
        // forge-lint: disable-next-line(unsafe-typecast)
        return delta >= 0 ? amount + uint128(delta) : amount - uint128(-delta);
    }

    /*//////////////////////////////////////////////////////////////
                    EXTERNAL & PUBLIC VIEW & PURE FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /// @notice A Syndicate's live state.
    function getSyndicate(uint256 syndicateId) external view returns (Syndicate memory) {
        return s_syndicates[syndicateId];
    }

    /// @notice A follower's stake in a Syndicate (shares, locked fee, accounting).
    function getFollower(uint256 syndicateId, address follower) external view returns (Follower memory) {
        return s_followers[syndicateId][follower];
    }


    /**
     * @notice What a follower can still collect from a Syndicate besides their claimable balance: their net fees
     * already in the accumulator, plus their close payout if the Syndicate is closed.
     * @dev Fees still sitting in the v4 position are not included until someone calls `collectFees`.
     * @return owed0 currency0 owed to the follower.
     * @return owed1 currency1 owed to the follower.
     */
    function getFollowerOwed(uint256 syndicateId, address follower)
        external
        view
        returns (uint256 owed0, uint256 owed1)
    {
        Syndicate storage s = s_syndicates[syndicateId];
        Follower storage f = s_followers[syndicateId][follower];
        (owed0, owed1,,) = _pendingSplit(s, f);
        if (!s.open) {
            owed0 += FullMath.mulDiv(f.shares, s.closePerShare0X128, Q128);
            owed1 += FullMath.mulDiv(f.shares, s.closePerShare1X128, Q128);
        }
    }

    /**
     * @notice The manager's fee from a follower that hasn't been settled yet (collect it with `settleFor`).
     * @return cut0 currency0 fee owed to the manager.
     * @return cut1 currency1 fee owed to the manager.
     */
    function getPendingLeaderCut(uint256 syndicateId, address follower)
        external
        view
        returns (uint256 cut0, uint256 cut1)
    {
        (,, cut0, cut1) = _pendingSplit(s_syndicates[syndicateId], s_followers[syndicateId][follower]);
    }

    /// @notice A user's claimable balance of one currency.
    function getClaimable(address user, Currency currency) external view returns (uint256) {
        return s_claimable[user][currency];
    }

    /// @notice How many more shares followers can still join with before the manager hits his minimum skin.
    function getCapacityShares(uint256 syndicateId) external view returns (uint256) {
        Syndicate storage s = s_syndicates[syndicateId];
        if (!s.open) return 0;
        uint256 maxTotal = uint256(s.leaderShares) * BPS / s.minSkinBps;
        return maxTotal > s.totalShares ? maxTotal - s.totalShares : 0;
    }

    /// @notice The SyndicateOrderBook (the only caller of `openFor` and `joinFor`).
    function getOrderBook() external view returns (address) {
        return s_orderBook;
    }

    /// @notice The account allowed to wire the order book.
    function getDeployer() external view returns (address) {
        return i_deployer;
    }

    /// @notice The id the next Syndicate will get.
    function getNextSyndicateId() external view returns (uint256) {
        return s_nextSyndicateId;
    }


    /// @notice The Uniswap v4 PoolManager.
    function getPoolManager() external view returns (IPoolManager) {
        return i_poolManager;
    }

    /// @notice The SyndicateHook that Syndicate pools are created with.
    function getHook() external view returns (SyndicateHook) {
        return i_hook;
    }

    /**
     * @notice The manager's break-even fee (P3): his share of the block-start active liquidity if he joined alone,
     * in bps. Followers' fees come from the same pot; the manager gains from them only if his fee is above this.
     * @param key The pool.
     * @param leaderLiquidity The liquidity the manager's capital provides.
     * @return The break-even fee in bps.
     */
    function breakEvenCutBps(PoolKey calldata key, uint128 leaderLiquidity) external view returns (uint256) {
        if (leaderLiquidity == 0) return 0;
        uint128 active = i_hook.peekSnapshot(key.toId()).liquidity;
        return FullMath.mulDiv(leaderLiquidity, BPS, uint256(active) + leaderLiquidity);
    }
}
