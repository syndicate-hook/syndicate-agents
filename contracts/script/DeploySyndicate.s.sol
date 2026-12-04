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
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolModifyLiquidityTest} from "@uniswap/v4-core/src/test/PoolModifyLiquidityTest.sol";
import {LiquidityAmounts} from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

import {HelperConfig} from "./HelperConfig.s.sol";
import {MockERC20} from "./mocks/MockERC20.sol";
import {SyndicateHook} from "../src/core/SyndicateHook.sol";
import {SyndicateRouter} from "../src/core/SyndicateRouter.sol";
import {SyndicateOrderBook} from "../src/core/SyndicateOrderBook.sol";

error DeploySyndicate__HookAddressMismatch(address expected, address actual);
error DeploySyndicate__SaltNotFound();
error DeploySyndicate__HookDeployFailed();

/**
 * @title DeploySyndicate
 * @notice Deploys Syndicate on Anvil, Unichain Sepolia or Base Sepolia:
 *  1. SyndicateHook at a CREATE2 address whose low bits encode its permissions (mined, see `_mineSalt`).
 *  2. SyndicateRouter and SyndicateOrderBook, then wires them: `hook.setRouter` and `router.setOrderBook`
 *     (one-time each).
 *  3. A demo pool: mWETH (18 dec) / mUSDC (6 dec) at $2,500, 0.3% fee, initialized with the hook and seeded with
 *     deep liquidity so a leader's share of the range stays small (P3) and rebalances pass the price cap (P13).
 * @dev Run: `forge script script/DeploySyndicate.s.sol --rpc-url <unichain_sepolia|base_sepolia> --account <name>
 * --sender <address> --broadcast --verify`. On Anvil, use an Anvil account. `run()` returns every address.
 */
contract DeploySyndicate is Script {
    /*//////////////////////////////////////////////////////////////
                            TYPE DECLARATIONS
    //////////////////////////////////////////////////////////////*/

    /// @notice Everything a deployment produces.
    struct Deployment {
        SyndicateHook hook;
        SyndicateRouter router;
        SyndicateOrderBook orderBook;
        MockERC20 weth;
        MockERC20 usdc;
        PoolKey poolKey;
        HelperConfig.NetworkConfig config;
    }

    /*//////////////////////////////////////////////////////////////
                            STATE VARIABLES
    //////////////////////////////////////////////////////////////*/

    /// @dev The deterministic CREATE2 deployer (same address on every EVM chain): calldata = salt ‖ initCode.
    address private constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;

    /// @dev v4 reads a hook's permissions from the low 14 bits of its address.
    uint160 private constant HOOK_FLAG_MASK = (1 << 14) - 1;
    uint256 private constant MAX_SALT_TRIES = 500_000;

    uint24 private constant POOL_FEE = 3000; // 0.3%
    int24 private constant TICK_SPACING = 60;

    /// @dev Demo price: 1 mWETH = 2,500 mUSDC.
    uint256 private constant ETH_PRICE_USDC = 2_500;
    /// @dev Seed liquidity: ~10,000 mWETH + ~25M mUSDC across roughly 0.5×–2× the price. Deep enough that a
    /// ~$300k Syndicate's rebalance swap stays inside the hook's 2% price cap (P13).
    uint256 private constant SEED_WETH = 10_000e18;
    uint256 private constant SEED_USDC = 25_000_000e6;
    int24 private constant SEED_HALF_WIDTH_TICKS = 6_960; // 1.0001^6960 ≈ 2
    /// @dev Extra tokens minted to the deployer for demo orders and matches.
    uint256 private constant DEPLOYER_EXTRA_WETH = 1_000e18;
    uint256 private constant DEPLOYER_EXTRA_USDC = 2_500_000e6;

    /*//////////////////////////////////////////////////////////////
                                FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Deploys the hook, router, order book and demo pool on the active network.
     * @return d Everything deployed.
     */
    function run() external returns (Deployment memory d) {
        HelperConfig helperConfig = new HelperConfig();
        d.config = helperConfig.getConfig();

        (d.hook, d.router, d.orderBook) = deployCore(d.config);
        (d.weth, d.usdc, d.poolKey) = deployDemoPool(d.config, d.hook);

        _log(d);
    }

    /*//////////////////////////////////////////////////////////////
                            PUBLIC FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Deploys SyndicateHook at a mined permission address, SyndicateRouter and SyndicateOrderBook, and
     * wires them.
     * @param config The network config.
     * @return hook The hook.
     * @return router The router.
     * @return orderBook The order book.
     */
    function deployCore(HelperConfig.NetworkConfig memory config)
        public
        returns (SyndicateHook hook, SyndicateRouter router, SyndicateOrderBook orderBook)
    {
        IPoolManager poolManager = IPoolManager(config.poolManager);
        address deployer = msg.sender;

        uint160 flags = uint160(
            Hooks.BEFORE_SWAP_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.AFTER_ADD_LIQUIDITY_FLAG
                | Hooks.BEFORE_REMOVE_LIQUIDITY_FLAG | Hooks.AFTER_REMOVE_LIQUIDITY_FLAG
        );
        bytes memory constructorArgs =
            abi.encode(poolManager, deployer, config.maxSqrtPriceDeviationBps, config.rebalanceCooldown);
        bytes memory initCode = abi.encodePacked(type(SyndicateHook).creationCode, constructorArgs);
        (address expected, bytes32 salt) = _mineSalt(flags, keccak256(initCode));

        vm.startBroadcast(deployer);
        // Deploy through the deterministic CREATE2 deployer explicitly (calldata = salt ‖ initCode, returns the
        // address), so the hook lands at the mined address on every chain. Relying on Foundry to route
        // `new X{salt: s}` through it is not guaranteed when broadcasting.
        (bool ok, bytes memory deployed) = CREATE2_DEPLOYER.call(abi.encodePacked(salt, initCode));
        if (!ok || deployed.length != 20) revert DeploySyndicate__HookDeployFailed();
        hook = SyndicateHook(address(bytes20(deployed)));
        if (address(hook) != expected) revert DeploySyndicate__HookAddressMismatch(expected, address(hook));
        router = new SyndicateRouter(poolManager, hook);
        orderBook = new SyndicateOrderBook(router, hook);
        hook.setRouter(address(router));
        router.setOrderBook(address(orderBook));
        vm.stopBroadcast();
    }

    /**
     * @notice Deploys the demo tokens, initializes the mWETH/mUSDC pool with the hook at $2,500 and seeds it.
     * @param config The network config.
     * @param hook The SyndicateHook.
     * @return weth Demo mWETH (18 decimals).
     * @return usdc Demo mUSDC (6 decimals).
     * @return key The pool key.
     */
    function deployDemoPool(HelperConfig.NetworkConfig memory config, SyndicateHook hook)
        public
        returns (MockERC20 weth, MockERC20 usdc, PoolKey memory key)
    {
        address deployer = msg.sender;
        vm.startBroadcast(deployer);
        weth = new MockERC20("Syndicate Mock WETH", "mWETH", 18);
        usdc = new MockERC20("Syndicate Mock USDC", "mUSDC", 6);
        weth.mint(deployer, SEED_WETH + DEPLOYER_EXTRA_WETH);
        usdc.mint(deployer, SEED_USDC + DEPLOYER_EXTRA_USDC);

        bool wethIs0 = address(weth) < address(usdc);
        key = PoolKey({
            currency0: Currency.wrap(wethIs0 ? address(weth) : address(usdc)),
            currency1: Currency.wrap(wethIs0 ? address(usdc) : address(weth)),
            fee: POOL_FEE,
            tickSpacing: TICK_SPACING,
            hooks: IHooks(address(hook))
        });
        uint160 sqrtPriceX96 = _startingSqrtPrice(wethIs0);
        IPoolManager(config.poolManager).initialize(key, sqrtPriceX96);

        _seed(config, key, sqrtPriceX96, wethIs0, weth, usdc);
        vm.stopBroadcast();
    }

    /*//////////////////////////////////////////////////////////////
                            INTERNAL FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /// @dev Adds the seed liquidity through Uniswap's PoolModifyLiquidityTest (must be called while broadcasting).
    function _seed(
        HelperConfig.NetworkConfig memory config,
        PoolKey memory key,
        uint160 sqrtPriceX96,
        bool wethIs0,
        MockERC20 weth,
        MockERC20 usdc
    ) internal {
        int24 tick = TickMath.getTickAtSqrtPrice(sqrtPriceX96);
        int24 tickLower = _align(tick - SEED_HALF_WIDTH_TICKS);
        int24 tickUpper = _align(tick + SEED_HALF_WIDTH_TICKS);

        uint128 liquidity = LiquidityAmounts.getLiquidityForAmounts(
            sqrtPriceX96,
            TickMath.getSqrtPriceAtTick(tickLower),
            TickMath.getSqrtPriceAtTick(tickUpper),
            wethIs0 ? SEED_WETH : SEED_USDC,
            wethIs0 ? SEED_USDC : SEED_WETH
        );

        weth.approve(config.modifyLiquidityRouter, type(uint256).max);
        usdc.approve(config.modifyLiquidityRouter, type(uint256).max);
        PoolModifyLiquidityTest(config.modifyLiquidityRouter).modifyLiquidity(
            key,
            ModifyLiquidityParams({
                tickLower: tickLower,
                tickUpper: tickUpper,
                liquidityDelta: int256(uint256(liquidity)),
                salt: 0
            }),
            ""
        );
    }

    /*//////////////////////////////////////////////////////////////
                    INTERNAL & PRIVATE VIEW & PURE FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @dev Finds a CREATE2 salt whose address (via the deterministic deployer) carries exactly `flags` in its low
     * 14 bits and has no code yet. The init code hash is computed once by the caller, so each try is one cheap
     * hash (v4-periphery's HookMiner re-hashes the whole creation code per try and can run out of block gas).
     */
    function _mineSalt(uint160 flags, bytes32 initCodeHash) internal view returns (address hookAddress, bytes32 salt) {
        for (uint256 i; i < MAX_SALT_TRIES; i++) {
            salt = bytes32(i);
            hookAddress = address(
                uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), CREATE2_DEPLOYER, salt, initCodeHash))))
            );
            if (uint160(hookAddress) & HOOK_FLAG_MASK == flags && hookAddress.code.length == 0) {
                return (hookAddress, salt);
            }
        }
        revert DeploySyndicate__SaltNotFound();
    }

    function _log(Deployment memory d) internal pure {
        console2.log("--- Uniswap v4 ---");
        console2.log("PoolManager:             ", d.config.poolManager);
        console2.log("PoolSwapTest:            ", d.config.swapRouter);
        console2.log("PoolModifyLiquidityTest: ", d.config.modifyLiquidityRouter);
        console2.log("--- Syndicate ---");
        console2.log("SyndicateHook:           ", address(d.hook));
        console2.log("SyndicateRouter:         ", address(d.router));
        console2.log("SyndicateOrderBook:      ", address(d.orderBook));
        console2.log("--- Demo pool ---");
        console2.log("mWETH:                   ", address(d.weth));
        console2.log("mUSDC:                   ", address(d.usdc));
        console2.log("currency0:               ", Currency.unwrap(d.poolKey.currency0));
        console2.log("currency1:               ", Currency.unwrap(d.poolKey.currency1));
        console2.log("fee (pips):              ", uint256(d.poolKey.fee));
        console2.log("tickSpacing:             ", int256(d.poolKey.tickSpacing));
    }

    /**
     * @dev sqrtPriceX96 for 1 mWETH = ETH_PRICE_USDC mUSDC, in raw units (decimals included):
     * price = token1 per token0 = sqrt(num / den) × 2^96.
     */
    function _startingSqrtPrice(bool wethIs0) internal pure returns (uint160) {
        (uint256 num, uint256 den) = wethIs0 ? (ETH_PRICE_USDC * 1e6, uint256(1e18)) : (uint256(1e18), ETH_PRICE_USDC * 1e6);
        return uint160(Math.sqrt(FullMath.mulDiv(num, 1 << 192, den)));
    }

    /// @dev Rounds a tick down to the pool's tick spacing.
    function _align(int24 tick) internal pure returns (int24) {
        int24 compressed = tick / TICK_SPACING;
        if (tick < 0 && tick % TICK_SPACING != 0) compressed--;
        return compressed * TICK_SPACING;
    }
}
