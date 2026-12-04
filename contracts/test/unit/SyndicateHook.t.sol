// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";

import {SyndicateHook, SyndicateHook__RouterAlreadySet, SyndicateHook__ZeroAddress} from "../../src/core/SyndicateHook.sol";
import {ExitReason} from "../../src/libraries/SyndicateTypes.sol";
import {UnitBase} from "../utils/UnitBase.sol";

/// @notice Hook unit tests: block-start snapshot (P10, P11), rebalance caps (P13), rules for everyone else, access control.
contract SyndicateHookTest is UnitBase {
    using StateLibrary for *;

    function test_rebalance_revertsWhenRangeExcludesPrice() public {
        uint256 id = _openWithFollower();
        _nextBlock();
        vm.prank(bob);
        vm.expectRevert(); // hook: RangeExcludesPrice (wrapped by the PoolManager)
        router.rebalance(id, 1200, 2400, 0);
    }

    function test_rebalance_enforcesCooldown() public {
        uint256 id = _openWithFollower();
        _pushPriceOutOfRange();
        (int24 lower, int24 upper) = _alignedRangeAroundPrice();
        vm.prank(bob);
        router.rebalance(id, lower, upper, 0);

        _nextBlock();
        vm.prank(bob);
        vm.expectRevert(); // hook: RebalanceCooldown
        router.rebalance(id, lower - 60, upper - 60, 0);

        vm.warp(vm.getBlockTimestamp() + COOLDOWN);
        _nextBlock();
        vm.prank(bob);
        router.rebalance(id, lower - 60, upper - 60, 0);
        assertEq(hook.getSyndicateRecord(id).rebalanceCount, 2);
    }

    /// @dev P13: Bob (or anyone) moves the price, then Bob rebalances in the same block → rejected.
    function test_rebalance_revertsAfterSameBlockManipulation() public {
        uint256 id = _openWithFollower();
        _nextBlock();

        swap(poolKey, false, -400e18, ""); // same block: the hook snapshotted *before* this swap
        (int24 lower, int24 upper) = _alignedRangeAroundPrice();
        vm.prank(bob);
        vm.expectRevert(); // hook: PriceDeviation
        router.rebalance(id, lower, upper, 0);
    }

    function test_snapshot_isFirstTouchOfBlock() public {
        _nextBlock();
        uint160 startPrice = hook.peekSnapshot(poolId).sqrtPriceX96;
        swap(poolKey, true, -100e18, ""); // moves price within the block
        (uint160 livePrice,,,) = manager.getSlot0(poolId);
        assertTrue(livePrice != startPrice);
        assertEq(hook.peekSnapshot(poolId).sqrtPriceX96, startPrice, "snapshot keeps the block-start price");

        _nextBlock();
        assertEq(hook.peekSnapshot(poolId).sqrtPriceX96, livePrice, "next block starts from the new price");
    }

    function test_snapshot_ignoresJitLiquidityForFloor() public {
        _nextBlock();
        uint128 startLiquidity = hook.peekSnapshot(poolId).liquidity;
        // JIT: add a huge amount of liquidity in the same block...
        modifyLiquidityRouter.modifyLiquidity(
            poolKey, ModifyLiquidityParams({tickLower: -60, tickUpper: 60, liquidityDelta: 1_000_000e18, salt: 0}), ""
        );
        // ...the floor still sees only the block-start liquidity.
        assertEq(hook.peekSnapshot(poolId).liquidity, startLiquidity);
    }

    function test_otherLPs_andSwappersUnaffected() public {
        _openWithFollower();
        modifyLiquidityRouter.modifyLiquidity(
            poolKey,
            ModifyLiquidityParams({tickLower: -120, tickUpper: 120, liquidityDelta: 1e18, salt: bytes32(uint256(7))}),
            ""
        );
        swap(poolKey, true, -1e18, "");
        modifyLiquidityRouter.modifyLiquidity(
            poolKey,
            ModifyLiquidityParams({tickLower: -120, tickUpper: 120, liquidityDelta: -1e18, salt: bytes32(uint256(7))}),
            ""
        );
    }

    function test_hook_rejectsDirectCalls() public {
        vm.expectRevert();
        hook.beforeSwap(address(this), poolKey, SWAP_PARAMS, "");
    }

    function test_setRouter_onlyOnce() public {
        vm.expectRevert(SyndicateHook__RouterAlreadySet.selector);
        hook.setRouter(address(1));
    }

    function test_constructor_rejectsZeroDeployer() public {
        vm.expectRevert(); // deployCodeTo wraps the constructor revert (SyndicateHook__ZeroAddress)
        deployCodeTo(
            "SyndicateHook.sol:SyndicateHook",
            abi.encode(manager, address(0), MAX_DEVIATION_BPS, COOLDOWN),
            address(uint160(address(hook)) ^ (uint160(1) << 150))
        );
    }

    function test_setRouter_rejectsZeroAddress() public {
        SyndicateHook fresh = SyndicateHook(address(uint160(address(hook)) ^ (uint160(1) << 151)));
        deployCodeTo(
            "SyndicateHook.sol:SyndicateHook", abi.encode(manager, address(this), MAX_DEVIATION_BPS, COOLDOWN), address(fresh)
        );
        vm.expectRevert(SyndicateHook__ZeroAddress.selector);
        fresh.setRouter(address(0));
    }
}
