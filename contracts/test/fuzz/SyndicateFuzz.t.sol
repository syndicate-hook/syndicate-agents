// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {SyndicateHook} from "../../src/core/SyndicateHook.sol";
import {SyndicateRouter, SyndicateRouter__InvalidParams} from "../../src/core/SyndicateRouter.sol";
import {
    SyndicateOrderBook__ManagerAmountBelowOrder,
    SyndicateOrderBook__SkinBelowOrder
} from "../../src/core/SyndicateOrderBook.sol";
import {ExitReason} from "../../src/libraries/SyndicateTypes.sol";
import {DealFlow} from "../utils/DealFlow.sol";

/// @notice Stateless fuzzing of Syndicate's core rules on the script-deployed demo pool (18/6 decimals, $2,500).
contract SyndicateFuzzTest is DealFlow {
    uint256 constant BPS = 10_000;

    function _open(uint16 minSkin, uint16 publicCut) internal returns (uint256 id) {
        SyndicateRouter.OpenParams memory p = _openParams(200_000e6, 2_000, minSkin, publicCut);
        vm.prank(bob);
        id = router.openSyndicate(key, p);
    }

    function _joinUsdc(address user, uint256 id, uint128 usdcAmount) internal returns (uint128 shares) {
        (uint128 a0, uint128 a1) = _usdcAmounts(usdcAmount);
        vm.prank(user);
        shares = router.join(id, SyndicateRouter.JoinParams({amount0: a0, amount1: a1, minShares: 0, maxCutBps: 10_000}));
    }

    function _claimAllFor(address user) internal {
        vm.startPrank(user);
        router.claim(key.currency0);
        router.claim(key.currency1);
        vm.stopPrank();
    }

    // ---------------------------------------------------------------------------------------------
    // Join: shares follow value (P19)
    // ---------------------------------------------------------------------------------------------

    function testFuzz_join_sharesFollowValue(uint128 aSeed, uint128 cSeed) public {
        uint128 aUsdc = uint128(bound(aSeed, 100e6, 150_000e6));
        uint128 cUsdc = uint128(bound(cSeed, 100e6, 150_000e6));
        uint256 id = _openStandardSyndicate();
        uint128 a = _follow(alex, id, aUsdc);
        _nextBlock();
        uint128 c = _follow(carol, id, cUsdc);

        assertApproxEqRel(uint256(a) * cUsdc, uint256(c) * aUsdc, 0.02e18);
        SyndicateRouter.Syndicate memory s = router.getSyndicate(id);
        assertEq(s.totalShares - s.leaderShares, uint256(a) + c);
    }

    // ---------------------------------------------------------------------------------------------
    // Fees: per-follower fees, fully distributed, never more than collected (P1, P20, P25)
    // ---------------------------------------------------------------------------------------------

    function testFuzz_fees_eachFollowerPaysTheirOwnFee(uint16 cutASeed, uint16 cutCSeed, uint8 roundsSeed) public {
        uint16 cutA = uint16(bound(cutASeed, 0, BPS));
        uint16 cutC = uint16(bound(cutCSeed, 0, BPS));
        uint256 id = _open(1_000, cutA);
        _joinUsdc(alex, id, 30_000e6); // Alex locked at cutA
        vm.prank(bob);
        router.setPublicTerms(id, SyndicateRouter.PublicTerms({cutBps: cutC, minJoinValue: 0}));
        _nextBlock();
        _joinUsdc(carol, id, 30_000e6); // Carol locked at cutC
        _nextBlock();
        // Settle everything earned so far (e.g. fees from Carol's own join swap) so the window below is clean.
        router.settleFor(id, alex);
        router.settleFor(id, carol);
        _claimAllFor(alex);
        _claimAllFor(carol);

        SyndicateHook.SyndicateRecord memory before = hook.getSyndicateRecord(id);
        (uint256 l0Before, uint256 l1Before) = _claimable(bob);
        _generateFees(bound(roundsSeed, 1, 6), 20_000e6);
        _nextBlock();
        router.collectFees(id);
        router.settleFor(id, alex);
        router.settleFor(id, carol);

        SyndicateHook.SyndicateRecord memory rec = hook.getSyndicateRecord(id);
        (uint256 l0, uint256 l1) = _claimable(bob);
        (uint256 a0, uint256 a1) = _claimable(alex);
        (uint256 c0, uint256 c1) = _claimable(carol);
        uint256 fees0 = rec.fees0 - before.fees0;
        uint256 fees1 = rec.fees1 - before.fees1;

        uint256 got0 = (l0 - l0Before) + a0 + c0;
        uint256 got1 = (l1 - l1Before) + a1 + c1;
        // Each settlement rounds a follower's fees down and carries the fraction into their next one, so a window
        // that starts right after a settlement can pay out up to 1 wei per follower (2 here) more than it collected.
        // Over a follower's whole life it never exceeds what was distributed (see the invariant suite's solvency).
        assertLe(got0, fees0 + 2, "token0: never more than collected (+ rounding carry)");
        assertLe(got1, fees1 + 2, "token1: never more than collected (+ rounding carry)");
        assertApproxEqAbs(got0, fees0, 4, "token0: fully distributed");
        assertApproxEqAbs(got1, fees1, 4, "token1: fully distributed");

        // Same stake: Alex's net / (1 − cutA) ≈ Carol's net / (1 − cutC), when both keep something.
        if (cutA < BPS && cutC < BPS) {
            assertApproxEqRel((a0 + a1) * (BPS - cutC), (c0 + c1) * (BPS - cutA), 0.03e18, "fees by own cut");
        }
    }

    // ---------------------------------------------------------------------------------------------
    // Skin rule: capacity on joins, auto-exit on the manager's withdrawals (Rule 2, P21)
    // ---------------------------------------------------------------------------------------------

    function testFuzz_leaderWithdraw_autoExitsIffBelowSkin(uint16 skinSeed, uint128 sharesSeed) public {
        uint16 skin = uint16(bound(skinSeed, 100, 8_000));
        uint256 id = _open(skin, PUBLIC_CUT_BPS);
        _joinUsdc(alex, id, 40_000e6); // ≈ 17% of the position: within every skin tested

        SyndicateRouter.Syndicate memory s = router.getSyndicate(id);
        uint128 shares = uint128(bound(sharesSeed, 1, s.leaderShares));
        bool expectOpen = (uint256(s.leaderShares) - shares) * BPS >= (uint256(s.totalShares) - shares) * skin;

        _nextBlock();
        vm.prank(bob);
        router.leaderWithdraw(id, shares);

        assertEq(router.getSyndicate(id).open, expectOpen);
        ExitReason reason = hook.getSyndicateRecord(id).exitReason;
        assertEq(uint8(reason), uint8(expectOpen ? ExitReason.OPEN : ExitReason.AUTO_EXIT));
    }

    function testFuzz_join_neverPushesManagerBelowSkin(uint16 skinSeed, uint128 usdcSeed) public {
        uint16 skin = uint16(bound(skinSeed, 1_000, BPS));
        uint256 id = _open(skin, PUBLIC_CUT_BPS);
        (uint128 j0, uint128 j1) = _usdcAmounts(uint128(bound(usdcSeed, 1_000e6, 1_000_000e6)));
        vm.prank(alex);
        try router.join(id, SyndicateRouter.JoinParams({amount0: j0, amount1: j1, minShares: 0, maxCutBps: 10_000})) {}
            catch {}

        SyndicateRouter.Syndicate memory s = router.getSyndicate(id);
        assertGe(uint256(s.leaderShares) * BPS, uint256(s.totalShares) * skin, "manager below his skin");
    }

    function testFuzz_open_validation(uint16 skin, uint16 cut) public {
        bool valid = skin > 0 && skin <= BPS && cut <= BPS;
        SyndicateRouter.OpenParams memory p = _openParams(10_000e6, 1_000, skin, cut);
        if (!valid) vm.expectRevert(SyndicateRouter__InvalidParams.selector);
        vm.prank(bob);
        router.openSyndicate(key, p);
    }

    // ---------------------------------------------------------------------------------------------
    // Orders: a fill succeeds iff it meets the order's terms (P26, P28, P29)
    // ---------------------------------------------------------------------------------------------

    function testFuzz_fill_honoursOrderTerms(uint128 minManagerSeed, uint16 orderSkinSeed, uint16 fillSkinSeed) public {
        uint128 minManagerUsdc = uint128(bound(minManagerSeed, 10_000e6, 400_000e6));
        uint16 orderSkin = uint16(bound(orderSkinSeed, 1_000, 6_000));
        uint16 fillSkin = uint16(bound(fillSkinSeed, 1_000, 6_000));
        // Bob brings ≈ $200k; skip ±2% around the manager-amount boundary (half/half rounding).
        vm.assume(minManagerUsdc < 196_000e6 || minManagerUsdc > 204_000e6);

        uint256 orderId = _postOrder(alex, 20_000e6, 1_000, orderSkin, minManagerUsdc);
        SyndicateRouter.OpenParams memory p = _openParams(200_000e6, 1_000, fillSkin, PUBLIC_CUT_BPS);

        vm.prank(bob);
        if (fillSkin < orderSkin) {
            vm.expectPartialRevert(SyndicateOrderBook__SkinBelowOrder.selector);
            orderBook.fillOrder(orderId, 0, p);
        } else if (minManagerUsdc > 204_000e6) {
            vm.expectPartialRevert(SyndicateOrderBook__ManagerAmountBelowOrder.selector);
            orderBook.fillOrder(orderId, 0, p);
        } else {
            uint256 id = orderBook.fillOrder(orderId, 0, p);
            assertEq(router.getSyndicate(id).minSkinBps, fillSkin);
            assertEq(router.getFollower(id, alex).cutBps, 1_000);
        }
    }
}
