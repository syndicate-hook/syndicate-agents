// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";

import {DeploySyndicate} from "../../script/DeploySyndicate.s.sol";
import {MockERC20} from "../../script/mocks/MockERC20.sol";
import {SyndicateHook} from "../../src/core/SyndicateHook.sol";
import {SyndicateRouter} from "../../src/core/SyndicateRouter.sol";
import {SyndicateOrderBook} from "../../src/core/SyndicateOrderBook.sol";
import {PriceMath} from "../../src/libraries/PriceMath.sol";

/**
 * @notice Fixture that deploys Syndicate exactly as production does, through `DeploySyndicate.run()` (mined hook
 * address, router and order book wiring, mWETH/mUSDC demo pool at $2,500 with 18/6 decimals, seeded). Used by the integration,
 * fuzz and invariant suites, and by the fork suite on a live network.
 */
abstract contract ScriptDeployedBase is Test {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    DeploySyndicate.Deployment d;
    SyndicateHook hook;
    SyndicateRouter router;
    SyndicateOrderBook orderBook;
    IPoolManager manager;
    PoolSwapTest swapRouter;
    PoolKey key;
    PoolId poolId;
    MockERC20 weth;
    MockERC20 usdc;
    bool usdcIs0;

    address bob = makeAddr("bob"); // leader
    address alex = makeAddr("alex"); // follower
    address carol = makeAddr("carol"); // follower
    address trader = makeAddr("trader");

    function setUp() public virtual {
        _deploy();
        _fund(alex);
        _fund(bob);
        _fund(carol);
        _fund(trader);
        _nextBlock();
    }

    // ---------------------------------------------------------------------------------------------
    // Fixture
    // ---------------------------------------------------------------------------------------------

    function _deploy() internal {
        d = new DeploySyndicate().run();
        hook = d.hook;
        router = d.router;
        orderBook = d.orderBook;
        manager = IPoolManager(d.config.poolManager);
        swapRouter = PoolSwapTest(d.config.swapRouter);
        key = d.poolKey;
        poolId = key.toId();
        weth = d.weth;
        usdc = d.usdc;
        usdcIs0 = Currency.unwrap(key.currency0) == address(usdc);
    }

    /// @dev Mints a large balance and approves both the Syndicate router and Uniswap's swap router.
    function _fund(address user) internal {
        weth.mint(user, 100_000e18);
        usdc.mint(user, 250_000_000e6);
        vm.startPrank(user);
        weth.approve(address(router), type(uint256).max);
        usdc.approve(address(router), type(uint256).max);
        weth.approve(address(orderBook), type(uint256).max);
        usdc.approve(address(orderBook), type(uint256).max);
        weth.approve(address(swapRouter), type(uint256).max);
        usdc.approve(address(swapRouter), type(uint256).max);
        vm.stopPrank();
    }

    // ---------------------------------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------------------------------

    /// @dev Next block, 12s later. Uses cheatcode getters: via-IR may cache `block.number` within a function.
    function _nextBlock() internal {
        vm.roll(vm.getBlockNumber() + 1);
        vm.warp(vm.getBlockTimestamp() + 12);
    }

    function _tick() internal view returns (int24 tick) {
        (, tick,,) = manager.getSlot0(poolId);
    }

    /// @dev A range of roughly ±halfWidth ticks around the current price, aligned to the tick spacing.
    function _rangeAround(int24 halfWidth) internal view returns (int24 lower, int24 upper) {
        int24 spacing = key.tickSpacing;
        int24 t = _tick();
        int24 base = t / spacing * spacing;
        if (t < 0 && t % spacing != 0) base -= spacing;
        lower = base - halfWidth / spacing * spacing;
        upper = base + spacing + halfWidth / spacing * spacing;
    }

    /// @dev Value of (amount0, amount1) in token1 units at the block-start price, as the router computes it.
    function _value(uint256 amount0, uint256 amount1) internal view returns (uint256) {
        return PriceMath.valueInToken1(amount0, amount1, hook.peekSnapshot(poolId).sqrtPriceX96);
    }

    /// @dev Token amounts worth `value` (token1 units) at the block-start price, split half/half.
    function _amountsForValue(uint256 value) internal view returns (uint128 amount0, uint128 amount1) {
        uint160 sqrtP = hook.peekSnapshot(poolId).sqrtPriceX96;
        amount1 = uint128(value / 2);
        amount0 = uint128(PriceMath.token1InToken0(value - value / 2, sqrtP));
    }

    /// @dev An amount of mUSDC as (amount0, amount1).
    function _usdcAmounts(uint128 amount) internal view returns (uint128, uint128) {
        return usdcIs0 ? (amount, uint128(0)) : (uint128(0), amount);
    }

    /// @dev Exact-input swap by `trader` through Uniswap's PoolSwapTest.
    function _swap(bool zeroForOne, uint256 amountIn) internal {
        vm.prank(trader);
        swapRouter.swap(
            key,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: -int256(amountIn),
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
    }

    /// @dev Round-trip swaps that generate fees without moving the price much. Sizes are in mUSDC terms.
    function _generateFees(uint256 rounds, uint256 usdcSize) internal {
        uint256 wethSize = usdcSize * 1e12 / 2_500;
        for (uint256 i; i < rounds; i++) {
            _swap(usdcIs0, usdcSize); // sell mUSDC
            _swap(!usdcIs0, wethSize); // sell mWETH
        }
    }

    function _claimable(address user) internal view returns (uint256 c0, uint256 c1) {
        c0 = router.getClaimable(user, key.currency0);
        c1 = router.getClaimable(user, key.currency1);
    }

    function _mulDiv(uint256 a, uint256 b, uint256 c) internal pure returns (uint256) {
        return FullMath.mulDiv(a, b, c);
    }
}
