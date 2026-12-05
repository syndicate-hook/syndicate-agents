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
import {StateView} from "@uniswap/v4-periphery/src/lens/StateView.sol";

import {SyndicateRouter} from "../src/core/SyndicateRouter.sol";
import {SyndicateOrderBook} from "../src/core/SyndicateOrderBook.sol";
import {SyndicateAgentFactory} from "../src/agent/SyndicateAgentFactory.sol";

error DeployAgents__NotWired(address router, address orderBook);
error DeployAgents__Create2Failed();

/**
 * @title DeployAgents
 * @notice Adds agent-managed Syndicates (AGENTS_DESIGN.md) to an existing Syndicate deployment: deploys
 * SyndicateAgentFactory against the live router and order book. The core contracts are not redeployed.
 * On Anvil it also deploys Uniswap's StateView and V4Quoter (v4-periphery), which the agent uses to read pools and
 * price rebalance swaps; on the testnets the agent uses the official ones from `config/uniswap-v4.json`.
 * @dev Run after DeploySyndicate (and, on Anvil, SeedDemo):
 *   forge script script/DeployAgents.s.sol --rpc-url <anvil|unichain_sepolia|base_sepolia> --broadcast [--verify]
 * Router and order book come from env vars ROUTER and ORDER_BOOK, defaulting to the fresh-Anvil deployment.
 * Every contract goes through the deterministic CREATE2 deployer with a fixed salt, so its address depends only on
 * its code and constructor arguments, not on what the deployer sent before (on Anvil, DemoPools or not). Running
 * it again finds the contracts already there and reuses them.
 */
contract DeployAgents is Script {
    /*//////////////////////////////////////////////////////////////
                            STATE VARIABLES
    //////////////////////////////////////////////////////////////*/

    uint256 private constant ANVIL_CHAIN_ID = 31337;
    address private constant ANVIL_ROUTER = 0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9;
    address private constant ANVIL_ORDER_BOOK = 0x5FC8d32690cc91D4c39d9d3abcBD16989F875707;
    /// @dev The deterministic CREATE2 deployer (same address on every EVM chain): calldata = salt ‖ initCode.
    address private constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
    bytes32 private constant SALT = keccak256("syndicate-hook.agents.v1");

    /*//////////////////////////////////////////////////////////////
                                FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Deploys the factory (and, on Anvil, StateView and V4Quoter) on the active network.
     * @return factory The agent factory.
     * @return stateView The StateView deployed on Anvil, or zero on other networks.
     * @return quoter The V4Quoter deployed on Anvil, or zero on other networks.
     */
    function run() external returns (SyndicateAgentFactory factory, address stateView, address quoter) {
        SyndicateRouter router = SyndicateRouter(vm.envOr("ROUTER", ANVIL_ROUTER));
        SyndicateOrderBook orderBook = SyndicateOrderBook(vm.envOr("ORDER_BOOK", ANVIL_ORDER_BOOK));

        factory = deploy(router, orderBook);
        if (block.chainid == ANVIL_CHAIN_ID) (stateView, quoter) = deployLenses(router.getPoolManager());

        console2.log("SyndicateAgentFactory:", address(factory));
        if (stateView != address(0)) console2.log("StateView (Anvil):", stateView);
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
        factory = SyndicateAgentFactory(
            _create2(abi.encodePacked(type(SyndicateAgentFactory).creationCode, abi.encode(router, orderBook)))
        );
    }

    /**
     * @notice Deploys Uniswap's StateView and V4Quoter for a local PoolManager (Anvil has no official ones).
     * @param poolManager The PoolManager.
     * @return stateView The StateView.
     * @return quoter The V4Quoter.
     */
    function deployLenses(IPoolManager poolManager) public returns (address stateView, address quoter) {
        stateView = _create2(abi.encodePacked(type(StateView).creationCode, abi.encode(poolManager)));
        quoter = _create2(abi.encodePacked(type(V4Quoter).creationCode, abi.encode(poolManager)));
    }

    /*//////////////////////////////////////////////////////////////
                            INTERNAL FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /// @dev Deploys `initCode` through the CREATE2 deployer with SALT, or returns it if it's already there.
    function _create2(bytes memory initCode) internal returns (address deployed) {
        deployed = address(
            uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), CREATE2_DEPLOYER, SALT, keccak256(initCode)))))
        );
        if (deployed.code.length > 0) return deployed;
        vm.startBroadcast();
        (bool ok,) = CREATE2_DEPLOYER.call(abi.encodePacked(SALT, initCode));
        vm.stopBroadcast();
        if (!ok || deployed.code.length == 0) revert DeployAgents__Create2Failed();
    }
}
