// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";

import {SyndicateHook} from "../../src/core/SyndicateHook.sol";
import {
    SyndicateRouter,
    SyndicateRouter__BelowMinimumJoin,
    SyndicateRouter__CapacityReached,
    SyndicateRouter__FeeAboveLimit,
    SyndicateRouter__InsufficientShares,
    SyndicateRouter__InvalidParams,
    SyndicateRouter__NotDeployer,
    SyndicateRouter__NotLeader,
    SyndicateRouter__NotOrderBook,
    SyndicateRouter__OrderBookAlreadySet,
    SyndicateRouter__SharesBelowMinimum,
    SyndicateRouter__SyndicateNotOpen,
    SyndicateRouter__WrongHook,
    SyndicateRouter__ZeroAddress
} from "../../src/core/SyndicateRouter.sol";
import {ExitReason} from "../../src/libraries/SyndicateTypes.sol";
import {UnitBase} from "../utils/UnitBase.sol";

/// @notice Router unit tests: open (P21), public terms (P27), join and capacity (P19, P21), per-follower fees
/// (P1, P20, P25), leave (Rule 3), manager withdraw and auto-exit (Rule 2), close with lazy payouts (P22),
/// rebalance (P5, P14), order-book-only entry points (P29), views (P3).
contract SyndicateRouterTest is UnitBase {
    using StateLibrary for *;

    // ---------------------------------------------------------------------------------------------
    // Open
    // ---------------------------------------------------------------------------------------------

    function test_open_createsOnePositionOwnedByTheManager() public {
        uint256 id = _openSyndicate();
        SyndicateRouter.Syndicate memory s = router.getSyndicate(id);

        assertTrue(s.open);
        assertEq(s.leader, bob);
        assertEq(s.minSkinBps, MIN_SKIN_BPS);
        assertEq(s.publicTerms.cutBps, PUBLIC_CUT_BPS);
        assertEq(s.totalShares, s.liquidity);
        assertEq(s.leaderShares, s.totalShares);

        bytes32 positionId = keccak256(abi.encodePacked(address(router), int24(-600), int24(600), bytes32(id)));
        assertEq(manager.getPositionLiquidity(poolId, positionId), s.liquidity);
        assertEq(hook.getSyndicateRecord(id).leader, bob);
        assertEq(hook.getLeaderStats(bob).syndicatesOpened, 1);
        _assertSolvent(id);
    }

    function test_open_validatesParams() public {
        vm.startPrank(bob);
        vm.expectRevert(SyndicateRouter__InvalidParams.selector); // skin 0
        router.openSyndicate(poolKey, _openParams(0, PUBLIC_CUT_BPS, 0));
        vm.expectRevert(SyndicateRouter__InvalidParams.selector); // skin > 100%
        router.openSyndicate(poolKey, _openParams(10_001, PUBLIC_CUT_BPS, 0));
        vm.expectRevert(SyndicateRouter__InvalidParams.selector); // fee > 100%
        router.openSyndicate(poolKey, _openParams(MIN_SKIN_BPS, 10_001, 0));

        PoolKey memory other = poolKey;
        other.hooks = IHooks(address(0));
        vm.expectRevert(SyndicateRouter__WrongHook.selector);
        router.openSyndicate(other, _openParams(MIN_SKIN_BPS, PUBLIC_CUT_BPS, 0));
        vm.stopPrank();
    }

    // ---------------------------------------------------------------------------------------------
    // Public terms (P27)
    // ---------------------------------------------------------------------------------------------

    function test_publicTerms_editableByManager_existingFollowersKeepTheirFee() public {
        uint256 id = _openWithFollower(); // Alex joined at 15%
        vm.prank(bob);
        router.setPublicTerms(id, SyndicateRouter.PublicTerms({cutBps: 2_500, minJoinValue: 0}));

        assertEq(router.getSyndicate(id).publicTerms.cutBps, 2_500);
        assertEq(router.getFollower(id, alex).cutBps, PUBLIC_CUT_BPS, "Alex keeps the fee he joined with");
        _join(carol, id, 10e18, 0);
        assertEq(router.getFollower(id, carol).cutBps, 2_500, "Carol joins at the new public fee");
    }

    function test_publicTerms_onlyManager() public {
        uint256 id = _openSyndicate();
        vm.prank(alex);
        vm.expectRevert(SyndicateRouter__NotLeader.selector);
        router.setPublicTerms(id, SyndicateRouter.PublicTerms({cutBps: 0, minJoinValue: 0}));
    }

    function test_join_revertsIfFeeRaisedAboveFollowersLimit() public {
        uint256 id = _openSyndicate(); // public fee 15%
        vm.prank(bob); // the manager front-runs the join with a higher fee
        router.setPublicTerms(id, SyndicateRouter.PublicTerms({cutBps: 4_000, minJoinValue: 0}));

        vm.prank(alex);
        vm.expectRevert(abi.encodeWithSelector(SyndicateRouter__FeeAboveLimit.selector, 4_000, PUBLIC_CUT_BPS));
        router.join(id, SyndicateRouter.JoinParams({amount0: 10e18, amount1: 0, minShares: 0, maxCutBps: PUBLIC_CUT_BPS}));
    }

    function test_join_revertsBelowMinimumJoin() public {
        vm.prank(bob);
        uint256 id = router.openSyndicate(poolKey, _openParams(MIN_SKIN_BPS, PUBLIC_CUT_BPS, 20e18)); // min 20 value
        vm.prank(alex);
        vm.expectPartialRevert(SyndicateRouter__BelowMinimumJoin.selector);
        router.join(id, SyndicateRouter.JoinParams({amount0: 10e18, amount1: 0, minShares: 0, maxCutBps: 10_000}));
        _join(alex, id, 10e18, 10e18); // 20 of value: fine
    }

    // ---------------------------------------------------------------------------------------------
    // Join (P19, P21)
    // ---------------------------------------------------------------------------------------------

    function test_join_mintsSharesByValue() public {
        uint256 id = _openWithFollower();
        SyndicateRouter.Syndicate memory s = router.getSyndicate(id);
        uint128 alexShares = router.getFollower(id, alex).shares;

        // Alex added 10 of value to Bob's 50 → ~1/6 of all shares (minus his own small swap cost).
        assertApproxEqRel(uint256(alexShares) * 6, s.totalShares, 0.01e18);
        assertLe(uint256(alexShares) * 6, s.totalShares, "joiner pays his own swap cost");
        assertEq(s.totalShares - s.leaderShares, alexShares);
        assertEq(router.getFollower(id, alex).cutBps, PUBLIC_CUT_BPS);

        bytes32 positionId = keccak256(abi.encodePacked(address(router), int24(-600), int24(600), bytes32(id)));
        assertEq(manager.getPositionLiquidity(poolId, positionId), s.liquidity, "one shared position");
        assertEq(hook.getSyndicateRecord(id).followerJoins, 1);
        _assertSolvent(id);
    }

    function test_join_revertsAtCapacity() public {
        uint256 id = _openSyndicate(5_000, PUBLIC_CUT_BPS); // manager keeps ≥ 50%: followers ≈ up to his 50
        vm.prank(alex);
        vm.expectPartialRevert(SyndicateRouter__CapacityReached.selector);
        router.join(id, SyndicateRouter.JoinParams({amount0: 30e18, amount1: 30e18, minShares: 0, maxCutBps: 10_000}));
        _join(alex, id, 20e18, 20e18); // 40 fits
    }

    function test_join_managerTopUpRaisesCapacity() public {
        uint256 id = _openSyndicate(5_000, PUBLIC_CUT_BPS);
        uint256 before = router.getCapacityShares(id);
        _join(bob, id, 10e18, 10e18);
        assertGt(router.getCapacityShares(id), before);
        SyndicateRouter.Syndicate memory s = router.getSyndicate(id);
        assertEq(s.leaderShares, s.totalShares, "top-up credited to the manager");
        assertEq(hook.getSyndicateRecord(id).followerJoins, 0, "a top-up is not a follower join");
    }

    function test_join_respectsMinShares() public {
        uint256 id = _openSyndicate();
        vm.prank(alex);
        vm.expectPartialRevert(SyndicateRouter__SharesBelowMinimum.selector);
        router.join(
            id, SyndicateRouter.JoinParams({amount0: 10e18, amount1: 0, minShares: type(uint128).max, maxCutBps: 10_000})
        );
    }

    function test_join_topUpKeepsOriginalFee() public {
        uint256 id = _openWithFollower(); // Alex at 15%
        vm.prank(bob);
        router.setPublicTerms(id, SyndicateRouter.PublicTerms({cutBps: 3_000, minJoinValue: 0}));
        _join(alex, id, 5e18, 0);
        assertEq(router.getFollower(id, alex).cutBps, PUBLIC_CUT_BPS);
    }

    // ---------------------------------------------------------------------------------------------
    // Fees (P1, P20, P25)
    // ---------------------------------------------------------------------------------------------

    function test_fees_eachFollowerPaysTheirOwnFee() public {
        uint256 id = _openWithFollower(); // Alex at 15%
        vm.prank(bob);
        router.setPublicTerms(id, SyndicateRouter.PublicTerms({cutBps: 3_000, minJoinValue: 0}));
        _join(carol, id, 10e18, 0); // Carol at 30%, same capital as Alex
        _nextBlock();
        // Settle everything earned so far (e.g. fees from Carol's own join swap) so the window below is clean.
        router.settleFor(id, alex);
        router.settleFor(id, carol);
        _claimAll(alex);
        _claimAll(carol);

        SyndicateHook.SyndicateRecord memory before = hook.getSyndicateRecord(id);
        uint256 bobBefore = _claimable(bob);
        _generateFees();
        router.collectFees(id);

        // Settle both followers: their net to them, their fee to Bob.
        router.settleFor(id, alex);
        router.settleFor(id, carol);
        uint256 alexNet = _claimable(alex);
        uint256 carolNet = _claimable(carol);

        SyndicateHook.SyndicateRecord memory rec = hook.getSyndicateRecord(id);
        uint256 fees = uint256(rec.fees0) + rec.fees1 - before.fees0 - before.fees1;
        uint256 bobGot = _claimable(bob) - bobBefore;

        // Carol has ~the same shares as Alex but pays 30% instead of 15%.
        uint256 alexGross = alexNet * 10_000 / (10_000 - PUBLIC_CUT_BPS);
        uint256 carolGross = carolNet * 10_000 / (10_000 - 3_000);
        assertApproxEqRel(alexGross, carolGross, 0.02e18, "same gross share");
        assertLt(carolNet, alexNet, "Carol keeps less (higher fee)");
        assertApproxEqAbs(alexNet + carolNet + bobGot, fees, 6, "fees fully distributed");
        assertLe(alexNet + carolNet + bobGot, fees, "never more than collected");
        _assertSolvent(id);
    }

    function test_fees_fromJoinersOwnSwapGoToExistingHolders() public {
        uint256 id = _openSyndicate();
        uint256 bobBefore = _claimable(bob);
        _join(alex, id, 10e18, 0); // single-token join: swaps half through the pool, incl. Bob's position
        SyndicateHook.SyndicateRecord memory rec = hook.getSyndicateRecord(id);
        uint256 joinFees = uint256(rec.fees0) + rec.fees1;
        assertGt(joinFees, 0);
        assertEq(_claimable(bob) - bobBefore, joinFees, "all to Bob, the only holder before the join");
        assertEq(_owed(id, alex), 0);
    }

    function test_fees_lateJoinerDoesNotGetEarlierFees() public {
        uint256 id = _openWithFollower();
        _generateFees();
        _nextBlock();
        _join(carol, id, 10e18, 0); // the join collects and distributes earlier fees first
        router.collectFees(id);
        assertEq(_owed(id, carol), 0, "Carol joined after those fees");
        assertGt(_owed(id, alex), 0);
    }

    function test_settleFor_paysManagerHisCut() public {
        uint256 id = _openWithFollower();
        _generateFees();
        router.collectFees(id);
        (uint256 cut0, uint256 cut1) = router.getPendingLeaderCut(id, alex);
        assertGt(cut0 + cut1, 0);
        uint256 bobBefore = _claimable(bob);
        vm.prank(bob);
        router.settleFor(id, alex);
        assertEq(_claimable(bob) - bobBefore, cut0 + cut1);
        (cut0, cut1) = router.getPendingLeaderCut(id, alex);
        assertEq(cut0 + cut1, 0);
    }

    function test_settleMany_collectsManagersCutFromEveryFollower() public {
        uint256 id = _openWithFollower(); // Alex
        _join(carol, id, 10e18, 0);
        _nextBlock();
        _generateFees();
        router.collectFees(id);

        (uint256 a0, uint256 a1) = router.getPendingLeaderCut(id, alex);
        (uint256 c0, uint256 c1) = router.getPendingLeaderCut(id, carol);
        uint256 alexOwed = _owed(id, alex);
        uint256 carolOwed = _owed(id, carol);
        assertGt(a0 + a1, 0);
        assertGt(c0 + c1, 0);
        uint256 bobBefore = _claimable(bob);
        uint256 alexBefore = _claimable(alex);
        uint256 carolBefore = _claimable(carol);

        address[] memory followers = new address[](3);
        (followers[0], followers[1], followers[2]) = (alex, carol, makeAddr("notAFollower"));
        vm.prank(bob);
        router.settleMany(id, followers);

        assertEq(_claimable(bob) - bobBefore, a0 + a1 + c0 + c1, "Bob gets every follower's cut");
        assertEq(_claimable(alex) - alexBefore, alexOwed, "Alex gets his net");
        assertEq(_claimable(carol) - carolBefore, carolOwed, "Carol gets her net");
        (a0, a1) = router.getPendingLeaderCut(id, alex);
        (c0, c1) = router.getPendingLeaderCut(id, carol);
        assertEq(a0 + a1 + c0 + c1, 0, "nothing left pending");
        _assertSolvent(id);
    }

    function test_claimMany_withdrawsEveryCurrencyOnce() public {
        uint256 id = _openWithFollower();
        _generateFees();
        _nextBlock();
        SyndicateRouter.Follower memory f = router.getFollower(id, alex);
        vm.prank(alex);
        router.leave(id, f.shares);
        uint256 owed0 = router.getClaimable(alex, currency0);
        uint256 owed1 = router.getClaimable(alex, currency1);
        assertGt(owed0 + owed1, 0);
        uint256 bal0 = currency0.balanceOf(alex);
        uint256 bal1 = currency1.balanceOf(alex);

        Currency[] memory currencies = new Currency[](3);
        (currencies[0], currencies[1], currencies[2]) = (currency0, currency1, currency0); // repeat is a no-op
        vm.prank(alex);
        uint256[] memory amounts = router.claimMany(currencies);

        assertEq(amounts[0], owed0);
        assertEq(amounts[1], owed1);
        assertEq(amounts[2], 0, "already claimed");
        assertEq(currency0.balanceOf(alex) - bal0, owed0);
        assertEq(currency1.balanceOf(alex) - bal1, owed1);
        assertEq(_claimable(alex), 0);
    }

    // ---------------------------------------------------------------------------------------------
    // Leave (Rule 3)
    // ---------------------------------------------------------------------------------------------

    function test_leave_anytime_returnsValueAndFees() public {
        uint256 id = _openWithFollower();
        _generateFees();
        _nextBlock();
        uint128 shares = router.getFollower(id, alex).shares;

        vm.prank(alex);
        router.leave(id, shares);

        assertTrue(router.getSyndicate(id).open, "the manager's position keeps running");
        assertEq(router.getFollower(id, alex).shares, 0);
        (uint256 a0, uint256 a1) = _claimAll(alex);
        assertApproxEqRel(a0 + a1, 10e18, 0.02e18);
        _assertSolvent(id);
    }

    function test_leave_partial() public {
        uint256 id = _openWithFollower();
        uint128 shares = router.getFollower(id, alex).shares;
        vm.prank(alex);
        router.leave(id, shares / 2);
        assertEq(router.getFollower(id, alex).shares, shares - shares / 2);
        _assertSolvent(id);
    }

    function test_leave_revertsAboveShares() public {
        uint256 id = _openWithFollower();
        uint128 shares = router.getFollower(id, alex).shares;
        vm.prank(alex);
        vm.expectPartialRevert(SyndicateRouter__InsufficientShares.selector);
        router.leave(id, shares + 1);
    }

    // ---------------------------------------------------------------------------------------------
    // Manager withdraw, auto-exit and close (Rule 2, P21, P22)
    // ---------------------------------------------------------------------------------------------

    function test_leaderWithdraw_withinSkinKeepsSyndicateOpen() public {
        uint256 id = _openWithFollower();
        SyndicateRouter.Syndicate memory before = router.getSyndicate(id);
        uint128 shares = before.leaderShares / 10;

        vm.prank(bob);
        router.leaderWithdraw(id, shares);

        SyndicateRouter.Syndicate memory s = router.getSyndicate(id);
        assertTrue(s.open);
        assertEq(s.leaderShares, before.leaderShares - shares);
        assertEq(_claimable(alex), 0, "followers untouched");
        _assertSolvent(id);
    }

    function test_leaderWithdraw_breakingSkinAutoExitsEveryone() public {
        uint256 id = _openWithFollower();
        _join(carol, id, 5e18, 5e18);
        _generateFees();
        _nextBlock();
        SyndicateRouter.Syndicate memory before = router.getSyndicate(id);

        vm.prank(bob);
        router.leaderWithdraw(id, before.leaderShares * 19 / 20); // far below his 20%

        assertFalse(router.getSyndicate(id).open, "auto-exit closed the Syndicate");
        assertGt(_owed(id, alex), 0, "Alex's payout reserved");
        assertGt(_owed(id, carol), 0, "Carol's payout reserved");
        assertEq(uint8(hook.getSyndicateRecord(id).exitReason), uint8(ExitReason.AUTO_EXIT));
        assertEq(hook.getLeaderStats(bob).autoExits, 1);
        _assertSolvent(id);
    }

    function test_close_followersCollectLazily_routerEndsEmpty() public {
        uint256 id = _openWithFollower();
        _join(carol, id, 5e18, 5e18);
        _generateFees();
        _nextBlock();

        vm.prank(bob);
        router.leaderClose(id);
        assertEq(uint8(hook.getSyndicateRecord(id).exitReason), uint8(ExitReason.LEADER_CLOSED));

        uint128 a = router.getFollower(id, alex).shares;
        uint128 c = router.getFollower(id, carol).shares;
        vm.prank(alex);
        router.leave(id, a);
        vm.prank(carol);
        router.leave(id, c);

        (uint256 a0, uint256 a1) = _claimAll(alex);
        (uint256 c0, uint256 c1) = _claimAll(carol);
        (uint256 b0, uint256 b1) = _claimAll(bob);
        assertApproxEqRel(a0 + a1, 10e18, 0.02e18);
        assertApproxEqRel(c0 + c1, 10e18, 0.02e18);
        assertApproxEqRel(b0 + b1, 50e18, 0.02e18);
        assertLe(currency0.balanceOf(address(router)), 10, "only rounding dust left");
        assertLe(currency1.balanceOf(address(router)), 10, "only rounding dust left");
    }

    function test_managerOnly() public {
        uint256 id = _openWithFollower();
        vm.startPrank(alex);
        vm.expectRevert(SyndicateRouter__NotLeader.selector);
        router.leaderClose(id);
        vm.expectRevert(SyndicateRouter__NotLeader.selector);
        router.leaderWithdraw(id, 1);
        vm.expectRevert(SyndicateRouter__NotLeader.selector);
        router.rebalance(id, -1200, 1200, 0);
        vm.stopPrank();
    }

    function test_closedSyndicate_rejectsJoins() public {
        uint256 id = _openSyndicate();
        vm.prank(bob);
        router.leaderClose(id);
        vm.prank(alex);
        vm.expectRevert(abi.encodeWithSelector(SyndicateRouter__SyndicateNotOpen.selector, id));
        router.join(id, SyndicateRouter.JoinParams({amount0: 1e18, amount1: 0, minShares: 0, maxCutBps: 10_000}));
    }

    // ---------------------------------------------------------------------------------------------
    // Rebalance (P5, P14)
    // ---------------------------------------------------------------------------------------------

    function test_rebalance_movesEveryonesShares() public {
        uint256 id = _openWithFollower();
        SyndicateRouter.Syndicate memory before = router.getSyndicate(id);
        uint128 alexShares = router.getFollower(id, alex).shares;
        _pushPriceOutOfRange();
        assertGt(_tick(), 600);

        (int24 lower, int24 upper) = _alignedRangeAroundPrice();
        vm.prank(bob);
        router.rebalance(id, lower, upper, 0);

        SyndicateRouter.Syndicate memory s = router.getSyndicate(id);
        assertEq(s.tickLower, lower);
        assertEq(s.tickUpper, upper);
        assertGt(s.liquidity, 0);
        assertEq(s.totalShares, before.totalShares, "shares are unchanged by a rebalance");
        assertEq(router.getFollower(id, alex).shares, alexShares);
        assertEq(hook.getSyndicateRecord(id).rebalanceCount, 1);
        _assertSolvent(id);
    }

    // ---------------------------------------------------------------------------------------------
    // Order-book-only entry points (P29)
    // ---------------------------------------------------------------------------------------------

    function test_openForAndJoinFor_onlyOrderBook() public {
        vm.prank(bob);
        vm.expectRevert(SyndicateRouter__NotOrderBook.selector);
        router.openFor(bob, poolKey, _openParams(MIN_SKIN_BPS, PUBLIC_CUT_BPS, 0), 1, 1);

        uint256 id = _openSyndicate();
        vm.prank(alex);
        vm.expectRevert(SyndicateRouter__NotOrderBook.selector);
        router.joinFor(id, alex, 1e18, 0, 0); // a 0% fee for himself: refused
    }

    function test_setOrderBook_onlyOnce_onlyDeployer() public {
        vm.prank(alex);
        vm.expectRevert(SyndicateRouter__NotDeployer.selector);
        router.setOrderBook(alex);
        vm.expectRevert(SyndicateRouter__OrderBookAlreadySet.selector);
        router.setOrderBook(address(1));
        SyndicateRouter fresh = new SyndicateRouter(manager, hook);
        vm.expectRevert(SyndicateRouter__ZeroAddress.selector);
        fresh.setOrderBook(address(0));
        assertEq(router.getOrderBook(), address(orderBook));
    }

    // ---------------------------------------------------------------------------------------------
    // Views (P3, P21)
    // ---------------------------------------------------------------------------------------------

    function test_views_breakEvenCutAndCapacity() public {
        uint128 active = manager.getLiquidity(poolId);
        assertEq(router.breakEvenCutBps(poolKey, active), 5_000); // manager = half the active liquidity → 50%

        uint256 id = _openSyndicate(2_000, PUBLIC_CUT_BPS); // 20% skin → followers up to 4× the manager
        SyndicateRouter.Syndicate memory s = router.getSyndicate(id);
        assertEq(router.getCapacityShares(id), uint256(s.leaderShares) * 4);
    }
}
