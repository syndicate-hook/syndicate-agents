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
import {V4Quoter} from "@uniswap/v4-periphery/src/lens/V4Quoter.sol";

import {SyndicateRouter} from "../src/core/SyndicateRouter.sol";
import {SyndicateOrderBook} from "../src/core/SyndicateOrderBook.sol";
import {SyndicateAgentFactory} from "../src/agent/SyndicateAgentFactory.sol";

error DeployAgents__NotWired(address router, address orderBook);

/**
 * @title DeployAgents
 * @notice Adds agent-managed Syndicates (AGENTS_DESIGN.md) to an existing Syndicate deployment: deploys
 * SyndicateAgentFactory against the live router and order book. The core contracts are not redeployed.
 * On Anvil it also deploys Uniswap's V4Quoter (v4-periphery), which the agent uses to price rebalance swaps; on the
 * testnets the agent uses the official Quoter from `config/uniswap-v4.json`.
 * @dev Run after DeploySyndicate (and, on Anvil, SeedDemo):
 *   forge script script/DeployAgents.s.sol --rpc-url <anvil|unichain_sepolia|base_sepolia> --broadcast [--verify]
 * Router and order book come from env vars ROUTER and ORDER_BOOK, defaulting to the fresh-Anvil deployment.
 */
contract DeployAgents is Script {
    /*//////////////////////////////////////////////////////////////
                            STATE VARIABLES
    //////////////////////////////////////////////////////////////*/

    uint256 private constant ANVIL_CHAIN_ID = 31337;
    address private constant ANVIL_ROUTER = 0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9;
    address private constant ANVIL_ORDER_BOOK = 0x5FC8d32690cc91D4c39d9d3abcBD16989F875707;

    /*//////////////////////////////////////////////////////////////
                                FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Deploys the factory (and the V4Quoter on Anvil) on the active network.
     * @return factory The agent factory.
     * @return quoter The V4Quoter deployed on Anvil, or zero on other networks.
     */
    function run() external returns (SyndicateAgentFactory factory, address quoter) {
        SyndicateRouter router = SyndicateRouter(vm.envOr("ROUTER", ANVIL_ROUTER));
        SyndicateOrderBook orderBook = SyndicateOrderBook(vm.envOr("ORDER_BOOK", ANVIL_ORDER_BOOK));

        factory = deploy(router, orderBook);
        if (block.chainid == ANVIL_CHAIN_ID) quoter = deployQuoter(router.getPoolManager());

        console2.log("SyndicateAgentFactory:", address(factory));
        if (quoter != address(0)) console2.log("V4Quoter (Anvil):", quoter);
    }

    /*//////////////////////////////////////////////////////////////
                            PUBLIC FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Deploys SyndicateAgentFactory, after checking the router and order book are wired to each other.
     * @param router The live SyndicateRouter.
     * @param orderBook The live SyndicateOrderBook.
     * @return factory The agent factory.
     */
    function deploy(SyndicateRouter router, SyndicateOrderBook orderBook)
        public
        returns (SyndicateAgentFactory factory)
    {
        if (router.getOrderBook() != address(orderBook) || address(orderBook.getRouter()) != address(router)) {
            revert DeployAgents__NotWired(address(router), address(orderBook));
        }
        vm.startBroadcast();
        factory = new SyndicateAgentFactory(router, orderBook);
        vm.stopBroadcast();
    }

    /**
     * @notice Deploys Uniswap's V4Quoter for a local PoolManager (Anvil has no official one).
     * @param poolManager The PoolManager.
     * @return quoter The quoter.
     */
    function deployQuoter(IPoolManager poolManager) public returns (address quoter) {
        vm.startBroadcast();
        quoter = address(new V4Quoter(poolManager));
        vm.stopBroadcast();
    }
}
