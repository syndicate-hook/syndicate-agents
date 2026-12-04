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
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";

import {MockERC20} from "./mocks/MockERC20.sol";
import {SyndicateHook} from "../src/core/SyndicateHook.sol";
import {SyndicateRouter} from "../src/core/SyndicateRouter.sol";
import {SyndicateOrderBook} from "../src/core/SyndicateOrderBook.sol";

error SeedDemo__AnvilOnly(uint256 chainId);

/**
 * @title SeedDemo
 * @notice Fills a fresh local deployment with a believable market so every frontend screen has real on-chain data:
 * managers with open Syndicates, followers, a closed Syndicate (track record), passive LP orders (one filled, one
 * open) and trading volume (fees).
 * @dev Anvil only. Run once, right after `DeploySyndicate`, against the same Anvil:
 *   forge script script/SeedDemo.s.sol --rpc-url anvil --broadcast
 * Actors are Anvil's default accounts, derived from its public test mnemonic. Addresses default to the
 * deterministic fresh-Anvil deployment; override with env vars (HOOK, ROUTER, ORDER_BOOK, SWAP_ROUTER, WETH, USDC).
 */
contract SeedDemo is Script {
    using PoolIdLibrary for PoolKey;

    /*//////////////////////////////////////////////////////////////
                            TYPE DECLARATIONS
    //////////////////////////////////////////////////////////////*/

    /// @dev A Syndicate to open: capital in dollars (split half mWETH, half mUSDC), half-width in ticks, terms.
    struct Plan {
        uint256 capitalUsd;
        int24 halfWidthTicks;
        uint16 minSkinBps;
        uint16 cutBps;
        uint256 minJoinUsd;
    }

    /*//////////////////////////////////////////////////////////////
                            STATE VARIABLES
    //////////////////////////////////////////////////////////////*/

    uint256 private constant ANVIL_CHAIN_ID = 31337;
    string private constant ANVIL_MNEMONIC = "test test test test test test test test test test test junk";
    /// @dev The demo pool's starting price; used only to split dollar amounts into tokens.
    uint256 private constant ETH_PRICE_USDC = 2_500;
    uint24 private constant POOL_FEE = 3000;
    int24 private constant TICK_SPACING = 60;

    // Ranges: ±5%, ±10% and ±20% of the price are about 480, 960 and 1,800 ticks.
    int24 private constant NARROW = 480;
    int24 private constant MEDIUM = 960;
    int24 private constant WIDE = 1_800;

    SyndicateHook private s_hook;
    SyndicateRouter private s_router;
    SyndicateOrderBook private s_orderBook;
    PoolSwapTest private s_swapRouter;
    MockERC20 private s_weth;
    MockERC20 private s_usdc;
    PoolKey private s_key;
    bool private s_wethIs0;

    /*//////////////////////////////////////////////////////////////
                                FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    function run() external {
        if (block.chainid != ANVIL_CHAIN_ID) revert SeedDemo__AnvilOnly(block.chainid);
        _loadDeployment();

        uint256 ada = _actor(1); // careful manager, mid range
        uint256 ben = _actor(2); // high-conviction manager, narrow range, high floor
        uint256 cy = _actor(3); // manager with a closed Syndicate on record
        uint256 trader = _actor(0); // the deployer (Anvil funds accounts 0-9 only)

        // A Syndicate that runs and closes, so one manager has a track record.
        uint256 closing = _open(cy, Plan(60_000, WIDE, 2_500, 1_000, 1_000));
        _join(_actor(4), closing, 8_000, false);
        _join(_actor(5), closing, 6_000, true);
        _trade(trader, 6);
        vm.startBroadcast(cy);
        s_router.leaderClose(closing);
        vm.stopBroadcast();

        // Open Syndicates.
        uint256 s1 = _open(ada, Plan(150_000, MEDIUM, 3_000, 1_500, 5_000));
        uint256 s2 = _open(ben, Plan(80_000, NARROW, 5_000, 2_000, 2_000));
        uint256 s3 = _open(cy, Plan(120_000, MEDIUM, 3_500, 1_200, 1_000));
        _join(_actor(4), s1, 12_500, false);
        _join(_actor(5), s1, 10_000, true);
        _join(_actor(6), s1, 31_000, false);
        _join(_actor(7), s2, 9_000, false);
        _join(_actor(6), s3, 15_000, true);

        // Passive LP orders: one filled by Ben (a new Syndicate), one left open.
        uint256 filledOrder = _order(_actor(8), false, 15_000, 1_000, 3_000, 100_000);
        _order(_actor(9), true, 10_000, 1_800, 2_500, 40_000);
        _fill(ben, filledOrder, Plan(180_000, MEDIUM, 3_000, 1_500, 5_000));

        // Trading volume so the open Syndicates earn fees, then collect them.
        _trade(trader, 10);
        vm.startBroadcast(trader);
        s_router.collectFees(s1);
        s_router.collectFees(s2);
        s_router.collectFees(s3);
        vm.stopBroadcast();

        console2.log("Seeded: 5 Syndicates (1 closed), 2 orders (1 filled), 16 swaps");
    }

    /*//////////////////////////////////////////////////////////////
                            INTERNAL FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /// @dev Opens a Syndicate centred on the current price.
    function _open(uint256 pk, Plan memory plan) internal returns (uint256 id) {
        _fund(pk);
        vm.startBroadcast(pk);
        id = s_router.openSyndicate(s_key, _openParams(plan));
        vm.stopBroadcast();
    }

    /// @dev Joins with `usd` dollars, in mWETH only or mUSDC only (the router swaps to the range's mix).
    function _join(uint256 pk, uint256 id, uint256 usd, bool inWeth) internal {
        _fund(pk);
        (uint128 a0, uint128 a1) = inWeth ? _split(usd, 0) : _split(0, usd);
        vm.startBroadcast(pk);
        s_router.join(id, SyndicateRouter.JoinParams({amount0: a0, amount1: a1, minShares: 0, maxCutBps: 10_000}));
        vm.stopBroadcast();
    }

    /// @dev Posts an order escrowing `usd` dollars of one token.
    function _order(uint256 pk, bool inWeth, uint256 usd, uint16 cutBps, uint16 minSkinBps, uint256 minManagerUsd)
        internal
        returns (uint256 orderId)
    {
        _fund(pk);
        bool deposit0 = inWeth == s_wethIs0;
        uint128 amount = inWeth ? uint128(usd * 1e18 / ETH_PRICE_USDC) : uint128(usd * 1e6);
        vm.startBroadcast(pk);
        orderId = s_orderBook.createOrder(
            s_key,
            deposit0,
            amount,
            SyndicateOrderBook.OrderTerms({
                cutBps: cutBps, minSkinBps: minSkinBps, minManagerValue: _token1(minManagerUsd), minPoolLiquidity: 0
            })
        );
        vm.stopBroadcast();
    }

    function _fill(uint256 pk, uint256 orderId, Plan memory plan) internal {
        _fund(pk);
        vm.startBroadcast(pk);
        s_orderBook.fillOrder(orderId, s_orderBook.getOrder(orderId).version, _openParams(plan));
        vm.stopBroadcast();
    }

    /// @dev `rounds` round trips of ~$100k each way: fees for in-range Syndicates, price ends near where it began.
    function _trade(uint256 pk, uint256 rounds) internal {
        _fund(pk);
        vm.startBroadcast(pk);
        for (uint256 i; i < rounds; ++i) {
            _swap(true, 40e18);
            _swap(false, 100_000e6);
        }
        vm.stopBroadcast();
    }

    /// @dev Exact-input swap of mWETH (sellWeth) or mUSDC.
    function _swap(bool sellWeth, uint256 amountIn) internal {
        bool zeroForOne = sellWeth == s_wethIs0;
        s_swapRouter.swap(
            s_key,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: -int256(amountIn),
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
    }

    /// @dev Mints demo tokens to the actor and approves the router, order book and swap router (idempotent).
    function _fund(uint256 pk) internal {
        address who = vm.addr(pk);
        if (s_weth.allowance(who, address(s_router)) > 0) return;
        vm.startBroadcast(pk);
        s_weth.mint(who, 1_000e18);
        s_usdc.mint(who, 2_500_000e6);
        address[3] memory spenders = [address(s_router), address(s_orderBook), address(s_swapRouter)];
        for (uint256 i; i < spenders.length; ++i) {
            s_weth.approve(spenders[i], type(uint256).max);
            s_usdc.approve(spenders[i], type(uint256).max);
        }
        vm.stopBroadcast();
    }

    function _loadDeployment() internal {
        s_hook = SyndicateHook(vm.envOr("HOOK", 0x39Ee1EeaA3Bb4B25A4251929EACb2382298f4f80));
        s_router = SyndicateRouter(vm.envOr("ROUTER", 0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9));
        s_orderBook = SyndicateOrderBook(vm.envOr("ORDER_BOOK", 0x5FC8d32690cc91D4c39d9d3abcBD16989F875707));
        s_swapRouter = PoolSwapTest(payable(vm.envOr("SWAP_ROUTER", 0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0)));
        s_weth = MockERC20(vm.envOr("WETH", 0x2279B7A0a67DB372996a5FaB50D91eAA73d2eBe6));
        s_usdc = MockERC20(vm.envOr("USDC", 0x8A791620dd6260079BF849Dc5567aDC3F2FdC318));
        s_wethIs0 = address(s_weth) < address(s_usdc);
        s_key = PoolKey({
            currency0: Currency.wrap(s_wethIs0 ? address(s_weth) : address(s_usdc)),
            currency1: Currency.wrap(s_wethIs0 ? address(s_usdc) : address(s_weth)),
            fee: POOL_FEE,
            tickSpacing: TICK_SPACING,
            hooks: IHooks(address(s_hook))
        });
    }

    /*//////////////////////////////////////////////////////////////
                    INTERNAL & PRIVATE VIEW & PURE FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /// @dev Open parameters for a plan: half the capital in each token, range centred on the live price.
    function _openParams(Plan memory plan) internal view returns (SyndicateRouter.OpenParams memory p) {
        (uint128 a0, uint128 a1) = _split(plan.capitalUsd / 2, plan.capitalUsd / 2);
        int24 tick = _alignedTick();
        p = SyndicateRouter.OpenParams({
            amount0: a0,
            amount1: a1,
            tickLower: tick - plan.halfWidthTicks,
            tickUpper: tick + plan.halfWidthTicks,
            minSkinBps: plan.minSkinBps,
            minLiquidity: 0,
            publicTerms: SyndicateRouter.PublicTerms({cutBps: plan.cutBps, minJoinValue: _token1(plan.minJoinUsd)})
        });
    }

    /// @dev Dollar amounts of mWETH and mUSDC, returned in currency0/currency1 order.
    function _split(uint256 wethUsd, uint256 usdcUsd) internal view returns (uint128 a0, uint128 a1) {
        uint128 weth = uint128(wethUsd * 1e18 / ETH_PRICE_USDC);
        uint128 usdc = uint128(usdcUsd * 1e6);
        (a0, a1) = s_wethIs0 ? (weth, usdc) : (usdc, weth);
    }

    /// @dev A dollar amount in currency1 units, which is how the contracts express values.
    function _token1(uint256 usd) internal view returns (uint128) {
        return s_wethIs0 ? uint128(usd * 1e6) : uint128(usd * 1e18 / ETH_PRICE_USDC);
    }

    /// @dev The pool's current tick, rounded down to the tick spacing.
    function _alignedTick() internal view returns (int24) {
        int24 tick = s_hook.peekSnapshot(s_key.toId()).tick;
        int24 aligned = (tick / TICK_SPACING) * TICK_SPACING;
        return tick < 0 && aligned != tick ? aligned - TICK_SPACING : aligned;
    }

    function _actor(uint32 index) internal pure returns (uint256) {
        return vm.deriveKey(ANVIL_MNEMONIC, index);
    }
}
