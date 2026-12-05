// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {MockERC20} from "solmate/src/test/utils/mocks/MockERC20.sol";

import {AgentBase} from "../utils/AgentBase.sol";
import {SyndicateRouter} from "../../src/core/SyndicateRouter.sol";
import "../../src/agent/SyndicateAgentMandate.sol";

/// @notice Agent mandates (AGENTS_DESIGN.md A1–A9): factory, permissions, limits and the fee flow.
contract SyndicateAgentMandateTest is AgentBase {
    // ---------------------------------------------------------------------------------------------
    // Factory and setup (A1, A6)
    // ---------------------------------------------------------------------------------------------

    function test_factory_recordsMandate() public view {
        assertTrue(factory.isMandate(address(mandate)));
        assertFalse(factory.isMandate(bob));
        assertEq(factory.getMandateCount(), 1);
        assertEq(mandate.getOwner(), bob);
        assertEq(mandate.getAgent(), agent);
        assertEq(mandate.getFactory(), address(factory));
        assertTrue(mandate.isPoolAllowed(poolId));
        assertEq(mandate.getLimits().skinBps, SKIN_BPS);
    }

    function test_factory_listsMandatesPerOwner() public {
        SyndicateAgentMandate second = _createMandate(_limits(), _allowed(poolKey));
        address[] memory bobs = factory.getMandatesOf(bob);
        assertEq(bobs.length, 2);
        assertEq(bobs[0], address(mandate));
        assertEq(bobs[1], address(second));
        assertEq(factory.getMandatesOf(agent).length, 0);
    }

    function test_constructor_rejectsBadLimits() public {
        SyndicateAgentMandate.Limits memory limits = _limits();
        limits.maxWidthTicks = limits.minWidthTicks - 1;
        vm.expectRevert(SyndicateAgentMandate__InvalidParams.selector);
        _createMandate(limits, _allowed(poolKey));

        limits = _limits();
        limits.skinBps = 0;
        vm.expectRevert(SyndicateAgentMandate__InvalidParams.selector);
        _createMandate(limits, _allowed(poolKey));
    }

    function test_ownerOpen_mandateIsTheLeader() public {
        uint256 id = _ownerOpen();
        SyndicateRouter.Syndicate memory s = router.getSyndicate(id);
        assertEq(s.leader, address(mandate));
        assertEq(s.minSkinBps, SKIN_BPS, "skin is always the mandate's");
        assertEq(mandate.getOpenSyndicateCount(), 1);
        assertEq(mandate.getSyndicateIds()[0], id);
        assertEq(hook.getLeaderStats(address(mandate)).syndicatesOpened, 1, "the mandate builds its own record");
    }

    // ---------------------------------------------------------------------------------------------
    // Permissions (A2, A5, A9)
    // ---------------------------------------------------------------------------------------------

    function test_agentCannotTouchPrincipal() public {
        uint256 id = _ownerOpen();
        vm.startPrank(agent);
        vm.expectRevert(SyndicateAgentMandate__NotOwner.selector);
        mandate.withdraw(currency0, 1);
        vm.expectRevert(SyndicateAgentMandate__NotOwner.selector);
        mandate.leaderWithdraw(id, 1);
        vm.expectRevert(SyndicateAgentMandate__NotOwner.selector);
        mandate.leaderClose(id);
        vm.expectRevert(SyndicateAgentMandate__NotOwner.selector);
        mandate.setAgent(agent);
        vm.expectRevert(SyndicateAgentMandate__NotOwner.selector);
        mandate.setPublicTerms(id, SyndicateRouter.PublicTerms({cutBps: 0, minJoinValue: 0}));
        vm.stopPrank();
    }

    function test_strangerCannotOperate() public {
        uint256 id = _ownerOpen();
        vm.prank(stranger);
        vm.expectRevert(SyndicateAgentMandate__NotOperator.selector);
        mandate.collectFees(id, "");
    }

    function test_withdraw_alwaysPaysOwner() public {
        uint256 before = currency0.balanceOf(bob);
        vm.prank(bob);
        mandate.withdraw(currency0, 100e18);
        assertEq(currency0.balanceOf(bob) - before, 100e18);
    }

    // ---------------------------------------------------------------------------------------------
    // Gas budget: each owner pays for their own agent's transactions
    // ---------------------------------------------------------------------------------------------

    function _fundGas(uint256 amount) internal {
        vm.deal(bob, amount);
        vm.prank(bob);
        (bool ok,) = address(mandate).call{value: amount}("");
        assertTrue(ok);
    }

    function test_gas_agentIsPaidBackFromTheBudget() public {
        uint256 id = _ownerOpen();
        _fundGas(1 ether);
        vm.fee(1 gwei);
        vm.txGasPrice(2 gwei);

        vm.prank(agent);
        mandate.collectFees(id, "collect");

        uint256 refund = agent.balance;
        assertGe(refund, 21_000 * 2 gwei, "at least the base transaction cost");
        assertLt(refund, 1_000_000 * 2 gwei, "about what the call used");
        assertEq(mandate.getGasBudget(), 1 ether - refund, "paid out of this mandate's budget");
    }

    function test_gas_refundPriceIsCapped() public {
        uint256 id = _ownerOpen();
        _fundGas(1 ether);
        vm.fee(1 gwei);
        vm.txGasPrice(1_000 gwei);

        vm.prank(agent);
        mandate.collectFees(id, "collect");

        assertLt(agent.balance, 1_000_000 * 3 gwei, "priced at base fee + 2 gwei at most");
    }

    function test_gas_ownerIsNotPaidBack() public {
        uint256 id = _ownerOpen();
        _fundGas(1 ether);
        vm.txGasPrice(2 gwei);

        vm.prank(bob);
        mandate.collectFees(id, "collect");

        assertEq(mandate.getGasBudget(), 1 ether);
    }

    function test_gas_emptyBudgetStillActs() public {
        uint256 id = _ownerOpen();
        vm.txGasPrice(2 gwei);

        vm.prank(agent);
        mandate.collectFees(id, "collect");

        assertEq(agent.balance, 0);
    }

    function test_gas_ownerWithdrawsTheBudget() public {
        _fundGas(1 ether);
        vm.prank(bob);
        mandate.withdraw(Currency.wrap(address(0)), 0.4 ether);
        assertEq(bob.balance, 0.4 ether);
        assertEq(mandate.getGasBudget(), 0.6 ether);

        vm.prank(agent);
        vm.expectRevert(SyndicateAgentMandate__NotOwner.selector);
        mandate.withdraw(Currency.wrap(address(0)), 0.6 ether);
    }

    // ---------------------------------------------------------------------------------------------
    // Ability switches: what the owner hired the agent to do
    // ---------------------------------------------------------------------------------------------

    function test_switches_rebalanceOffBlocksAgentNotOwner() public {
        SyndicateAgentMandate.Limits memory limits = _limits();
        limits.canRebalance = false;
        limits.maxRebalancesPerDay = 0; // unused when rebalancing is off
        mandate = _createMandate(limits, _allowed(poolKey));
        _fundMandate();
        uint256 id = _ownerOpen();
        _nextBlock();

        vm.prank(agent);
        vm.expectRevert(SyndicateAgentMandate__RebalanceNotAllowed.selector);
        mandate.rebalance(id, -1200, 1200, 1, "recentre");

        vm.prank(bob);
        mandate.rebalance(id, -1200, 1200, 1, "the owner still can");
    }

    function test_switches_fillOffBlocksAgent() public {
        SyndicateAgentMandate.Limits memory limits = _limits();
        limits.canFillOrders = false;
        mandate = _createMandate(limits, _allowed(poolKey));
        _fundMandate();
        uint256 orderId = _alexOrder(2_000, 2_000);

        vm.prank(agent);
        vm.expectRevert(SyndicateAgentMandate__FillNotAllowed.selector);
        mandate.fillOrder(orderId, 0, 25e18, 25e18, -600, 600, 1, "fill");
    }

    function test_switches_collectStaysOnWithBothOff() public {
        SyndicateAgentMandate.Limits memory limits = _limits();
        limits.canRebalance = false;
        limits.canFillOrders = false;
        limits.minWidthTicks = 0; // unused with both off
        limits.maxWidthTicks = 0;
        mandate = _createMandate(limits, _allowed(poolKey));
        _fundMandate();
        uint256 id = _ownerOpen();

        vm.prank(agent);
        mandate.collectFees(id, "fees still get collected");
    }

    function test_switches_rebalanceOnStillNeedsADailyCap() public {
        SyndicateAgentMandate.Limits memory limits = _limits();
        limits.maxRebalancesPerDay = 0;
        vm.prank(bob);
        vm.expectRevert(SyndicateAgentMandate__InvalidParams.selector);
        factory.createMandate(agent, limits, _allowed(poolKey));
    }

    function test_pause_blocksAgentNotOwner() public {
        uint256 id = _ownerOpen();
        vm.prank(bob);
        mandate.setPaused(true);

        vm.prank(agent);
        vm.expectRevert(SyndicateAgentMandate__Paused.selector);
        mandate.collectFees(id, "");

        vm.prank(bob);
        mandate.collectFees(id, "owner still acts");
    }

    function test_setAgent_revokes() public {
        uint256 id = _ownerOpen();
        vm.prank(bob);
        mandate.setAgent(address(0));
        vm.prank(agent);
        vm.expectRevert(SyndicateAgentMandate__NotOperator.selector);
        mandate.collectFees(id, "");
    }

    function test_note_tooLong() public {
        uint256 id = _ownerOpen();
        bytes memory note = new bytes(281);
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(SyndicateAgentMandate__NoteTooLong.selector, 281));
        mandate.collectFees(id, string(note));
    }

    // ---------------------------------------------------------------------------------------------
    // Rebalance limits (A3)
    // ---------------------------------------------------------------------------------------------

    function test_agentRebalance_movesTheRangeAndExplains() public {
        uint256 id = _ownerOpen();
        _pushPriceOutOfRange();
        (int24 lower, int24 upper) = _alignedRangeAroundPrice();

        vm.expectEmit(true, true, true, true, address(mandate));
        emit SyndicateAgentMandate.MandateAction(id, SyndicateAgentMandate.Action.REBALANCE, agent, "recentre");
        _agentRebalance(id, lower, upper);

        SyndicateRouter.Syndicate memory s = router.getSyndicate(id);
        assertEq(s.tickLower, lower);
        assertEq(s.tickUpper, upper);
        (uint8 used,) = mandate.getRebalancesToday();
        assertEq(used, 1);
    }

    function test_agentRebalance_widthBounds() public {
        uint256 id = _ownerOpen();
        vm.startPrank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(SyndicateAgentMandate__RangeWidthOutOfBounds.selector, int24(120), 600, 2_400)
        );
        mandate.rebalance(id, -60, 60, 1, "");
        vm.expectRevert(
            abi.encodeWithSelector(SyndicateAgentMandate__RangeWidthOutOfBounds.selector, int24(6_000), 600, 2_400)
        );
        mandate.rebalance(id, -3_000, 3_000, 1, "");
        vm.stopPrank();
    }

    function test_agentRebalance_needsSlippageLimit() public {
        uint256 id = _ownerOpen();
        vm.prank(agent);
        vm.expectRevert(SyndicateAgentMandate__ZeroSlippageLimit.selector);
        mandate.rebalance(id, -1_200, 1_200, 0, "");
    }

    function test_agentRebalance_ownCooldown() public {
        uint256 id = _ownerOpen();
        _agentRebalance(id, -1_200, 1_200);
        uint256 readyAt = vm.getBlockTimestamp() + AGENT_INTERVAL;

        vm.warp(vm.getBlockTimestamp() + 90 minutes); // past the hook's 1h, not the agent's 2h
        vm.roll(vm.getBlockNumber() + 1);
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(SyndicateAgentMandate__RebalanceTooSoon.selector, readyAt));
        mandate.rebalance(id, -600, 600, 1, "");
    }

    function test_agentRebalance_dailyCap() public {
        _startOfNextDay();
        uint256 id = _ownerOpen();
        _agentRebalance(id, -1_200, 1_200);
        vm.warp(vm.getBlockTimestamp() + AGENT_INTERVAL);
        _agentRebalance(id, -600, 600);
        vm.warp(vm.getBlockTimestamp() + AGENT_INTERVAL);

        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(SyndicateAgentMandate__DailyRebalanceCapReached.selector, DAILY_CAP));
        mandate.rebalance(id, -1_200, 1_200, 1, "");

        _startOfNextDay(); // the cap resets
        _agentRebalance(id, -1_200, 1_200);
    }

    function test_ownerRebalance_notBoundByAgentLimits() public {
        uint256 id = _ownerOpen();
        vm.prank(bob);
        mandate.rebalance(id, -3_000, 3_000, 0, "wide, by hand");
        assertEq(router.getSyndicate(id).tickUpper, 3_000);
    }

    // ---------------------------------------------------------------------------------------------
    // Fill limits (A4)
    // ---------------------------------------------------------------------------------------------

    function test_agentFill_opensSyndicateWithOrderOwnerAsFollower() public {
        uint256 orderId = _alexOrder(2_000, 2_000);
        uint256 id = _agentFill(orderId, 25e18, 25e18);

        SyndicateRouter.Syndicate memory s = router.getSyndicate(id);
        assertEq(s.leader, address(mandate));
        assertEq(s.minSkinBps, SKIN_BPS);
        assertGt(router.getFollower(id, alex).shares, 0, "Alex is the first follower");
        assertEq(router.getFollower(id, alex).cutBps, 2_000, "at his own fee");
        assertEq(mandate.getOpenSyndicateCount(), 1);
        assertEq(
            MockERC20(Currency.unwrap(currency0)).allowance(address(mandate), address(orderBook)), 0, "approval reset"
        );
    }

    function test_agentFill_poolNotAllowed() public {
        mandate = _createMandate(_limits(), new PoolKey[](0));
        uint256 orderId = _alexOrder(2_000, 2_000);
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(SyndicateAgentMandate__PoolNotAllowed.selector, poolId));
        mandate.fillOrder(orderId, 0, 25e18, 25e18, -600, 600, 1, "");
    }

    function test_agentFill_cutTooLow() public {
        uint256 orderId = _alexOrder(500, 2_000);
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(SyndicateAgentMandate__OrderCutTooLow.selector, uint16(500), MIN_ORDER_CUT_BPS)
        );
        mandate.fillOrder(orderId, 0, 25e18, 25e18, -600, 600, 1, "");
    }

    function test_agentFill_skinTooHigh() public {
        uint256 orderId = _alexOrder(2_000, 5_000);
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(SyndicateAgentMandate__OrderSkinTooHigh.selector, uint16(5_000), SKIN_BPS)
        );
        mandate.fillOrder(orderId, 0, 25e18, 25e18, -600, 600, 1, "");
    }

    function test_agentFill_capitalAboveLimit() public {
        uint256 orderId = _alexOrder(2_000, 2_000);
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(
                SyndicateAgentMandate__CapitalAboveLimit.selector, uint256(120e18), uint256(MAX_CAPITAL_PER_FILL)
            )
        );
        mandate.fillOrder(orderId, 0, 60e18, 60e18, -600, 600, 1, "");
    }

    function test_fill_tooManyOpenSyndicates() public {
        _ownerOpen();
        _ownerOpen();
        uint256 orderId = _alexOrder(2_000, 2_000);
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(SyndicateAgentMandate__TooManyOpenSyndicates.selector, uint8(2)));
        mandate.fillOrder(orderId, 0, 25e18, 25e18, -600, 600, 1, "");
    }

    function test_close_freesASlot() public {
        uint256 id = _ownerOpen();
        _ownerOpen();
        vm.prank(bob);
        mandate.leaderClose(id);
        assertEq(mandate.getOpenSyndicateCount(), 1);
        _agentFill(_alexOrder(2_000, 2_000), 25e18, 25e18);
        assertEq(mandate.getOpenSyndicateCount(), 2);
    }

    // ---------------------------------------------------------------------------------------------
    // Fees flow to the mandate, then only to the owner (A5)
    // ---------------------------------------------------------------------------------------------

    function test_feesReachOwnerOnlyThroughWithdraw() public {
        uint256 id = _agentFill(_alexOrder(2_000, 2_000), 25e18, 25e18);
        _generateFees();

        address[] memory followers = new address[](1);
        followers[0] = alex;
        Currency[] memory currencies = new Currency[](2);
        currencies[0] = currency0;
        currencies[1] = currency1;

        vm.startPrank(agent);
        mandate.collectFees(id, "fees worth collecting");
        mandate.settleMany(id, followers, "take my cut from Alex");
        uint256 before0 = currency0.balanceOf(address(mandate));
        uint256 before1 = currency1.balanceOf(address(mandate));
        mandate.claim(currencies, "into the mandate");
        vm.stopPrank();

        uint256 gained =
            currency0.balanceOf(address(mandate)) - before0 + currency1.balanceOf(address(mandate)) - before1;
        assertGt(gained, 0, "the mandate earned its fees and its cut");
        assertEq(currency0.balanceOf(agent) + currency1.balanceOf(agent), 0, "the agent never holds tokens");
        _assertSolvent(id);
    }
}
