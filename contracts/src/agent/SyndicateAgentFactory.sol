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

import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";

import {SyndicateRouter} from "../core/SyndicateRouter.sol";
import {SyndicateOrderBook} from "../core/SyndicateOrderBook.sol";
import {SyndicateAgentMandate} from "./SyndicateAgentMandate.sol";

/**
 * @title SyndicateAgentFactory
 * @author Muzammil Quraishi
 * @notice Deploys agent mandates and records them (AGENTS_DESIGN.md A6). A Syndicate is agent-managed if and only if
 * its leader `isMandate`: anyone can write a contract that calls itself a mandate, but only this factory's are.
 * @dev One contract per mandate, so each builds its own track record in the hook (A1).
 */
contract SyndicateAgentFactory {
    /*//////////////////////////////////////////////////////////////
                            STATE VARIABLES
    //////////////////////////////////////////////////////////////*/

    SyndicateRouter private immutable i_router;
    SyndicateOrderBook private immutable i_orderBook;

    address[] private s_mandates;
    mapping(address mandate => bool isMandate) internal s_isMandate;
    mapping(address owner => address[] mandates) internal s_mandatesOf;

    /*//////////////////////////////////////////////////////////////
                                EVENTS
    //////////////////////////////////////////////////////////////*/

    event MandateCreated(
        address indexed mandate, address indexed owner, address indexed agent, SyndicateAgentMandate.Limits limits
    );

    /*//////////////////////////////////////////////////////////////
                                FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @param router The SyndicateRouter.
     * @param orderBook The SyndicateOrderBook.
     */
    constructor(SyndicateRouter router, SyndicateOrderBook orderBook) {
        i_router = router;
        i_orderBook = orderBook;
    }

    /*//////////////////////////////////////////////////////////////
                            EXTERNAL FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Deploys a mandate owned by the caller.
     * @param agent The agent's key (may be zero: set later).
     * @param limits The agent's limits, fixed for the mandate's life.
     * @param allowedPools Pools the agent may fill orders in.
     * @return mandate The new mandate.
     */
    function createMandate(address agent, SyndicateAgentMandate.Limits calldata limits, PoolKey[] calldata allowedPools)
        external
        returns (SyndicateAgentMandate mandate)
    {
        mandate = new SyndicateAgentMandate(i_router, i_orderBook, msg.sender, agent, limits, allowedPools);
        s_isMandate[address(mandate)] = true;
        s_mandates.push(address(mandate));
        s_mandatesOf[msg.sender].push(address(mandate));
        emit MandateCreated(address(mandate), msg.sender, agent, limits);
    }

    /*//////////////////////////////////////////////////////////////
                    EXTERNAL & PUBLIC VIEW & PURE FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    function isMandate(address account) external view returns (bool) {
        return s_isMandate[account];
    }

    function getMandates() external view returns (address[] memory) {
        return s_mandates;
    }

    /// @notice The mandates `owner` created, oldest first. A mandate's owner never changes, so this stays exact.
    function getMandatesOf(address owner) external view returns (address[] memory) {
        return s_mandatesOf[owner];
    }

    function getMandateCount() external view returns (uint256) {
        return s_mandates.length;
    }

    function getRouter() external view returns (SyndicateRouter) {
        return i_router;
    }

    function getOrderBook() external view returns (SyndicateOrderBook) {
        return i_orderBook;
    }
}
