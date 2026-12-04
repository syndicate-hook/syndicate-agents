// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {AgentBase} from "../utils/AgentBase.sol";
import "../../src/agent/SyndicateAgentMandate.sol";

/// @notice Stateless fuzzing of the agent's limits (AGENTS_DESIGN.md A3, A4): each passes exactly when it should.
contract SyndicateAgentMandateFuzzTest is AgentBase {
    function testFuzz_agentRebalance_widthAllowedIffWithinBounds(int24 halfWidth) public {
        halfWidth = int24(bound(int256(halfWidth), 1, 100)) * 60;
        uint256 id = _ownerOpen();
        int24 width = 2 * halfWidth;
        bool allowed = width >= 600 && width <= 2_400;
        if (!allowed) {
            vm.expectRevert(
                abi.encodeWithSelector(SyndicateAgentMandate__RangeWidthOutOfBounds.selector, width, 600, 2_400)
            );
        }
        _agentRebalance(id, -halfWidth, halfWidth);
        if (allowed) assertEq(router.getSyndicate(id).tickUpper, halfWidth);
    }

    function testFuzz_agentFill_capitalAllowedIffWithinLimit(uint128 amount) public {
        amount = uint128(bound(amount, 6e18, 200e18)); // above the order's 10-of-value manager minimum
        uint256 orderId = _alexOrder(2_000, 2_000);
        // 1:1 pool, so the value in token1 is twice the amount (up to rounding at the snapshot price).
        if (2 * uint256(amount) > MAX_CAPITAL_PER_FILL + 1) {
            vm.prank(agent);
            vm.expectPartialRevert(SyndicateAgentMandate__CapitalAboveLimit.selector);
            mandate.fillOrder(orderId, 0, amount, amount, -600, 600, 1, "");
        } else if (2 * uint256(amount) < MAX_CAPITAL_PER_FILL - 1) {
            uint256 id = _agentFill(orderId, amount, amount);
            assertEq(router.getSyndicate(id).leader, address(mandate));
        }
    }
}
