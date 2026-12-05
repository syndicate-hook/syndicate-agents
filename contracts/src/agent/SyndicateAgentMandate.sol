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

import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";

import {SyndicateHook} from "../core/SyndicateHook.sol";
import {SyndicateRouter} from "../core/SyndicateRouter.sol";
import {SyndicateOrderBook} from "../core/SyndicateOrderBook.sol";
import {PriceMath} from "../libraries/PriceMath.sol";

error SyndicateAgentMandate__NotOwner();
error SyndicateAgentMandate__NotOperator();
error SyndicateAgentMandate__Paused();
error SyndicateAgentMandate__InvalidParams();
error SyndicateAgentMandate__NoteTooLong(uint256 length);
error SyndicateAgentMandate__RangeWidthOutOfBounds(int24 width, int24 minWidth, int24 maxWidth);
error SyndicateAgentMandate__RebalanceTooSoon(uint256 readyAt);
error SyndicateAgentMandate__DailyRebalanceCapReached(uint8 cap);
error SyndicateAgentMandate__ZeroSlippageLimit();
error SyndicateAgentMandate__PoolNotAllowed(PoolId poolId);
error SyndicateAgentMandate__OrderCutTooLow(uint16 cutBps, uint16 minCutBps);
error SyndicateAgentMandate__OrderSkinTooHigh(uint16 orderSkinBps, uint16 skinBps);
error SyndicateAgentMandate__CapitalAboveLimit(uint256 value, uint256 maxValue);
error SyndicateAgentMandate__TooManyOpenSyndicates(uint8 max);
error SyndicateAgentMandate__RebalanceNotAllowed();
error SyndicateAgentMandate__FillNotAllowed();
error SyndicateAgentMandate__NativeTransferFailed();

/**
 * @title SyndicateAgentMandate
 * @author Muzammil Quraishi
 * @notice A Syndicate manager run by an AI agent within fixed limits (AGENTS_DESIGN.md A1–A9). The mandate holds the
 * owner's capital and is the `leader` of its Syndicates in SyndicateRouter, so the router, order book and hook treat
 * it exactly like a human manager: skin, rebalance caps and locked fees all still apply (P13, P21, P25).
 * Two roles:
 * - The owner funds the mandate (plain token transfers), opens public Syndicates, sets their public terms, withdraws
 *   principal, closes Syndicates, and sets, revokes or pauses the agent.
 * - The agent may only rebalance, collect, settle, claim and fill orders, each checked against the limits fixed at
 *   creation (A3, A4). It can't move tokens out: `withdraw` always pays the owner (A5).
 * Every rebalance, collection, settlement, claim and fill (by either role) emits `MandateAction` with a short note
 * saying why (A7).
 * Gas: the owner can send the mandate native currency as a gas budget. After each agent action the mandate pays the
 * agent back what the transaction cost it (gas used plus a fixed overhead, at most base fee + 2 gwei a unit), so a
 * hosted agent serving many mandates charges each owner only for its own actions. With no budget the agent pays.
 * @dev Deployed by SyndicateAgentFactory, which is how followers recognise an agent-managed Syndicate (A6).
 * Limits and the pool allowlist are written once in the constructor and have no setters. There is no generic
 * `execute`: the permission list is this contract's interface (A2). Syndicates close only through their leader's
 * actions, and every such action goes through this contract, so the open-Syndicate count is exact.
 */
contract SyndicateAgentMandate is ReentrancyGuardTransient {
    using PoolIdLibrary for PoolKey;
    using SafeERC20 for IERC20;

    /*//////////////////////////////////////////////////////////////
                            TYPE DECLARATIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice The agent's limits, fixed for the mandate's life (A3, A4). The owner is not bound by them.
     * @param canRebalance Whether the agent may rebalance. Off: the width bounds, interval and daily cap are unused.
     * @param canFillOrders Whether the agent may fill passive LPs' orders. Off: order fee, capital per fill and
     * public terms are unused. Collecting, settling and claiming are always allowed: they only move money in.
     * @param minWidthTicks Narrowest range the agent may choose (tickUpper - tickLower).
     * @param maxWidthTicks Widest range the agent may choose.
     * @param minRebalanceInterval Seconds between two agent rebalances of one Syndicate (on top of the hook's cooldown).
     * @param maxRebalancesPerDay Agent rebalances per UTC day, across all of the mandate's Syndicates.
     * @param maxOpenSyndicates Open Syndicates the mandate may run at once; the agent's fills stop at this.
     * @param minOrderCutBps The lowest order fee the agent accepts (the order's fee is the mandate's pay).
     * @param skinBps The minimum skin every Syndicate this mandate opens keeps. Orders asking for more are refused.
     * @param maxCapitalPerFill Most capital the agent commits to one fill, valued in token1 at the block-start price.
     * @param publicTerms Public terms for later followers of Syndicates the agent opens by filling an order.
     */
    struct Limits {
        bool canRebalance;
        bool canFillOrders;
        int24 minWidthTicks;
        int24 maxWidthTicks;
        uint32 minRebalanceInterval;
        uint8 maxRebalancesPerDay;
        uint8 maxOpenSyndicates;
        uint16 minOrderCutBps;
        uint16 skinBps;
        uint128 maxCapitalPerFill;
        SyndicateRouter.PublicTerms publicTerms;
    }

    /// @notice What a `MandateAction` event records.
    enum Action {
        OPEN,
        FILL,
        REBALANCE,
        COLLECT,
        SETTLE,
        CLAIM,
        WITHDRAW_SHARES,
        CLOSE
    }

    /*//////////////////////////////////////////////////////////////
                            STATE VARIABLES
    //////////////////////////////////////////////////////////////*/

    uint256 private constant MAX_NOTE_LENGTH = 280;
    uint16 private constant BPS = 10_000;
    /// @dev Gas an agent transaction pays outside the measured span: the 21,000 base cost. Storage refunds the chain
    /// gives back at the end aren't seen, so the refund can run a few percent over the real cost (an order fill on
    /// Anvil: 3%). The price cap below bounds what that can cost an owner.
    uint256 private constant GAS_OVERHEAD = 21_000;
    /// @dev Highest priority fee a gas refund pays for, so an agent can't inflate its gas price to drain the budget.
    uint256 private constant MAX_PRIORITY_FEE = 2 gwei;

    SyndicateRouter private immutable i_router;
    SyndicateOrderBook private immutable i_orderBook;
    SyndicateHook private immutable i_hook;
    address private immutable i_owner;
    address private immutable i_factory;

    Limits private s_limits;
    PoolId[] private s_allowedPoolList;
    mapping(PoolId poolId => bool allowed) internal s_allowedPools;

    address private s_agent;
    bool private s_paused;

    uint256[] private s_syndicateIds;
    uint8 private s_openSyndicates;
    mapping(uint256 syndicateId => uint256 timestamp) internal s_lastAgentRebalanceAt;
    uint256 private s_rebalanceDay;
    uint8 private s_rebalancesToday;

    /*//////////////////////////////////////////////////////////////
                                EVENTS
    //////////////////////////////////////////////////////////////*/

    event MandateAction(uint256 indexed syndicateId, Action indexed action, address indexed caller, string note);
    event AgentSet(address indexed agent);
    event PausedSet(bool paused);
    event Withdrawn(Currency indexed currency, uint256 amount);
    event GasDeposited(address indexed from, uint256 amount);
    event GasRefunded(address indexed agent, uint256 amount);

    /*//////////////////////////////////////////////////////////////
                                MODIFIERS
    //////////////////////////////////////////////////////////////*/

    modifier onlyOwner() {
        if (msg.sender != i_owner) revert SyndicateAgentMandate__NotOwner();
        _;
    }

    /// @dev The owner, or the agent while not paused.
    modifier onlyOperator() {
        if (msg.sender != i_owner) {
            if (msg.sender != s_agent) revert SyndicateAgentMandate__NotOperator();
            if (s_paused) revert SyndicateAgentMandate__Paused();
        }
        _;
    }

    /// @dev After an agent call, pays the agent back its gas from the mandate's budget. The owner pays their own.
    modifier refundsAgentGas() {
        uint256 gasStart = gasleft();
        _;
        if (msg.sender != i_owner) _refundGas(gasStart);
    }

    /*//////////////////////////////////////////////////////////////
                                FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @param router The SyndicateRouter.
     * @param orderBook The SyndicateOrderBook.
     * @param owner The human who funds the mandate and alone can take money out.
     * @param agent The agent's key (may be zero: set later with `setAgent`).
     * @param limits The agent's limits, fixed for life.
     * @param allowedPools Pools the agent may fill orders in.
     */
    constructor(
        SyndicateRouter router,
        SyndicateOrderBook orderBook,
        address owner,
        address agent,
        Limits memory limits,
        PoolKey[] memory allowedPools
    ) {
        if (owner == address(0) || address(router) == address(0) || address(orderBook) == address(0)) {
            revert SyndicateAgentMandate__InvalidParams();
        }
        // Always used: skin and the open-Syndicate cap also bind the owner's own opens through the mandate.
        if (limits.skinBps == 0 || limits.skinBps > BPS || limits.maxOpenSyndicates == 0) {
            revert SyndicateAgentMandate__InvalidParams();
        }
        // Width bounds apply to every range the agent picks, rebalancing or filling.
        if (
            (limits.canRebalance || limits.canFillOrders)
                && (limits.minWidthTicks <= 0 || limits.maxWidthTicks < limits.minWidthTicks)
        ) revert SyndicateAgentMandate__InvalidParams();
        if (limits.canRebalance && limits.maxRebalancesPerDay == 0) revert SyndicateAgentMandate__InvalidParams();
        if (limits.canFillOrders && (limits.minOrderCutBps > BPS || limits.publicTerms.cutBps > BPS)) {
            revert SyndicateAgentMandate__InvalidParams();
        }

        i_router = router;
        i_orderBook = orderBook;
        i_hook = router.getHook();
        i_owner = owner;
        i_factory = msg.sender;
        s_agent = agent;
        s_limits = limits;

        uint256 count = allowedPools.length;
        for (uint256 i; i < count; ++i) {
            PoolId id = allowedPools[i].toId();
            if (!s_allowedPools[id]) {
                s_allowedPools[id] = true;
                s_allowedPoolList.push(id);
            }
        }
    }

    /// @notice Tops up the gas budget the agent's transactions are paid back from. Anyone can send it.
    receive() external payable {
        emit GasDeposited(msg.sender, msg.value);
    }

    /*//////////////////////////////////////////////////////////////
                    EXTERNAL FUNCTIONS: OWNER OR AGENT
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Moves a Syndicate to a new range (P5, P14). The agent is held to A3; the hook's caps apply to both
     * roles (P13).
     * @param syndicateId One of this mandate's Syndicates.
     * @param tickLower The new range's lower tick.
     * @param tickUpper The new range's upper tick.
     * @param minLiquidity Slippage limit; the agent must set one.
     * @param note Why (at most 280 bytes).
     */
    function rebalance(
        uint256 syndicateId,
        int24 tickLower,
        int24 tickUpper,
        uint128 minLiquidity,
        string calldata note
    ) external nonReentrant onlyOperator refundsAgentGas {
        _checkNote(note);
        if (msg.sender != i_owner) _checkAgentRebalance(syndicateId, tickLower, tickUpper, minLiquidity);
        i_router.rebalance(syndicateId, tickLower, tickUpper, minLiquidity);
        emit MandateAction(syndicateId, Action.REBALANCE, msg.sender, note);
    }

    /**
     * @notice Fills a passive LP's order with the mandate's capital (P29): opens a new Syndicate with the order's
     * owner as first follower. The agent is held to A4.
     * @param orderId The order.
     * @param expectedVersion The order version the caller saw (P28).
     * @param amount0 The mandate's currency0 to put in.
     * @param amount1 The mandate's currency1 to put in.
     * @param tickLower The range's lower tick.
     * @param tickUpper The range's upper tick.
     * @param minLiquidity Slippage limit on the mandate's own add; the agent must set one.
     * @param note Why (at most 280 bytes).
     * @return syndicateId The new Syndicate's id.
     */
    function fillOrder(
        uint256 orderId,
        uint32 expectedVersion,
        uint128 amount0,
        uint128 amount1,
        int24 tickLower,
        int24 tickUpper,
        uint128 minLiquidity,
        string calldata note
    ) external nonReentrant onlyOperator refundsAgentGas returns (uint256 syndicateId) {
        _checkNote(note);
        SyndicateOrderBook.Order memory order = i_orderBook.getOrder(orderId);
        Limits memory limits = s_limits;
        if (s_openSyndicates >= limits.maxOpenSyndicates) {
            revert SyndicateAgentMandate__TooManyOpenSyndicates(limits.maxOpenSyndicates);
        }
        if (msg.sender != i_owner) {
            _checkAgentFill(order, limits, amount0, amount1, tickLower, tickUpper, minLiquidity);
        }

        SyndicateRouter.OpenParams memory p = SyndicateRouter.OpenParams({
            amount0: amount0,
            amount1: amount1,
            tickLower: tickLower,
            tickUpper: tickUpper,
            minSkinBps: limits.skinBps,
            minLiquidity: minLiquidity,
            publicTerms: limits.publicTerms
        });
        _approve(order.key, address(i_orderBook), amount0, amount1);
        syndicateId = i_orderBook.fillOrder(orderId, expectedVersion, p);
        _approve(order.key, address(i_orderBook), 0, 0);

        _recordOpen(syndicateId);
        emit MandateAction(syndicateId, Action.FILL, msg.sender, note);
    }

    /**
     * @notice Collects a Syndicate's accrued fees into its books (P20).
     * @param syndicateId The Syndicate.
     * @param note Why (at most 280 bytes).
     */
    function collectFees(uint256 syndicateId, string calldata note) external nonReentrant onlyOperator refundsAgentGas {
        _checkNote(note);
        i_router.collectFees(syndicateId);
        emit MandateAction(syndicateId, Action.COLLECT, msg.sender, note);
    }

    /**
     * @notice Settles followers' fees, crediting the mandate its cut from each (P25).
     * @param syndicateId The Syndicate.
     * @param followers The followers to settle (the caller bounds the loop).
     * @param note Why (at most 280 bytes).
     */
    function settleMany(uint256 syndicateId, address[] calldata followers, string calldata note)
        external
        nonReentrant
        onlyOperator
        refundsAgentGas
    {
        _checkNote(note);
        i_router.settleMany(syndicateId, followers);
        emit MandateAction(syndicateId, Action.SETTLE, msg.sender, note);
    }

    /**
     * @notice Moves the mandate's claimable balances from the router into the mandate itself, where they can fund
     * the next fill. Nothing leaves the mandate (A5).
     * @param currencies The currencies to claim.
     * @param note Why (at most 280 bytes).
     */
    function claim(Currency[] calldata currencies, string calldata note) external nonReentrant onlyOperator refundsAgentGas {
        _checkNote(note);
        i_router.claimMany(currencies);
        emit MandateAction(0, Action.CLAIM, msg.sender, note);
    }

    /*//////////////////////////////////////////////////////////////
                        EXTERNAL FUNCTIONS: OWNER
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Opens a public Syndicate with the mandate's capital. Its skin is always the mandate's `skinBps`.
     * @param key A pool created with the SyndicateHook.
     * @param amount0 currency0 to put in.
     * @param amount1 currency1 to put in.
     * @param tickLower The range's lower tick.
     * @param tickUpper The range's upper tick.
     * @param minLiquidity Slippage limit.
     * @param publicTerms Terms for followers.
     * @return syndicateId The new Syndicate's id.
     */
    function openSyndicate(
        PoolKey calldata key,
        uint128 amount0,
        uint128 amount1,
        int24 tickLower,
        int24 tickUpper,
        uint128 minLiquidity,
        SyndicateRouter.PublicTerms calldata publicTerms
    ) external nonReentrant onlyOwner returns (uint256 syndicateId) {
        if (s_openSyndicates >= s_limits.maxOpenSyndicates) {
            revert SyndicateAgentMandate__TooManyOpenSyndicates(s_limits.maxOpenSyndicates);
        }
        SyndicateRouter.OpenParams memory p = SyndicateRouter.OpenParams({
            amount0: amount0,
            amount1: amount1,
            tickLower: tickLower,
            tickUpper: tickUpper,
            minSkinBps: s_limits.skinBps,
            minLiquidity: minLiquidity,
            publicTerms: publicTerms
        });
        _approve(key, address(i_router), amount0, amount1);
        syndicateId = i_router.openSyndicate(key, p);
        _approve(key, address(i_router), 0, 0);

        _recordOpen(syndicateId);
        emit MandateAction(syndicateId, Action.OPEN, msg.sender, "");
    }

    /**
     * @notice Changes a Syndicate's public terms for new followers (P27).
     * @param syndicateId The Syndicate.
     * @param publicTerms The new terms.
     */
    function setPublicTerms(uint256 syndicateId, SyndicateRouter.PublicTerms calldata publicTerms)
        external
        nonReentrant
        onlyOwner
    {
        i_router.setPublicTerms(syndicateId, publicTerms);
    }

    /**
     * @notice Withdraws some of the mandate's shares. Below the skin floor this auto-exits everyone (P21).
     * @param syndicateId The Syndicate.
     * @param shares The shares to withdraw.
     */
    function leaderWithdraw(uint256 syndicateId, uint128 shares) external nonReentrant onlyOwner {
        i_router.leaderWithdraw(syndicateId, shares);
        if (!i_router.getSyndicate(syndicateId).open) --s_openSyndicates;
        emit MandateAction(syndicateId, Action.WITHDRAW_SHARES, msg.sender, "");
    }

    /**
     * @notice Closes a Syndicate (P22).
     * @param syndicateId The Syndicate.
     */
    function leaderClose(uint256 syndicateId) external nonReentrant onlyOwner {
        i_router.leaderClose(syndicateId);
        --s_openSyndicates;
        emit MandateAction(syndicateId, Action.CLOSE, msg.sender, "");
    }

    /**
     * @notice Sends tokens held by the mandate to the owner. The only way money leaves the mandate (A5), apart from
     * the agent's gas refunds out of the gas budget.
     * @param currency The token, or the zero address for the gas budget (native currency).
     * @param amount The amount.
     */
    function withdraw(Currency currency, uint256 amount) external nonReentrant onlyOwner {
        if (currency.isAddressZero()) {
            (bool ok,) = i_owner.call{value: amount}("");
            if (!ok) revert SyndicateAgentMandate__NativeTransferFailed();
        } else {
            IERC20(Currency.unwrap(currency)).safeTransfer(i_owner, amount);
        }
        emit Withdrawn(currency, amount);
    }

    /**
     * @notice Sets, rotates or revokes (zero address) the agent (A9).
     * @param agent The new agent key.
     */
    function setAgent(address agent) external onlyOwner {
        s_agent = agent;
        emit AgentSet(agent);
    }

    /**
     * @notice Pauses or resumes the agent (A9). The owner can act either way.
     * @param paused True to pause.
     */
    function setPaused(bool paused) external onlyOwner {
        s_paused = paused;
        emit PausedSet(paused);
    }

    /*//////////////////////////////////////////////////////////////
                            INTERNAL FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /// @dev A3: width, the agent's own cooldown, the daily cap and a non-zero slippage limit. Records the rebalance.
    function _checkAgentRebalance(uint256 syndicateId, int24 tickLower, int24 tickUpper, uint128 minLiquidity)
        internal
    {
        Limits storage limits = s_limits;
        if (!limits.canRebalance) revert SyndicateAgentMandate__RebalanceNotAllowed();
        _checkWidth(tickLower, tickUpper, limits.minWidthTicks, limits.maxWidthTicks);
        if (minLiquidity == 0) revert SyndicateAgentMandate__ZeroSlippageLimit();

        uint256 last = s_lastAgentRebalanceAt[syndicateId];
        if (last != 0 && block.timestamp < last + limits.minRebalanceInterval) {
            revert SyndicateAgentMandate__RebalanceTooSoon(last + limits.minRebalanceInterval);
        }

        uint256 today = block.timestamp / 1 days;
        if (today != s_rebalanceDay) {
            s_rebalanceDay = today;
            s_rebalancesToday = 0;
        }
        if (s_rebalancesToday >= limits.maxRebalancesPerDay) {
            revert SyndicateAgentMandate__DailyRebalanceCapReached(limits.maxRebalancesPerDay);
        }

        ++s_rebalancesToday;
        s_lastAgentRebalanceAt[syndicateId] = block.timestamp;
    }

    /// @dev A4: pool allowlist, minimum fee, skin, capital (block-start value), width and a slippage limit.
    function _checkAgentFill(
        SyndicateOrderBook.Order memory order,
        Limits memory limits,
        uint128 amount0,
        uint128 amount1,
        int24 tickLower,
        int24 tickUpper,
        uint128 minLiquidity
    ) internal {
        if (!limits.canFillOrders) revert SyndicateAgentMandate__FillNotAllowed();
        PoolId poolId = order.key.toId();
        if (!s_allowedPools[poolId]) revert SyndicateAgentMandate__PoolNotAllowed(poolId);
        if (order.terms.cutBps < limits.minOrderCutBps) {
            revert SyndicateAgentMandate__OrderCutTooLow(order.terms.cutBps, limits.minOrderCutBps);
        }
        if (order.terms.minSkinBps > limits.skinBps) {
            revert SyndicateAgentMandate__OrderSkinTooHigh(order.terms.minSkinBps, limits.skinBps);
        }
        _checkWidth(tickLower, tickUpper, limits.minWidthTicks, limits.maxWidthTicks);
        if (minLiquidity == 0) revert SyndicateAgentMandate__ZeroSlippageLimit();

        (uint160 sqrtPriceX96,) = i_hook.snapshotPrice(order.key);
        uint256 value = PriceMath.valueInToken1(amount0, amount1, sqrtPriceX96);
        if (value > limits.maxCapitalPerFill) {
            revert SyndicateAgentMandate__CapitalAboveLimit(value, limits.maxCapitalPerFill);
        }
    }

    /// @dev Approves exactly `amount0`/`amount1` of the pool's tokens to `spender` (zero to reset).
    function _approve(PoolKey memory key, address spender, uint128 amount0, uint128 amount1) internal {
        IERC20(Currency.unwrap(key.currency0)).forceApprove(spender, amount0);
        IERC20(Currency.unwrap(key.currency1)).forceApprove(spender, amount1);
    }

    function _recordOpen(uint256 syndicateId) internal {
        s_syndicateIds.push(syndicateId);
        ++s_openSyndicates;
    }

    /**
     * @dev Pays `msg.sender` back for this call: gas used since `gasStart` plus GAS_OVERHEAD, at the transaction's gas
     * price capped at base fee + MAX_PRIORITY_FEE, and never more than the budget holds. A refund that can't be
     * delivered (2,300 gas stipend) is skipped rather than failing the action.
     */
    function _refundGas(uint256 gasStart) internal {
        uint256 price = tx.gasprice;
        uint256 maxPrice = block.basefee + MAX_PRIORITY_FEE;
        if (price > maxPrice) price = maxPrice;
        uint256 amount = (gasStart - gasleft() + GAS_OVERHEAD) * price;
        uint256 budget = address(this).balance;
        if (amount > budget) amount = budget;
        if (amount == 0) return;
        (bool ok,) = msg.sender.call{value: amount, gas: 2300}("");
        if (ok) emit GasRefunded(msg.sender, amount);
    }

    /*//////////////////////////////////////////////////////////////
                        INTERNAL VIEW & PURE FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    function _checkNote(string calldata note) internal pure {
        if (bytes(note).length > MAX_NOTE_LENGTH) revert SyndicateAgentMandate__NoteTooLong(bytes(note).length);
    }

    function _checkWidth(int24 tickLower, int24 tickUpper, int24 minWidth, int24 maxWidth) internal pure {
        int24 width = tickUpper - tickLower;
        if (width < minWidth || width > maxWidth) {
            revert SyndicateAgentMandate__RangeWidthOutOfBounds(width, minWidth, maxWidth);
        }
    }

    /*//////////////////////////////////////////////////////////////
                    EXTERNAL & PUBLIC VIEW & PURE FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    function getOwner() external view returns (address) {
        return i_owner;
    }

    function getAgent() external view returns (address) {
        return s_agent;
    }

    function isPaused() external view returns (bool) {
        return s_paused;
    }

    function getFactory() external view returns (address) {
        return i_factory;
    }

    function getRouter() external view returns (SyndicateRouter) {
        return i_router;
    }

    function getOrderBook() external view returns (SyndicateOrderBook) {
        return i_orderBook;
    }

    function getLimits() external view returns (Limits memory) {
        return s_limits;
    }

    function isPoolAllowed(PoolId poolId) external view returns (bool) {
        return s_allowedPools[poolId];
    }

    function getAllowedPools() external view returns (PoolId[] memory) {
        return s_allowedPoolList;
    }

    /// @notice Every Syndicate this mandate has opened or filled, open or closed.
    function getSyndicateIds() external view returns (uint256[] memory) {
        return s_syndicateIds;
    }

    /// @notice The gas budget left for the agent's transactions, in native currency.
    function getGasBudget() external view returns (uint256) {
        return address(this).balance;
    }

    function getOpenSyndicateCount() external view returns (uint8) {
        return s_openSyndicates;
    }

    /// @notice When the agent last rebalanced a Syndicate (0 if never).
    function getLastAgentRebalanceAt(uint256 syndicateId) external view returns (uint256) {
        return s_lastAgentRebalanceAt[syndicateId];
    }

    /// @notice Agent rebalances used today, and the daily cap.
    function getRebalancesToday() external view returns (uint8 used, uint8 cap) {
        used = s_rebalanceDay == block.timestamp / 1 days ? s_rebalancesToday : 0;
        cap = s_limits.maxRebalancesPerDay;
    }
}
