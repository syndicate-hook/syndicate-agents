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

import {SyndicateHook} from "./SyndicateHook.sol";
import {SyndicateRouter} from "./SyndicateRouter.sol";
import {PriceMath} from "../libraries/PriceMath.sol";

error SyndicateOrderBook__WrongHook();
error SyndicateOrderBook__NativeCurrencyUnsupported();
error SyndicateOrderBook__InvalidParams();
error SyndicateOrderBook__NotOrderOwner();
error SyndicateOrderBook__OrderNotOpen(uint256 orderId);
error SyndicateOrderBook__OrderVersionChanged(uint32 expected, uint32 actual);
error SyndicateOrderBook__SkinBelowOrder(uint16 minSkinBps, uint16 orderMinSkinBps);
error SyndicateOrderBook__ManagerAmountBelowOrder(uint256 value, uint256 minManagerValue);
error SyndicateOrderBook__PoolLiquidityTooLow(uint128 liquidity, uint128 required);

/**
 * @title SyndicateOrderBook
 * @author Muzammil Quraishi
 * @notice The market side of Syndicate (DESIGN_PROBLEMS.md P28, P29). A passive LP who doesn't want any existing
 * Syndicate's terms posts an order here: escrows one of the pool's two tokens and sets their own terms (their fee,
 * the minimum the manager must invest himself, the minimum skin he must keep, a pool-liquidity floor). A manager
 * fills it, which opens a new Syndicate in SyndicateRouter with the order's owner as first follower at their own fee.
 * @dev The order book is the only caller of SyndicateRouter's `openFor` and `joinFor`. It holds escrow only for
 * open orders; on fill, the manager's capital and the escrow go straight to the router in the same transaction.
 * Invariant: token balance ≥ Σ open orders' escrow.
 */
contract SyndicateOrderBook is ReentrancyGuardTransient {
    using PoolIdLibrary for PoolKey;
    using SafeERC20 for IERC20;

    /*//////////////////////////////////////////////////////////////
                            TYPE DECLARATIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice A passive LP's terms for the manager who fills their order.
     * @param cutBps The fee this LP pays the manager (share of their fees), locked for their stake (P25).
     * @param minSkinBps The manager's Syndicate must keep at least this minimum skin, for its whole life (P26).
     * @param minManagerValue The manager must invest at least this much himself (token1 units, block-start price).
     * @param minPoolLiquidity The pool's block-start active liquidity must be at least this (P10).
     */
    struct OrderTerms {
        uint16 cutBps;
        uint16 minSkinBps;
        uint128 minManagerValue;
        uint128 minPoolLiquidity;
    }

    enum OrderStatus {
        NONE,
        OPEN,
        FILLED,
        CANCELLED
    }

    /**
     * @notice A passive LP's standing order, with escrowed tokens.
     * @param deposit0 True if the escrow is currency0, false for currency1.
     * @param version Bumped on every edit; a fill must name the version it saw (P16, P28).
     * @param syndicateId The Syndicate the order was filled into (0 until filled).
     */
    struct Order {
        address owner;
        OrderStatus status;
        bool deposit0;
        uint32 version;
        uint128 amount;
        uint256 syndicateId;
        OrderTerms terms;
        PoolKey key;
    }

    /*//////////////////////////////////////////////////////////////
                            STATE VARIABLES
    //////////////////////////////////////////////////////////////*/

    uint16 private constant BPS = 10_000;

    SyndicateRouter private immutable i_router;
    SyndicateHook private immutable i_hook;

    uint256 private s_nextOrderId = 1;
    mapping(uint256 orderId => Order order) internal s_orders;

    /*//////////////////////////////////////////////////////////////
                                EVENTS
    //////////////////////////////////////////////////////////////*/

    event OrderCreated(
        uint256 indexed orderId, address indexed owner, PoolId indexed poolId, bool deposit0, uint128 amount
    );
    event OrderEdited(uint256 indexed orderId, uint32 version, OrderTerms terms);
    event OrderCancelled(uint256 indexed orderId);
    event OrderFilled(uint256 indexed orderId, uint256 indexed syndicateId, address indexed leader, uint128 shares);

    /*//////////////////////////////////////////////////////////////
                                FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @param router The SyndicateRouter (which must then be wired to this order book with `setOrderBook`).
     * @param hook The SyndicateHook that Syndicate pools are created with.
     */
    constructor(SyndicateRouter router, SyndicateHook hook) {
        i_router = router;
        i_hook = hook;
    }

    /*//////////////////////////////////////////////////////////////
                            EXTERNAL FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Posts an order: escrows one of the pool's two tokens with the poster's own terms (P28).
     * @param key A pool created with the SyndicateHook (ERC-20 pair).
     * @param deposit0 True to escrow currency0, false for currency1.
     * @param amount The amount to escrow.
     * @param terms The poster's terms.
     * @return orderId The new order's id.
     */
    function createOrder(PoolKey calldata key, bool deposit0, uint128 amount, OrderTerms calldata terms)
        external
        nonReentrant
        returns (uint256 orderId)
    {
        if (address(key.hooks) != address(i_hook)) revert SyndicateOrderBook__WrongHook();
        if (key.currency0.isAddressZero()) revert SyndicateOrderBook__NativeCurrencyUnsupported();
        if (amount == 0) revert SyndicateOrderBook__InvalidParams();
        _validateTerms(terms);

        uint128 received = _transferIn(deposit0 ? key.currency0 : key.currency1, msg.sender, address(this), amount);

        orderId = s_nextOrderId++;
        Order storage order = s_orders[orderId];
        order.owner = msg.sender;
        order.status = OrderStatus.OPEN;
        order.deposit0 = deposit0;
        order.amount = received;
        order.terms = terms;
        order.key = key;
        emit OrderCreated(orderId, msg.sender, key.toId(), deposit0, received);
    }

    /**
     * @notice Replaces an open order's terms. Bumps `version`, so a fill signed against the old terms reverts.
     * @param orderId The order.
     * @param terms The new terms.
     */
    function editOrder(uint256 orderId, OrderTerms calldata terms) external {
        Order storage order = _openOrder(orderId);
        if (order.owner != msg.sender) revert SyndicateOrderBook__NotOrderOwner();
        _validateTerms(terms);
        order.terms = terms;
        order.version++;
        emit OrderEdited(orderId, order.version, terms);
    }

    /**
     * @notice Cancels an open order and refunds the escrow.
     * @param orderId The order.
     */
    function cancelOrder(uint256 orderId) external nonReentrant {
        Order storage order = _openOrder(orderId);
        if (order.owner != msg.sender) revert SyndicateOrderBook__NotOrderOwner();
        order.status = OrderStatus.CANCELLED;
        IERC20(Currency.unwrap(_escrowCurrency(order))).safeTransfer(msg.sender, order.amount);
        emit OrderCancelled(orderId);
    }

    /**
     * @notice A manager fills an order (P29): every term must be met, then a new Syndicate is opened with his
     * capital and the order's owner joins it as first follower at their own fee, in one transaction.
     * @param orderId The order.
     * @param expectedVersion The order version the manager saw; reverts if its owner edited it since (P28).
     * @param p The manager's capital, range, minimum skin (≥ the order's), slippage limit and public terms for
     * later followers.
     * @return syndicateId The new Syndicate's id.
     */
    function fillOrder(uint256 orderId, uint32 expectedVersion, SyndicateRouter.OpenParams calldata p)
        external
        nonReentrant
        returns (uint256 syndicateId)
    {
        Order storage order = _openOrder(orderId);
        if (order.version != expectedVersion) {
            revert SyndicateOrderBook__OrderVersionChanged(expectedVersion, order.version);
        }
        if (p.minSkinBps < order.terms.minSkinBps) {
            revert SyndicateOrderBook__SkinBelowOrder(p.minSkinBps, order.terms.minSkinBps);
        }
        (uint128 a0, uint128 a1) = _checkAndMoveManagerCapital(order, p);

        // Effects before the interactions with the router.
        order.status = OrderStatus.FILLED;
        PoolKey memory key = order.key;
        syndicateId = i_router.openFor(msg.sender, key, p, a0, a1);
        order.syndicateId = syndicateId;

        uint128 escrow = _transferIn(_escrowCurrency(order), address(this), address(i_router), order.amount);
        (uint128 e0, uint128 e1) = order.deposit0 ? (escrow, uint128(0)) : (uint128(0), escrow);
        uint128 shares = i_router.joinFor(syndicateId, order.owner, e0, e1, order.terms.cutBps);
        emit OrderFilled(orderId, syndicateId, msg.sender, shares);
    }

    /*//////////////////////////////////////////////////////////////
                            INTERNAL FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @dev Checks the order's pool floor (P10), moves the manager's capital straight to the router and checks it
     * meets the order's minimum manager amount, valued at the hook's block-start price (P26).
     * @return a0 currency0 the router received from the manager.
     * @return a1 currency1 the router received from the manager.
     */
    function _checkAndMoveManagerCapital(Order storage order, SyndicateRouter.OpenParams calldata p)
        internal
        returns (uint128 a0, uint128 a1)
    {
        (uint160 sqrtPriceX96, uint128 liquidity) = i_hook.snapshotPrice(order.key);
        if (liquidity < order.terms.minPoolLiquidity) {
            revert SyndicateOrderBook__PoolLiquidityTooLow(liquidity, order.terms.minPoolLiquidity);
        }
        a0 = _transferIn(order.key.currency0, msg.sender, address(i_router), p.amount0);
        a1 = _transferIn(order.key.currency1, msg.sender, address(i_router), p.amount1);
        uint256 managerValue = PriceMath.valueInToken1(a0, a1, sqrtPriceX96);
        if (managerValue < order.terms.minManagerValue) {
            revert SyndicateOrderBook__ManagerAmountBelowOrder(managerValue, order.terms.minManagerValue);
        }
    }

    /**
     * @dev Moves `amount` of `currency` from `from` (this contract or a user) to `to`, measuring what `to` actually
     * received (fee-on-transfer safe).
     */
    function _transferIn(Currency currency, address from, address to, uint128 amount) internal returns (uint128) {
        if (amount == 0) return 0;
        IERC20 token = IERC20(Currency.unwrap(currency));
        uint256 before = token.balanceOf(to);
        if (from == address(this)) token.safeTransfer(to, amount);
        else token.safeTransferFrom(from, to, amount);
        return uint128(token.balanceOf(to) - before);
    }

    /*//////////////////////////////////////////////////////////////
                    INTERNAL & PRIVATE VIEW & PURE FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /// @dev Returns an open order or reverts.
    function _openOrder(uint256 orderId) internal view returns (Order storage order) {
        order = s_orders[orderId];
        if (order.status != OrderStatus.OPEN) revert SyndicateOrderBook__OrderNotOpen(orderId);
    }

    function _escrowCurrency(Order storage order) internal view returns (Currency) {
        return order.deposit0 ? order.key.currency0 : order.key.currency1;
    }

    /// @dev Reverts on invalid terms: fee ≤ 100%, skin in (0, 100%].
    function _validateTerms(OrderTerms calldata terms) internal pure {
        if (terms.cutBps > BPS || terms.minSkinBps == 0 || terms.minSkinBps > BPS) {
            revert SyndicateOrderBook__InvalidParams();
        }
    }

    /*//////////////////////////////////////////////////////////////
                    EXTERNAL & PUBLIC VIEW & PURE FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice An order.
     * @param orderId The order.
     * @return The order.
     */
    function getOrder(uint256 orderId) external view returns (Order memory) {
        return s_orders[orderId];
    }

    /// @notice The id the next order will get.
    function getNextOrderId() external view returns (uint256) {
        return s_nextOrderId;
    }

    /// @notice The SyndicateRouter this order book opens Syndicates in.
    function getRouter() external view returns (SyndicateRouter) {
        return i_router;
    }

    /// @notice The SyndicateHook that Syndicate pools are created with.
    function getHook() external view returns (SyndicateHook) {
        return i_hook;
    }
}
