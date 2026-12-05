// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {IV4Quoter} from "@uniswap/v4-periphery/src/interfaces/IV4Quoter.sol";
import {IStateView} from "@uniswap/v4-periphery/src/interfaces/IStateView.sol";

import {DeployAgents, DeployAgents__NotWired} from "../../script/DeployAgents.s.sol";
import {SyndicateOrderBook} from "../../src/core/SyndicateOrderBook.sol";
import {SyndicateRouter} from "../../src/core/SyndicateRouter.sol";
import {SyndicateAgentFactory} from "../../src/agent/SyndicateAgentFactory.sol";
import {SyndicateAgentMandate} from "../../src/agent/SyndicateAgentMandate.sol";
import {DealFlow} from "../utils/DealFlow.sol";

/// @notice DeployAgents adds the factory to an existing deployment, and Uniswap's V4Quoter prices swaps in the
/// hooked demo pool (what the agent relies on to cost a rebalance, AGENTS_DESIGN.md A8).
contract DeployAgentsTest is DealFlow {
    DeployAgents deployer;
    SyndicateAgentFactory factory;

    function setUp() public override {
        super.setUp();
        deployer = new DeployAgents();
        factory = deployer.deploy(router, orderBook);
    }

    function test_deploy_factoryPointsAtLiveContracts() public view {
        assertEq(address(factory.getRouter()), address(router));
        assertEq(address(factory.getOrderBook()), address(orderBook));
    }

    function test_deploy_refusesUnwiredPair() public {
        SyndicateOrderBook other = new SyndicateOrderBook(router, hook);
        vm.expectRevert(abi.encodeWithSelector(DeployAgents__NotWired.selector, address(router), address(other)));
        deployer.deploy(router, other);
    }

    function test_mandateRunsOnDemoPool() public {
        PoolKey[] memory pools = new PoolKey[](1);
        pools[0] = key;
        vm.prank(bob);
        SyndicateAgentMandate mandate = factory.createMandate(
            makeAddr("agent"),
            SyndicateAgentMandate.Limits({
                canRebalance: true,
                canFillOrders: true,
                minWidthTicks: 480,
                maxWidthTicks: 3_600,
                minRebalanceInterval: 2 minutes,
                maxRebalancesPerDay: 6,
                maxOpenSyndicates: 3,
                minOrderCutBps: 1_000,
                skinBps: 3_000,
                maxCapitalPerFill: type(uint128).max,
                publicTerms: SyndicateRouter.PublicTerms({cutBps: 1_500, minJoinValue: 0})
            }),
            pools
        );
        SyndicateRouter.OpenParams memory p = _openParams(200_000e6, 2_000, 3_000, 1_500);
        vm.startPrank(bob);
        weth.transfer(address(mandate), 1_000e18);
        usdc.transfer(address(mandate), 5_000_000e6);
        uint256 id = mandate.openSyndicate(key, p.amount0, p.amount1, p.tickLower, p.tickUpper, 0, p.publicTerms);
        vm.stopPrank();
        assertEq(router.getSyndicate(id).leader, address(mandate));
    }

    function test_lenses_readAndQuoteTheHookedPool() public {
        (address stateView, address quoter) = deployer.deployLenses(IPoolManager(address(manager)));
        (, int24 tick,,) = IStateView(stateView).getSlot0(poolId);
        assertEq(tick, hook.peekSnapshot(poolId).tick, "StateView reads the hooked pool");
        (uint256 amountOut,) = IV4Quoter(quoter)
            .quoteExactInputSingle(
                IV4Quoter.QuoteExactSingleParams({poolKey: key, zeroForOne: true, exactAmount: 1e6, hookData: ""})
            );
        assertGt(amountOut, 0, "the hook allows quoting");
    }
}
