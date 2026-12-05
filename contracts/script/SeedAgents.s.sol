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
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";

import {MockERC20} from "./mocks/MockERC20.sol";
import {SyndicateHook} from "../src/core/SyndicateHook.sol";
import {SyndicateRouter} from "../src/core/SyndicateRouter.sol";
import {SyndicateOrderBook} from "../src/core/SyndicateOrderBook.sol";
import {SyndicateAgentFactory} from "../src/agent/SyndicateAgentFactory.sol";
import {SyndicateAgentMandate} from "../src/agent/SyndicateAgentMandate.sol";

error SeedAgents__AnvilOnly(uint256 chainId);
error SeedAgents__GasBudgetFailed();

/**
 * @title SeedAgents
 * @notice Sets the local stage for the agent (AGENTS_DESIGN.md): a mandate owned by Ada, run by a fresh agent key,
 * funded with $500k of each token; one public agent-managed Syndicate with a follower; and two passive LP orders for
 * the agent to judge: one that fits its limits and one whose fee is below its minimum.
 * @dev Anvil only. Run after DeploySyndicate, SeedDemo and DeployAgents:
 *   forge script script/SeedAgents.s.sol --rpc-url anvil --broadcast
 * Addresses default to the deterministic fresh-Anvil deployment; override with env vars (HOOK, ROUTER, ORDER_BOOK,
 * WETH, USDC, FACTORY). The agent's key is Anvil mnemonic index 10 (printed at the end, for the agent's .env).
 */
contract SeedAgents is Script {
    using PoolIdLibrary for PoolKey;

    /*//////////////////////////////////////////////////////////////
                            STATE VARIABLES
    //////////////////////////////////////////////////////////////*/

    uint256 private constant ANVIL_CHAIN_ID = 31337;
    string private constant ANVIL_MNEMONIC = "test test test test test test test test test test test junk";
    uint32 private constant AGENT_KEY_INDEX = 10;
    uint256 private constant ETH_PRICE_USDC = 2_500;
    uint24 private constant POOL_FEE = 3000;
    int24 private constant TICK_SPACING = 60;
    int24 private constant MEDIUM = 960; // ±10% of the price

    SyndicateHook private s_hook;
    SyndicateRouter private s_router;
    SyndicateOrderBook private s_orderBook;
    SyndicateAgentFactory private s_factory;
    MockERC20 private s_weth;
    MockERC20 private s_usdc;
    PoolKey private s_key;
    bool private s_wethIs0;

    /*//////////////////////////////////////////////////////////////
                                FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    function run() external {
        if (block.chainid != ANVIL_CHAIN_ID) revert SeedAgents__AnvilOnly(block.chainid);
        _loadDeployment();

        uint256 deployer = _actor(0);
        uint256 ada = _actor(1); // mandate owner
        uint256 agentKey = _actor(AGENT_KEY_INDEX);
        address agent = vm.addr(agentKey);

        // The agent's key needs gas money only; it never holds tokens.
        vm.startBroadcast(deployer);
        payable(agent).transfer(10 ether);
        vm.stopBroadcast();

        // Ada creates her mandate and funds it with plain transfers.
        PoolKey[] memory pools = new PoolKey[](1);
        pools[0] = s_key;
        _fund(ada);
        vm.startBroadcast(ada);
        SyndicateAgentMandate mandate = s_factory.createMandate(agent, _limits(), pools);
        s_weth.transfer(address(mandate), 200e18); // $500k
        s_usdc.transfer(address(mandate), 500_000e6);
        // Gas budget: the mandate pays the agent back for each of its transactions.
        (bool ok,) = payable(address(mandate)).call{value: 1 ether}("");
        if (!ok) revert SeedAgents__GasBudgetFailed();

        // One public agent-managed Syndicate: $120k, ±10%, 15% fee, $1k minimum join.
        (uint128 a0, uint128 a1) = _split(60_000, 60_000);
        int24 tick = _alignedTick();
        uint256 syndicateId = mandate.openSyndicate(
            s_key,
            a0,
            a1,
            tick - MEDIUM,
            tick + MEDIUM,
            0,
            SyndicateRouter.PublicTerms({cutBps: 1_500, minJoinValue: _token1(1_000)})
        );
        vm.stopBroadcast();

        // A follower joins the agent-managed Syndicate.
        uint256 follower = _actor(7);
        _fund(follower);
        (a0, a1) = _split(0, 12_000);
        vm.startBroadcast(follower);
        s_router.join(
            syndicateId, SyndicateRouter.JoinParams({amount0: a0, amount1: a1, minShares: 0, maxCutBps: 10_000})
        );
        vm.stopBroadcast();

        // Two orders for the agent to judge (SeedDemo already left one open that fits: 18% fee, 25% skin).
        uint256 fits = _order(_actor(8), false, 25_000, 2_000, 3_000, 60_000);
        uint256 tooCheap = _order(_actor(6), true, 15_000, 800, 2_000, 30_000);

        console2.log("Mandate:", address(mandate));
        console2.log("Agent-managed Syndicate:", syndicateId);
        console2.log("Order that fits the mandate:", fits);
        console2.log("Order below the mandate's minimum fee:", tooCheap);
        console2.log("Agent address:", agent);
        console2.log("Agent private key (Anvil mnemonic index 10, local only):");
        console2.logBytes32(bytes32(agentKey));
    }

    /*//////////////////////////////////////////////////////////////
                            INTERNAL FUNCTIONS
    //////////////////////////////////////////////////////////////*/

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

    /// @dev Mints demo tokens to the actor and approves the router and order book (idempotent).
    function _fund(uint256 pk) internal {
        address who = vm.addr(pk);
        vm.startBroadcast(pk);
        s_weth.mint(who, 1_000e18);
        s_usdc.mint(who, 2_500_000e6);
        if (s_weth.allowance(who, address(s_router)) == 0) {
            s_weth.approve(address(s_router), type(uint256).max);
            s_usdc.approve(address(s_router), type(uint256).max);
            s_weth.approve(address(s_orderBook), type(uint256).max);
            s_usdc.approve(address(s_orderBook), type(uint256).max);
        }
        vm.stopBroadcast();
    }

    function _loadDeployment() internal {
        s_hook = SyndicateHook(vm.envOr("HOOK", 0x39Ee1EeaA3Bb4B25A4251929EACb2382298f4f80));
        s_router = SyndicateRouter(vm.envOr("ROUTER", 0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9));
        s_orderBook = SyndicateOrderBook(vm.envOr("ORDER_BOOK", 0x5FC8d32690cc91D4c39d9d3abcBD16989F875707));
        s_weth = MockERC20(vm.envOr("WETH", 0x2279B7A0a67DB372996a5FaB50D91eAA73d2eBe6));
        s_usdc = MockERC20(vm.envOr("USDC", 0x8A791620dd6260079BF849Dc5567aDC3F2FdC318));
        s_factory = SyndicateAgentFactory(vm.envOr("FACTORY", 0xB234c0583a71A59275b28DDd23B90375b4Ca3866));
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

    /// @dev Ada's limits for her agent: ±240 to ±1,800 ticks, 2 minutes apart (the hook's Anvil cooldown is 1),
    /// 6 rebalances a day, 3 open Syndicates, orders paying at least 10%, 30% skin, $100k per fill.
    function _limits() internal view returns (SyndicateAgentMandate.Limits memory) {
        return SyndicateAgentMandate.Limits({
            canRebalance: true,
            canFillOrders: true,
            minWidthTicks: 480,
            maxWidthTicks: 3_600,
            minRebalanceInterval: 2 minutes,
            maxRebalancesPerDay: 6,
            maxOpenSyndicates: 3,
            minOrderCutBps: 1_000,
            skinBps: 3_000,
            maxCapitalPerFill: _token1(100_000),
            publicTerms: SyndicateRouter.PublicTerms({cutBps: 1_500, minJoinValue: _token1(1_000)})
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
