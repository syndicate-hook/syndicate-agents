// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {SyndicateHook} from "../../src/core/SyndicateHook.sol";
import {SyndicateRouter} from "../../src/core/SyndicateRouter.sol";
import {ExitReason} from "../../src/libraries/SyndicateTypes.sol";
import {DealFlow} from "../utils/DealFlow.sol";

/**
 * @notice End-to-end on the script-deployed demo pool, covering both sides of the market:
 *  - order path: Alex posts an order → Bob fills it → Carol joins later at Bob's public fee;
 *  - then: trading fees → each follower pays their own fee → price leaves the range → rebalance (everyone moves)
 *    → Alex leaves → Bob closes → Carol collects → claims → Bob's on-chain history.
 */
contract DealLifecycleTest is DealFlow {
    function test_fullLifecycle_orderThenFollowers() public {
        // 1. Alex's order (10% fee, Bob ≥ 30% skin, Bob ≥ $100k) is filled by Bob with ≈ $200k.
        uint256 id = _runOrderFill();
        uint128 alexShares = router.getFollower(id, alex).shares;

        // 2. Carol joins later on Bob's public terms (15%).
        _nextBlock();
        uint128 carolShares = _follow(carol, id, 25_000e6);
        assertEq(router.getFollower(id, carol).cutBps, PUBLIC_CUT_BPS);
        assertApproxEqRel(carolShares, alexShares, 0.02e18, "same capital, same shares");
        SyndicateRouter.Syndicate memory start = router.getSyndicate(id);

        // 3. Trading fees; each follower pays their own fee when settled.
        _generateFees(10, 20_000e6);
        _nextBlock();
        router.collectFees(id);
        router.settleFor(id, alex);
        router.settleFor(id, carol);
        (uint256 a0, uint256 a1) = _claimable(alex);
        (uint256 c0, uint256 c1) = _claimable(carol);
        assertGt(a0 + a1, c0 + c1, "Alex (10%) keeps more than Carol (15%) on the same stake");

        // 4. The price runs out of the range; Bob rebalances and everyone moves with him.
        _swap(usdcIs0, 10_000_000e6);
        _nextBlock();
        assertTrue(_tick() < start.tickLower || _tick() >= start.tickUpper, "out of range");
        vm.warp(vm.getBlockTimestamp() + d.config.rebalanceCooldown);
        (int24 lower, int24 upper) = _rangeAround(1_000);
        vm.prank(bob);
        router.rebalance(id, lower, upper, 0);
        assertEq(router.getSyndicate(id).totalShares, start.totalShares);
        assertEq(hook.getSyndicateRecord(id).rebalanceCount, 1);

        // 5. More fees; Alex leaves whenever he wants; the Syndicate keeps running.
        _generateFees(5, 20_000e6);
        _nextBlock();
        vm.prank(alex);
        router.leave(id, alexShares);
        assertTrue(router.getSyndicate(id).open);

        // 6. Bob closes. Carol collects her payout afterwards, on her own schedule (P22).
        _nextBlock();
        vm.prank(bob);
        router.leaderClose(id);
        vm.prank(carol);
        router.leave(id, carolShares);

        _claimAllFor(alex);
        _claimAllFor(carol);
        _claimAllFor(bob);
        assertLe(weth.balanceOf(address(router)), 1e6, "only rounding dust left (mWETH)");
        assertLe(usdc.balanceOf(address(router)), 10, "only rounding dust left (mUSDC)");
        assertEq(usdc.balanceOf(address(orderBook)), 0, "no escrow left behind");

        // 7. Bob's history, browsable by future followers.
        SyndicateHook.SyndicateRecord memory rec = hook.getSyndicateRecord(id);
        assertEq(rec.leader, bob);
        assertEq(uint8(rec.exitReason), uint8(ExitReason.LEADER_CLOSED));
        assertEq(rec.followerJoins, 2);
        SyndicateHook.LeaderStats memory stats = hook.getLeaderStats(bob);
        assertEq(stats.syndicatesClosed, 1);
        assertEq(stats.followerJoins, 2);
        assertEq(stats.autoExits, 0);
    }

    function test_autoExit_protectsEveryFollower() public {
        uint256 id = _runOrderFill(); // Alex via order, skin 30%
        _follow(carol, id, 25_000e6);
        _generateFees(3, 20_000e6);
        _nextBlock();

        // Bob pulls most of his capital: below his 30% skin → the whole Syndicate closes.
        uint128 leaderShares = router.getSyndicate(id).leaderShares;
        vm.prank(bob);
        router.leaderWithdraw(id, leaderShares * 19 / 20);

        assertFalse(router.getSyndicate(id).open);
        assertEq(uint8(hook.getSyndicateRecord(id).exitReason), uint8(ExitReason.AUTO_EXIT));
        assertEq(hook.getLeaderStats(bob).autoExits, 1);
        (uint256 a0, uint256 a1) = router.getFollowerOwed(id, alex);
        (uint256 c0, uint256 c1) = router.getFollowerOwed(id, carol);
        assertGt(a0 + a1, 0, "Alex's payout reserved");
        assertGt(c0 + c1, 0, "Carol's payout reserved");
    }

    function _claimAllFor(address user) internal {
        vm.startPrank(user);
        router.claim(key.currency0);
        router.claim(key.currency1);
        vm.stopPrank();
    }
}
