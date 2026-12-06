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
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";

import {MockERC20} from "./mocks/MockERC20.sol";
import {SyndicateHook} from "../src/core/SyndicateHook.sol";

error MovePrice__AnvilOnly(uint256 chainId);

/**
 * @title MovePrice
 * @notice Moves the demo pool's price with one large trade, so the agent has something to react to: a Syndicate
 * whose range the price leaves earns no fees until it is rebalanced.
 * @dev On Anvil:
 *   UP=true USD=8000000 forge script script/MovePrice.s.sol --rpc-url anvil --broadcast
 * On a testnet or a fork of one, set ALLOW_FORK=true, pass that chain's HOOK, SWAP_ROUTER (Uniswap's
 * PoolSwapTest), WETH and USDC, and send it from your own wallet with --account and --sender.
 * UP=true buys mWETH (price up), UP=false sells it. USD is the trade size in dollars (default $8M, enough to push
 * the price out of a ±10% range on the seeded pool). Addresses default to the fresh-Anvil deployment (HOOK,
 * SWAP_ROUTER, WETH, USDC).
 */
contract MovePrice is Script {
    using PoolIdLibrary for PoolKey;

    uint256 private constant ANVIL_CHAIN_ID = 31337;
    string private constant ANVIL_MNEMONIC = "test test test test test test test test test test test junk";
    uint256 private constant ETH_PRICE_USDC = 2_500;

    function run() external {
        if (block.chainid != ANVIL_CHAIN_ID && !vm.envOr("ALLOW_FORK", false)) revert MovePrice__AnvilOnly(block.chainid);
        SyndicateHook hook = SyndicateHook(vm.envOr("HOOK", 0x39Ee1EeaA3Bb4B25A4251929EACb2382298f4f80));
        PoolSwapTest swapRouter =
            PoolSwapTest(payable(vm.envOr("SWAP_ROUTER", 0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0)));
        MockERC20 weth = MockERC20(vm.envOr("WETH", 0x2279B7A0a67DB372996a5FaB50D91eAA73d2eBe6));
        MockERC20 usdc = MockERC20(vm.envOr("USDC", 0x8A791620dd6260079BF849Dc5567aDC3F2FdC318));
        bool up = vm.envOr("UP", true);
        uint256 usd = vm.envOr("USD", uint256(8_000_000));

        bool wethIs0 = address(weth) < address(usdc);
        PoolKey memory key = PoolKey({
            currency0: Currency.wrap(wethIs0 ? address(weth) : address(usdc)),
            currency1: Currency.wrap(wethIs0 ? address(usdc) : address(weth)),
            fee: 3000,
            tickSpacing: 60,
            hooks: IHooks(address(hook))
        });
        int24 before = hook.peekSnapshot(key.toId()).tick;

        // Buying mWETH means paying mUSDC in; selling it means paying mWETH in.
        bool payUsdc = up;
        uint256 amountIn = payUsdc ? usd * 1e6 : usd * 1e18 / ETH_PRICE_USDC;
        bool zeroForOne = payUsdc ? !wethIs0 : wethIs0;

        // Anvil trades from its first test key. Anywhere else (a fork or a real testnet) the trade is sent by the
        // --account/--sender wallet: Anvil's public keys are not safe to use on real chains.
        address trader;
        if (block.chainid == ANVIL_CHAIN_ID) {
            uint256 anvilKey = vm.deriveKey(ANVIL_MNEMONIC, 0);
            trader = vm.addr(anvilKey);
            vm.startBroadcast(anvilKey);
        } else {
            vm.startBroadcast();
            trader = msg.sender;
        }
        MockERC20 tokenIn = payUsdc ? usdc : weth;
        tokenIn.mint(trader, amountIn);
        tokenIn.approve(address(swapRouter), amountIn);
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
        vm.stopBroadcast();

        console2.log("Moved the price", up ? "up" : "down");
        console2.log("Tick before (block start):", before);
        (, int24 afterTick,,) = StateLibrary.getSlot0(hook.poolManager(), key.toId());
        console2.log("Tick after:", afterTick);
    }
}
