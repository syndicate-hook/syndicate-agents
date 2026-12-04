// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/console2.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";

import {SyndicateHook} from "../../src/core/SyndicateHook.sol";
import {SyndicateRouter} from "../../src/core/SyndicateRouter.sol";
import {SyndicateOrderBook} from "../../src/core/SyndicateOrderBook.sol";
import {ExitReason} from "../../src/libraries/SyndicateTypes.sol";
import {ScriptDeployedBase} from "../utils/ScriptDeployedBase.sol";
import {SyndicateHandler} from "./handlers/SyndicateHandler.sol";

/**
 * @notice Properties that must hold after any sequence of market actions on the script-deployed system.
 *  1. Router solvency: it always holds enough for every idle balance, claimable balance, follower's unsettled gross
 *     fees (their net + the manager's pending cut) and close payout.
 *  2. Order book solvency: it always holds every open order's escrow.
 *  3. Books match the PoolManager: each Syndicate's recorded liquidity is exactly its v4 position's liquidity.
 *  4. Followers' protection: every open Syndicate's manager still holds at least his minimum skin.
 *  5. Shares add up: in every open Syndicate, the followers' shares sum to total − manager.
 *  6. Router and hook agree on which Syndicates are open; closed ones hold no liquidity or dust.
 *  7. Filled orders: as long as the order's owner keeps their original stake, they pay the order's fee, and the
 *     Syndicate keeps at least the order's skin. (A full exit followed by a new join is a new stake at the then
 *     public fee: P25 locks the fee per join.)
 */
contract SyndicateInvariantTest is ScriptDeployedBase {
    using StateLibrary for IPoolManager;

    uint256 constant BPS = 10_000;
    SyndicateHandler handler;

    function setUp() public override {
        super.setUp();
        handler = new SyndicateHandler(router, orderBook, hook, manager, swapRouter, key, weth, usdc, usdcIs0);
        targetContract(address(handler));
    }

    function invariant_routerIsSolvent() public view {
        uint256 owed0;
        uint256 owed1;
        for (uint256 i; i < handler.syndicateCount(); i++) {
            uint256 id = handler.syndicateIdAt(i);
            SyndicateRouter.Syndicate memory s = router.getSyndicate(id);
            owed0 += s.idle0;
            owed1 += s.idle1;
            for (uint256 j; j < handler.followerCount(); j++) {
                address f = handler.followers(j);
                (uint256 f0, uint256 f1) = router.getFollowerOwed(id, f);
                (uint256 c0, uint256 c1) = router.getPendingLeaderCut(id, f);
                owed0 += f0 + c0;
                owed1 += f1 + c1;
            }
        }
        for (uint256 i; i < handler.userCount(); i++) {
            address user = handler.userAt(i);
            owed0 += router.getClaimable(user, key.currency0);
            owed1 += router.getClaimable(user, key.currency1);
        }
        assertGe(key.currency0.balanceOf(address(router)), owed0, "router insolvent in currency0");
        assertGe(key.currency1.balanceOf(address(router)), owed1, "router insolvent in currency1");
    }

    function invariant_orderBookHoldsOpenEscrow() public view {
        uint256 owed0;
        uint256 owed1;
        for (uint256 i; i < handler.orderCount(); i++) {
            SyndicateOrderBook.Order memory o = orderBook.getOrder(handler.orderIdAt(i));
            if (o.status != SyndicateOrderBook.OrderStatus.OPEN) continue;
            if (o.deposit0) owed0 += o.amount;
            else owed1 += o.amount;
        }
        assertGe(key.currency0.balanceOf(address(orderBook)), owed0, "order book short in currency0");
        assertGe(key.currency1.balanceOf(address(orderBook)), owed1, "order book short in currency1");
    }

    function invariant_booksMatchPoolManager() public view {
        for (uint256 i; i < handler.syndicateCount(); i++) {
            uint256 id = handler.syndicateIdAt(i);
            SyndicateRouter.Syndicate memory s = router.getSyndicate(id);
            bytes32 positionId = keccak256(abi.encodePacked(address(router), s.tickLower, s.tickUpper, bytes32(id)));
            assertEq(manager.getPositionLiquidity(poolId, positionId), s.liquidity, "position != books");
        }
    }

    function invariant_openSyndicatesRespectManagerSkin() public view {
        for (uint256 i; i < handler.syndicateCount(); i++) {
            SyndicateRouter.Syndicate memory s = router.getSyndicate(handler.syndicateIdAt(i));
            if (!s.open) continue;
            assertGe(uint256(s.leaderShares) * BPS, uint256(s.totalShares) * s.minSkinBps, "manager below his skin");
        }
    }

    function invariant_followerSharesAddUp() public view {
        for (uint256 i; i < handler.syndicateCount(); i++) {
            uint256 id = handler.syndicateIdAt(i);
            SyndicateRouter.Syndicate memory s = router.getSyndicate(id);
            if (!s.open) continue;
            uint256 sum;
            for (uint256 j; j < handler.followerCount(); j++) {
                sum += router.getFollower(id, handler.followers(j)).shares;
            }
            assertEq(sum, s.totalShares - s.leaderShares, "follower shares don't add up");
        }
    }

    function invariant_routerAndHookAgree() public view {
        for (uint256 i; i < handler.syndicateCount(); i++) {
            uint256 id = handler.syndicateIdAt(i);
            SyndicateRouter.Syndicate memory s = router.getSyndicate(id);
            SyndicateHook.SyndicateRecord memory rec = hook.getSyndicateRecord(id);
            assertEq(s.open, rec.exitReason == ExitReason.OPEN, "open status differs");
            assertEq(rec.leader, s.leader, "manager differs");
            if (!s.open) {
                assertGt(rec.closedAt, 0, "closed without a close time");
                assertEq(s.liquidity, 0, "closed Syndicate holds liquidity");
                assertEq(uint256(s.idle0) + s.idle1, 0, "closed Syndicate holds dust");
            }
        }
    }

    function invariant_filledOrdersBecameFollowersAtTheirFee() public view {
        for (uint256 i; i < handler.orderCount(); i++) {
            SyndicateOrderBook.Order memory o = orderBook.getOrder(handler.orderIdAt(i));
            if (o.status != SyndicateOrderBook.OrderStatus.FILLED) continue;
            assertGe(router.getSyndicate(o.syndicateId).minSkinBps, o.terms.minSkinBps, "order's skin not honoured");
            if (handler.fullyExited(o.syndicateId, o.owner)) continue;
            SyndicateRouter.Follower memory f = router.getFollower(o.syndicateId, o.owner);
            assertEq(f.cutBps, o.terms.cutBps, "order owner's fee not honoured");
        }
    }

    /// @dev Prints how often each action ran (successes, caught reverts) to confirm the campaign's coverage.
    function afterInvariant() public view {
        string[18] memory names = [
            "openSyndicate",
            "setPublicTerms",
            "fillOrder",
            "join",
            "leave",
            "createOrder",
            "editOrder",
            "cancelOrder",
            "rebalance",
            "leaderWithdraw",
            "leaderClose",
            "collectFees",
            "settleFor",
            "settleMany",
            "claim",
            "swap",
            "nextBlock",
            ""
        ];
        for (uint256 i; i < 17; i++) {
            bytes32 k = bytes32(bytes(names[i]));
            console2.log(names[i], handler.calls(k), handler.reverts(k));
        }
    }
}
