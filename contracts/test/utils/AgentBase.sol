// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {MockERC20} from "solmate/src/test/utils/mocks/MockERC20.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";

import {UnitBase} from "./UnitBase.sol";
import {SyndicateRouter} from "../../src/core/SyndicateRouter.sol";
import {SyndicateOrderBook} from "../../src/core/SyndicateOrderBook.sol";
import {SyndicateAgentFactory} from "../../src/agent/SyndicateAgentFactory.sol";
import "../../src/agent/SyndicateAgentMandate.sol";

/**
 * @notice Fixture for agent-mandate tests (AGENTS_DESIGN.md A1–A9), on top of UnitBase: a factory and one mandate
 * owned by Bob, funded with 500 of each token, allowed to fill orders in the unit pool.
 * @dev Cast: Bob owns the mandate; `agent` is the AI's key; Alex posts orders.
 */
abstract contract AgentBase is UnitBase {
    SyndicateAgentFactory factory;
    SyndicateAgentMandate mandate;

    address agent = makeAddr("agent");
    address stranger = makeAddr("stranger");

    uint32 constant AGENT_INTERVAL = 2 hours; // stricter than the hook's 1h cooldown
    uint8 constant DAILY_CAP = 2;
    uint16 constant SKIN_BPS = 3_000;
    uint16 constant MIN_ORDER_CUT_BPS = 1_000;
    uint128 constant MAX_CAPITAL_PER_FILL = 100e18;

    function setUp() public virtual override {
        super.setUp();
        factory = new SyndicateAgentFactory(router, orderBook);
        mandate = _createMandate(_limits(), _allowed(poolKey));
        _fundMandate();
    }

    /// @dev Bob funds his mandate with plain transfers.
    function _fundMandate() internal {
        vm.startPrank(bob);
        MockERC20(Currency.unwrap(currency0)).transfer(address(mandate), 500e18);
        MockERC20(Currency.unwrap(currency1)).transfer(address(mandate), 500e18);
        vm.stopPrank();
    }

    // ---------------------------------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------------------------------

    function _limits() internal pure returns (SyndicateAgentMandate.Limits memory) {
        return SyndicateAgentMandate.Limits({
            canRebalance: true,
            canFillOrders: true,
            minWidthTicks: 600,
            maxWidthTicks: 2_400,
            minRebalanceInterval: AGENT_INTERVAL,
            maxRebalancesPerDay: DAILY_CAP,
            maxOpenSyndicates: 2,
            minOrderCutBps: MIN_ORDER_CUT_BPS,
            skinBps: SKIN_BPS,
            maxCapitalPerFill: MAX_CAPITAL_PER_FILL,
            publicTerms: SyndicateRouter.PublicTerms({cutBps: PUBLIC_CUT_BPS, minJoinValue: 0})
        });
    }

    function _allowed(PoolKey memory key) internal pure returns (PoolKey[] memory pools) {
        pools = new PoolKey[](1);
        pools[0] = key;
    }

    function _createMandate(SyndicateAgentMandate.Limits memory limits, PoolKey[] memory pools)
        internal
        returns (SyndicateAgentMandate m)
    {
        vm.prank(bob);
        m = factory.createMandate(agent, limits, pools);
    }

    function _ownerOpen() internal returns (uint256 id) {
        vm.prank(bob);
        id = mandate.openSyndicate(
            poolKey, 25e18, 25e18, -600, 600, 1, SyndicateRouter.PublicTerms({cutBps: PUBLIC_CUT_BPS, minJoinValue: 0})
        );
    }

    function _agentRebalance(uint256 id, int24 lower, int24 upper) internal {
        vm.prank(agent);
        mandate.rebalance(id, lower, upper, 1, "recentre");
    }

    function _alexOrder(uint16 cut, uint16 minSkin) internal returns (uint256 orderId) {
        vm.prank(alex);
        orderId = orderBook.createOrder(poolKey, true, 10e18, _orderTerms(cut, minSkin, 10e18, 0));
        _nextBlock();
    }

    function _agentFill(uint256 orderId, uint128 amount0, uint128 amount1) internal returns (uint256 id) {
        vm.prank(agent);
        id = mandate.fillOrder(orderId, 0, amount0, amount1, -600, 600, 1, "fee 20%, skin fits");
    }

    function _startOfNextDay() internal {
        vm.warp((vm.getBlockTimestamp() / 1 days + 1) * 1 days);
        vm.roll(vm.getBlockNumber() + 1);
    }
}
