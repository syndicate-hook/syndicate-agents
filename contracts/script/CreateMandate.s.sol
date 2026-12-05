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
import {PriceMath} from "../src/libraries/PriceMath.sol";
import {SyndicateHook} from "../src/core/SyndicateHook.sol";
import {SyndicateRouter} from "../src/core/SyndicateRouter.sol";
import {SyndicateAgentFactory} from "../src/agent/SyndicateAgentFactory.sol";
import {SyndicateAgentMandate} from "../src/agent/SyndicateAgentMandate.sol";

error CreateMandate__UnsupportedChain(uint256 chainId);
error CreateMandate__NoFactory(address factory);
error CreateMandate__NoAgent();
error CreateMandate__GasBudgetFailed();
error CreateMandate__AgentGasFailed();

/**
 * @title CreateMandate
 * @notice Sets up an agent-managed Syndicate on any chain the Syndicate is deployed on (Anvil, Unichain Sepolia,
 * Base Sepolia): the signing account creates a mandate for an agent key, funds it with demo tokens, sends the agent
 * gas money, and (optionally) opens the mandate's first public Syndicate on the mWETH/mUSDC 0.3% demo pool. The
 * signer is the mandate's owner: the only one who can take money out.
 * @dev
 *   AGENT=<agent address> FACTORY=<factory> forge script script/CreateMandate.s.sol --rpc-url <chain> \
 *     --account <keystore> --sender <address> --broadcast        (or --private-key on Anvil)
 * Optional: FUND_USD (default 300000, half mWETH at the pool's price, half mUSDC), OPEN_USD (default 100000; 0
 * skips opening), AGENT_GAS (wei; default 10 ETH on Anvil, 0.01 ETH on testnets; sent only if the agent has less),
 * GAS_BUDGET (wei sent to the mandate to pay its agent back for gas; default 1 ETH on Anvil, 0.002 ETH on testnets),
 * CAN_REBALANCE and CAN_FILL (what the agent may do; both default true).
 * FACTORY defaults to the fresh-Anvil address. Router and hook are read from the factory; the demo tokens are the
 * ones listed in contracts/README.md.
 */
contract CreateMandate is Script {
    using PoolIdLibrary for PoolKey;

    /*//////////////////////////////////////////////////////////////
                            STATE VARIABLES
    //////////////////////////////////////////////////////////////*/

    uint256 private constant ANVIL_CHAIN_ID = 31337;
    uint256 private constant UNICHAIN_SEPOLIA_CHAIN_ID = 1301;
    uint256 private constant BASE_SEPOLIA_CHAIN_ID = 84532;
    address private constant ANVIL_FACTORY = 0xB234c0583a71A59275b28DDd23B90375b4Ca3866;
    uint24 private constant POOL_FEE = 3000;
    int24 private constant TICK_SPACING = 60;
    int24 private constant HALF_WIDTH = 960; // ±10% of the price
    uint256 private constant USDC_UNIT = 1e6;

    MockERC20 private s_weth;
    MockERC20 private s_usdc;
    PoolKey private s_key;
    SyndicateHook private s_hook;

    /*//////////////////////////////////////////////////////////////
                                FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    function run() external {
        address agent = vm.envOr("AGENT", address(0));
        if (agent == address(0)) revert CreateMandate__NoAgent();
        SyndicateAgentFactory factory = SyndicateAgentFactory(vm.envOr("FACTORY", ANVIL_FACTORY));
        if (address(factory).code.length == 0) revert CreateMandate__NoFactory(address(factory));
        uint256 fundUsd = vm.envOr("FUND_USD", uint256(300_000));
        uint256 openUsd = vm.envOr("OPEN_USD", uint256(100_000));
        uint256 agentGas = vm.envOr("AGENT_GAS", block.chainid == ANVIL_CHAIN_ID ? 10 ether : 0.01 ether);
        uint256 gasBudget = vm.envOr("GAS_BUDGET", block.chainid == ANVIL_CHAIN_ID ? 1 ether : 0.002 ether);

        _loadPool(factory);
        PoolKey[] memory pools = new PoolKey[](1);
        pools[0] = s_key;

        vm.startBroadcast();
        (, address owner,) = vm.readCallers();

        if (agent.balance < agentGas) {
            // A plain call, not `transfer`: an agent that is a smart account (e.g. EIP-7702) needs more than 2,300 gas.
            (bool sent,) = payable(agent).call{value: agentGas - agent.balance}("");
            if (!sent) revert CreateMandate__AgentGasFailed();
        }

        SyndicateAgentMandate mandate = factory.createMandate(agent, _limits(), pools);

        // Demo tokens are freely mintable: mint to the owner, then fund the mandate with plain transfers.
        uint256 wethAmount = _usdcToWeth((fundUsd / 2) * USDC_UNIT);
        uint256 usdcAmount = (fundUsd - fundUsd / 2) * USDC_UNIT;
        s_weth.mint(owner, wethAmount);
        s_usdc.mint(owner, usdcAmount);
        s_weth.transfer(address(mandate), wethAmount);
        s_usdc.transfer(address(mandate), usdcAmount);
        if (gasBudget > 0) {
            (bool ok,) = payable(address(mandate)).call{value: gasBudget}("");
            if (!ok) revert CreateMandate__GasBudgetFailed();
        }

        uint256 syndicateId;
        if (openUsd > 0) {
            // Half of each token; the router swaps the rest to the range's mix.
            uint256 w = _usdcToWeth((openUsd / 2) * USDC_UNIT);
            uint256 u = (openUsd - openUsd / 2) * USDC_UNIT;
            bool wethIs0 = Currency.unwrap(s_key.currency0) == address(s_weth);
            (uint128 a0, uint128 a1) = wethIs0 ? (uint128(w), uint128(u)) : (uint128(u), uint128(w));
            int24 tick = _alignedTick();
            syndicateId =
                mandate.openSyndicate(s_key, a0, a1, tick - HALF_WIDTH, tick + HALF_WIDTH, 0, _limits().publicTerms);
        }
        vm.stopBroadcast();

        console2.log("Mandate:", address(mandate));
        console2.log("Owner:", owner);
        console2.log("Agent:", agent);
        if (syndicateId != 0) console2.log("Agent-managed Syndicate:", syndicateId);
    }

    /*//////////////////////////////////////////////////////////////
                            INTERNAL FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /// @dev The demo mWETH/mUSDC 0.3% pool on this chain, with the hook read from the factory's router.
    function _loadPool(SyndicateAgentFactory factory) internal {
        SyndicateRouter router = factory.getRouter();
        s_hook = router.getHook();
        if (block.chainid == ANVIL_CHAIN_ID) {
            s_weth = MockERC20(0x2279B7A0a67DB372996a5FaB50D91eAA73d2eBe6);
            s_usdc = MockERC20(0x8A791620dd6260079BF849Dc5567aDC3F2FdC318);
        } else if (block.chainid == UNICHAIN_SEPOLIA_CHAIN_ID) {
            s_weth = MockERC20(0x96181Af1EB359205A4f40bd557b358013B190E49);
            s_usdc = MockERC20(0x17Fc5887CEcaa0B7E99fF07Da04bDe516A35DD4A);
        } else if (block.chainid == BASE_SEPOLIA_CHAIN_ID) {
            s_weth = MockERC20(0xb819EC67b6e1d06A66F01B692DA707ccC844e45F);
            s_usdc = MockERC20(0x9E3EA28542fD36B062ac768037fFb93708529Ad1);
        } else {
            revert CreateMandate__UnsupportedChain(block.chainid);
        }
        bool wethIs0 = address(s_weth) < address(s_usdc);
        s_key = PoolKey({
            currency0: Currency.wrap(wethIs0 ? address(s_weth) : address(s_usdc)),
            currency1: Currency.wrap(wethIs0 ? address(s_usdc) : address(s_weth)),
            fee: POOL_FEE,
            tickSpacing: TICK_SPACING,
            hooks: IHooks(address(s_hook))
        });
    }

    /*//////////////////////////////////////////////////////////////
                    INTERNAL & PRIVATE VIEW & PURE FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /// @dev The limits the agent can never break: ±240 to ±1,800 ticks; on testnets 5 minutes between rebalances (the
    /// hook's own cooldown there), 2 on Anvil; 6 rebalances a day; 3 open Syndicates; orders paying at least 10% with
    /// at most 30% skin; $100k of its own capital per fill; public terms of 15% and a $1k minimum join.
    function _limits() internal view returns (SyndicateAgentMandate.Limits memory) {
        return SyndicateAgentMandate.Limits({
            canRebalance: vm.envOr("CAN_REBALANCE", true),
            canFillOrders: vm.envOr("CAN_FILL", true),
            minWidthTicks: 480,
            maxWidthTicks: 3_600,
            minRebalanceInterval: block.chainid == ANVIL_CHAIN_ID ? 2 minutes : 5 minutes,
            maxRebalancesPerDay: 6,
            maxOpenSyndicates: 3,
            minOrderCutBps: 1_000,
            skinBps: 3_000,
            maxCapitalPerFill: uint128(_usdcInToken1(100_000 * USDC_UNIT)),
            publicTerms: SyndicateRouter.PublicTerms({
                cutBps: 1_500, minJoinValue: uint128(_usdcInToken1(1_000 * USDC_UNIT))
            })
        });
    }

    /// @dev `usdcAmount` (raw) worth of mWETH (raw), at the pool's block-start price.
    function _usdcToWeth(uint256 usdcAmount) internal view returns (uint256) {
        uint160 sqrtPriceX96 = s_hook.peekSnapshot(s_key.toId()).sqrtPriceX96;
        return Currency.unwrap(s_key.currency0) == address(s_usdc)
            ? PriceMath.token0InToken1(usdcAmount, sqrtPriceX96)
            : PriceMath.token1InToken0(usdcAmount, sqrtPriceX96);
    }

    /// @dev `usdcAmount` (raw) in currency1 units, which is how the contracts express values.
    function _usdcInToken1(uint256 usdcAmount) internal view returns (uint256) {
        return Currency.unwrap(s_key.currency1) == address(s_usdc) ? usdcAmount : _usdcToWeth(usdcAmount);
    }

    /// @dev The pool's current tick, rounded down to the tick spacing.
    function _alignedTick() internal view returns (int24) {
        int24 tick = s_hook.peekSnapshot(s_key.toId()).tick;
        int24 aligned = (tick / TICK_SPACING) * TICK_SPACING;
        return tick < 0 && aligned != tick ? aligned - TICK_SPACING : aligned;
    }
}
