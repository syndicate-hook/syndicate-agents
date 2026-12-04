// Layout of Contract:
// version
// imports
// errors
// interfaces, libraries, contracts
// Type declarations
// State variables
// Events
// Modifiers
// Functions

// Layout of Functions:
// constructor
// receive function (if exists)
// fallback function (if exists)
// external
// public
// internal
// private
// internal & private view & pure functions
// external & public view & pure functions

// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolModifyLiquidityTest} from "@uniswap/v4-core/src/test/PoolModifyLiquidityTest.sol";
import {LiquidityAmounts} from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

import {MockERC20} from "./mocks/MockERC20.sol";
import {SyndicateHook} from "../src/core/SyndicateHook.sol";

/**
 * @title DemoPools
 * @notice Adds more demo pools that use the Syndicate hook, and gives every demo pool realistic liquidity, so the
 * frontend has several pools to choose from and real-looking depth charts.
 * @dev Run once after `DeploySyndicate`, with the deployer account:
 *   forge script script/DemoPools.s.sol --rpc-url http://127.0.0.1:8545 --private-key <deployer> --broadcast
 * Pools added (all with the Syndicate hook): mWETH/mUSDC 0.05%, mWBTC/mUSDC 0.3%, mUNI/mWETH 0.3%,
 * mLINK/mUSDC 0.3%, mARB/mUSDC 1%. Each pool, including the original mWETH/mUSDC 0.3%, gets six positions from
 * ±1% to ±40% around its price with the same dollar budget each, the way real LPs stack: the narrow ones are
 * deepest, so depth peaks at the price and tapers outwards.
 * Addresses default to the deterministic fresh-Anvil deployment; override with env vars (POOL_MANAGER,
 * MODIFY_LIQUIDITY_ROUTER, HOOK, WETH, USDC).
 */
contract DemoPools is Script {
    using PoolIdLibrary for PoolKey;

    /*//////////////////////////////////////////////////////////////
                            TYPE DECLARATIONS
    //////////////////////////////////////////////////////////////*/

    /// @dev A token and its demo price in micro-dollars (1e6 = $1).
    struct Asset {
        MockERC20 token;
        uint256 priceMicroUsd;
    }

    /*//////////////////////////////////////////////////////////////
                            STATE VARIABLES
    //////////////////////////////////////////////////////////////*/

    uint256 private constant MICRO = 1e6;
    /// @dev Layer half-widths: about ±1%, ±2.5%, ±5%, ±10%, ±20% and ±40% of the price, in ticks.
    int24[6] private LAYERS = [int24(100), 250, 490, 950, 1_820, 3_360];

    IPoolManager private s_poolManager;
    PoolModifyLiquidityTest private s_lpRouter;
    SyndicateHook private s_hook;
    address private s_deployer;

    /*//////////////////////////////////////////////////////////////
                                FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    function run() external {
        s_poolManager = IPoolManager(vm.envOr("POOL_MANAGER", 0x5FbDB2315678afecb367f032d93F642f64180aa3));
        s_lpRouter = PoolModifyLiquidityTest(vm.envOr("MODIFY_LIQUIDITY_ROUTER", 0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512));
        s_hook = SyndicateHook(vm.envOr("HOOK", 0x39Ee1EeaA3Bb4B25A4251929EACb2382298f4f80));
        vm.startBroadcast();
        // The account actually signing (from --private-key / --account). `msg.sender` before broadcasting is
        // Foundry's default sender, not this account, so tokens must be minted to the broadcaster.
        (, s_deployer,) = vm.readCallers();
        Asset memory usdc = Asset(MockERC20(vm.envOr("USDC", 0x8A791620dd6260079BF849Dc5567aDC3F2FdC318)), MICRO);
        MockERC20 wethToken = MockERC20(vm.envOr("WETH", 0x2279B7A0a67DB372996a5FaB50D91eAA73d2eBe6));
        // mWETH's price comes from the live mWETH/mUSDC 0.3% pool, so new pools agree with it.
        PoolKey memory original = _key(wethToken, usdc.token, 3000, 60);
        Asset memory weth = Asset(wethToken, _livePriceMicroUsd(original, wethToken, usdc));

        Asset memory wbtc = Asset(new MockERC20("Syndicate Mock WBTC", "mWBTC", 8), 60_000 * MICRO);
        Asset memory uni = Asset(new MockERC20("Syndicate Mock UNI", "mUNI", 18), 10 * MICRO);
        Asset memory link = Asset(new MockERC20("Syndicate Mock LINK", "mLINK", 18), 15 * MICRO);
        Asset memory arb = Asset(new MockERC20("Syndicate Mock ARB", "mARB", 18), 800_000); // $0.80

        // The original pool: add layered depth around its current price.
        _seedLayers(original, weth, usdc, 1_000_000);
        // New pools.
        _createAndSeed(weth, usdc, 500, 10, 1_000_000);
        _createAndSeed(wbtc, usdc, 3000, 60, 1_000_000);
        _createAndSeed(uni, weth, 3000, 60, 400_000);
        _createAndSeed(link, usdc, 3000, 60, 400_000);
        _createAndSeed(arb, usdc, 10_000, 200, 250_000);
        vm.stopBroadcast();

        console2.log("mWBTC:", address(wbtc.token));
        console2.log("mUNI: ", address(uni.token));
        console2.log("mLINK:", address(link.token));
        console2.log("mARB: ", address(arb.token));
        console2.log("6 Syndicate pools with layered liquidity");
    }

    /*//////////////////////////////////////////////////////////////
                            INTERNAL FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    function _createAndSeed(Asset memory a, Asset memory b, uint24 fee, int24 spacing, uint256 usdPerLayer) internal {
        PoolKey memory key = _key(a.token, b.token, fee, spacing);
        bool aIs0 = Currency.unwrap(key.currency0) == address(a.token);
        (Asset memory t0, Asset memory t1) = aIs0 ? (a, b) : (b, a);
        s_poolManager.initialize(key, _sqrtPriceX96(t0, t1));
        _seedLayers(key, a, b, usdPerLayer);
    }

    /// @dev Six positions centred on the pool's current tick, each worth about `usdPerLayer`.
    function _seedLayers(PoolKey memory key, Asset memory a, Asset memory b, uint256 usdPerLayer) internal {
        bool aIs0 = Currency.unwrap(key.currency0) == address(a.token);
        (Asset memory t0, Asset memory t1) = aIs0 ? (a, b) : (b, a);
        (uint160 sqrtP,, int24 tick,) = _slot0(key);
        int24 center = _align(tick, key.tickSpacing);

        uint256 amount0 = _amount(t0, usdPerLayer / 2);
        uint256 amount1 = _amount(t1, usdPerLayer / 2);
        // Mint enough for every layer, and let the router pull it.
        t0.token.mint(s_deployer, amount0 * LAYERS.length * 2);
        t1.token.mint(s_deployer, amount1 * LAYERS.length * 2);
        t0.token.approve(address(s_lpRouter), type(uint256).max);
        t1.token.approve(address(s_lpRouter), type(uint256).max);

        for (uint256 i; i < LAYERS.length; ++i) {
            int24 half = LAYERS[i] < key.tickSpacing ? key.tickSpacing : _align(LAYERS[i], key.tickSpacing);
            int24 lower = center - half;
            int24 upper = center + half;
            uint128 liquidity = LiquidityAmounts.getLiquidityForAmounts(
                sqrtP, TickMath.getSqrtPriceAtTick(lower), TickMath.getSqrtPriceAtTick(upper), amount0, amount1
            );
            s_lpRouter.modifyLiquidity(
                key,
                ModifyLiquidityParams({
                    tickLower: lower, tickUpper: upper, liquidityDelta: int256(uint256(liquidity)), salt: bytes32(i)
                }),
                ""
            );
        }
    }

    /*//////////////////////////////////////////////////////////////
                    INTERNAL & PRIVATE VIEW & PURE FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    function _key(MockERC20 a, MockERC20 b, uint24 fee, int24 spacing) internal view returns (PoolKey memory) {
        (address c0, address c1) = address(a) < address(b) ? (address(a), address(b)) : (address(b), address(a));
        return PoolKey({
            currency0: Currency.wrap(c0), currency1: Currency.wrap(c1), fee: fee, tickSpacing: spacing, hooks: IHooks(address(s_hook))
        });
    }

    function _slot0(PoolKey memory key) internal view returns (uint160 sqrtP, uint128 liquidity, int24 tick, uint64 blockNumber) {
        SyndicateHook.Snapshot memory snap = s_hook.peekSnapshot(key.toId());
        return (snap.sqrtPriceX96, snap.liquidity, snap.tick, snap.blockNumber);
    }

    /// @dev mWETH's live USD price from the mWETH/mUSDC pool's current price.
    function _livePriceMicroUsd(PoolKey memory key, MockERC20 weth, Asset memory usdc) internal view returns (uint256) {
        (uint160 sqrtP,,,) = _slot0(key);
        uint256 ratioX128 = FullMath.mulDiv(sqrtP, sqrtP, 1 << 64); // token1 per token0, raw, X128
        bool wethIs0 = Currency.unwrap(key.currency0) == address(weth);
        // raw mUSDC per raw mWETH, scaled to micro-dollars per whole mWETH.
        uint256 usdcPerWethRaw1e18 = wethIs0
            ? FullMath.mulDiv(ratioX128, 1e18, 1 << 128)
            : FullMath.mulDiv(1 << 128, 1e18, ratioX128);
        return usdcPerWethRaw1e18 * usdc.priceMicroUsd / MICRO; // mUSDC has 6 decimals: raw mUSDC = micro-dollars
    }

    /// @dev Token amount worth `usd` dollars.
    function _amount(Asset memory asset, uint256 usd) internal view returns (uint256) {
        return FullMath.mulDiv(usd * MICRO, 10 ** asset.token.decimals(), asset.priceMicroUsd);
    }

    /// @dev sqrt(raw token1 per raw token0) × 2^96 from the two USD prices and decimals.
    function _sqrtPriceX96(Asset memory t0, Asset memory t1) internal view returns (uint160) {
        uint256 num = t0.priceMicroUsd * 10 ** t1.token.decimals();
        uint256 den = t1.priceMicroUsd * 10 ** t0.token.decimals();
        return uint160(Math.sqrt(FullMath.mulDiv(num, 1 << 192, den)));
    }

    function _align(int24 tick, int24 spacing) internal pure returns (int24) {
        int24 compressed = tick / spacing;
        if (tick < 0 && tick % spacing != 0) compressed--;
        return compressed * spacing;
    }
}
