// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";

import {SyndicateRouter, SyndicateRouter__CapacityReached} from "../../src/core/SyndicateRouter.sol";
import {
    SyndicateOrderBook,
    SyndicateOrderBook__InvalidParams,
    SyndicateOrderBook__ManagerAmountBelowOrder,
    SyndicateOrderBook__NotOrderOwner,
    SyndicateOrderBook__OrderNotOpen,
    SyndicateOrderBook__OrderVersionChanged,
    SyndicateOrderBook__PoolLiquidityTooLow,
    SyndicateOrderBook__SkinBelowOrder,
    SyndicateOrderBook__WrongHook
} from "../../src/core/SyndicateOrderBook.sol";
import {UnitBase} from "../utils/UnitBase.sol";

/// @notice Order book unit tests: passive LP orders (P28) and filling them into a new Syndicate (P26, P29).
contract SyndicateOrderBookTest is UnitBase {
    uint16 constant ORDER_CUT_BPS = 1_000; // Alex offers 10%
    uint16 constant ORDER_MIN_SKIN_BPS = 5_000; // the manager must keep ≥ 50%
    uint128 constant ORDER_MIN_MANAGER = 40e18; // the manager must invest ≥ 40 of value
    uint128 constant ALEX_ESCROW = 10e18;

    function _createOrder() internal returns (uint256 orderId) {
        vm.prank(alex);
        orderId = orderBook.createOrder(
            poolKey, true, ALEX_ESCROW, _orderTerms(ORDER_CUT_BPS, ORDER_MIN_SKIN_BPS, ORDER_MIN_MANAGER, 1e18)
        );
    }

    /// @dev Bob fills with 50 of value, skin 50%, public terms 15% for later followers.
    function _fill(uint256 orderId) internal returns (uint256 id) {
        vm.prank(bob);
        id = orderBook.fillOrder(orderId, 0, _openParams(ORDER_MIN_SKIN_BPS, PUBLIC_CUT_BPS, 0));
    }

    // ---------------------------------------------------------------------------------------------
    // Orders (P28)
    // ---------------------------------------------------------------------------------------------

    function test_createOrder_escrows() public {
        uint256 before = currency0.balanceOf(alex);
        uint256 orderId = _createOrder();
        assertEq(before - currency0.balanceOf(alex), ALEX_ESCROW);
        assertEq(currency0.balanceOf(address(orderBook)), ALEX_ESCROW);
        SyndicateOrderBook.Order memory o = orderBook.getOrder(orderId);
        assertEq(o.owner, alex);
        assertEq(uint8(o.status), uint8(SyndicateOrderBook.OrderStatus.OPEN));
        assertEq(o.terms.cutBps, ORDER_CUT_BPS);
    }

    function test_createOrder_validates() public {
        vm.startPrank(alex);
        vm.expectRevert(SyndicateOrderBook__InvalidParams.selector); // fee > 100%
        orderBook.createOrder(poolKey, true, ALEX_ESCROW, _orderTerms(10_001, ORDER_MIN_SKIN_BPS, 0, 0));
        vm.expectRevert(SyndicateOrderBook__InvalidParams.selector); // skin 0
        orderBook.createOrder(poolKey, true, ALEX_ESCROW, _orderTerms(ORDER_CUT_BPS, 0, 0, 0));
        vm.expectRevert(SyndicateOrderBook__InvalidParams.selector); // amount 0
        orderBook.createOrder(poolKey, true, 0, _orderTerms(ORDER_CUT_BPS, ORDER_MIN_SKIN_BPS, 0, 0));
        PoolKey memory other = poolKey;
        other.hooks = IHooks(address(0));
        vm.expectRevert(SyndicateOrderBook__WrongHook.selector);
        orderBook.createOrder(other, true, ALEX_ESCROW, _orderTerms(ORDER_CUT_BPS, ORDER_MIN_SKIN_BPS, 0, 0));
        vm.stopPrank();
    }

    function test_editOrder_bumpsVersion_onlyOwner() public {
        uint256 orderId = _createOrder();
        vm.prank(bob);
        vm.expectRevert(SyndicateOrderBook__NotOrderOwner.selector);
        orderBook.editOrder(orderId, _orderTerms(2_000, ORDER_MIN_SKIN_BPS, 0, 0));

        vm.prank(alex);
        orderBook.editOrder(orderId, _orderTerms(2_000, 3_000, 10e18, 0));
        SyndicateOrderBook.Order memory o = orderBook.getOrder(orderId);
        assertEq(o.version, 1);
        assertEq(o.terms.cutBps, 2_000);
        assertEq(o.terms.minSkinBps, 3_000);
    }

    function test_cancelOrder_refunds() public {
        uint256 orderId = _createOrder();
        uint256 before = currency0.balanceOf(alex);
        vm.prank(alex);
        orderBook.cancelOrder(orderId);
        assertEq(currency0.balanceOf(alex) - before, ALEX_ESCROW);
        assertEq(currency0.balanceOf(address(orderBook)), 0);
    }

    // ---------------------------------------------------------------------------------------------
    // Fill (P26, P29)
    // ---------------------------------------------------------------------------------------------

    function test_fill_opensSyndicateWithOwnerAsFirstFollowerAtOwnFee() public {
        uint256 orderId = _createOrder();
        uint256 id = _fill(orderId);

        SyndicateRouter.Syndicate memory s = router.getSyndicate(id);
        assertEq(s.leader, bob);
        assertEq(s.minSkinBps, ORDER_MIN_SKIN_BPS);
        assertEq(s.publicTerms.cutBps, PUBLIC_CUT_BPS, "later followers pay the manager's public fee");

        SyndicateRouter.Follower memory f = router.getFollower(id, alex);
        assertGt(f.shares, 0);
        assertEq(f.cutBps, ORDER_CUT_BPS, "Alex pays his own fee");
        assertApproxEqRel(uint256(f.shares) * 6, s.totalShares, 0.01e18, "10 of 60 value");

        SyndicateOrderBook.Order memory o = orderBook.getOrder(orderId);
        assertEq(uint8(o.status), uint8(SyndicateOrderBook.OrderStatus.FILLED));
        assertEq(o.syndicateId, id);
        assertEq(currency0.balanceOf(address(orderBook)), 0, "escrow moved to the router");
        assertEq(hook.getSyndicateRecord(id).followerJoins, 1);
        _assertSolvent(id);
    }

    function test_fill_thenLaterFollowerPaysPublicFee() public {
        uint256 id = _fill(_createOrder());
        _join(carol, id, 10e18, 0);
        assertEq(router.getFollower(id, alex).cutBps, ORDER_CUT_BPS);
        assertEq(router.getFollower(id, carol).cutBps, PUBLIC_CUT_BPS);
    }

    function test_fill_revertsWhenOrderEditedAfterManagerSigned() public {
        uint256 orderId = _createOrder();
        vm.prank(alex);
        orderBook.editOrder(orderId, _orderTerms(500, ORDER_MIN_SKIN_BPS, ORDER_MIN_MANAGER, 0));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SyndicateOrderBook__OrderVersionChanged.selector, 0, 1));
        orderBook.fillOrder(orderId, 0, _openParams(ORDER_MIN_SKIN_BPS, PUBLIC_CUT_BPS, 0));
    }

    function test_fill_revertsBelowOrdersSkin() public {
        uint256 orderId = _createOrder();
        vm.prank(bob);
        vm.expectRevert(
            abi.encodeWithSelector(SyndicateOrderBook__SkinBelowOrder.selector, 4_000, ORDER_MIN_SKIN_BPS)
        );
        orderBook.fillOrder(orderId, 0, _openParams(4_000, PUBLIC_CUT_BPS, 0));
    }

    function test_fill_revertsBelowMinimumManagerAmount() public {
        vm.prank(alex);
        uint256 orderId = orderBook.createOrder(
            poolKey, true, ALEX_ESCROW, _orderTerms(ORDER_CUT_BPS, ORDER_MIN_SKIN_BPS, 100e18, 0)
        ); // manager must invest ≥ 100; Bob brings 50
        vm.prank(bob);
        vm.expectPartialRevert(SyndicateOrderBook__ManagerAmountBelowOrder.selector);
        orderBook.fillOrder(orderId, 0, _openParams(ORDER_MIN_SKIN_BPS, PUBLIC_CUT_BPS, 0));
    }

    function test_fill_revertsBelowPoolLiquidityFloor() public {
        vm.prank(alex);
        uint256 orderId = orderBook.createOrder(
            poolKey, true, ALEX_ESCROW, _orderTerms(ORDER_CUT_BPS, ORDER_MIN_SKIN_BPS, 0, type(uint128).max)
        );
        vm.prank(bob);
        vm.expectPartialRevert(SyndicateOrderBook__PoolLiquidityTooLow.selector);
        orderBook.fillOrder(orderId, 0, _openParams(ORDER_MIN_SKIN_BPS, PUBLIC_CUT_BPS, 0));
    }

    function test_fill_revertsIfEscrowExceedsManagersSkinCapacity() public {
        vm.prank(alex);
        uint256 orderId = orderBook.createOrder(
            poolKey, true, 60e18, _orderTerms(ORDER_CUT_BPS, ORDER_MIN_SKIN_BPS, 0, 0)
        ); // 60 of escrow vs Bob's 50 at 50% skin: doesn't fit
        vm.prank(bob);
        vm.expectPartialRevert(SyndicateRouter__CapacityReached.selector);
        orderBook.fillOrder(orderId, 0, _openParams(ORDER_MIN_SKIN_BPS, PUBLIC_CUT_BPS, 0));
    }

    function test_fill_onlyOnce() public {
        uint256 orderId = _createOrder();
        _fill(orderId);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(SyndicateOrderBook__OrderNotOpen.selector, orderId));
        orderBook.fillOrder(orderId, 0, _openParams(ORDER_MIN_SKIN_BPS, PUBLIC_CUT_BPS, 0));
    }
}
