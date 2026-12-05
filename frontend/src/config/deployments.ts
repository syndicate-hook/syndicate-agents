import type { Address } from "viem";

import { env } from "@/config/env";
import type { PoolKey } from "@/lib/uniswap";
import { foundry } from "wagmi/chains";

/** One chain's Syndicate deployment and its demo pool. */
export type Deployment = {
  poolManager: Address;
  swapRouter: Address; // Uniswap's PoolSwapTest, used by the Swap page
  hook: Address;
  router: Address;
  orderBook: Address;
  /** The demo pool's tokens. Which one is currency0 depends on the addresses; read it from the pool key. */
  weth: Address;
  usdc: Address;
  /** The demo pool's fee (pips) and tick spacing. */
  poolFee: number;
  tickSpacing: number;
  /**
   * Uniswap's StateView (read-only lens) for pool depth charts. Set on chains where Uniswap deploys it
   * (Unichain Sepolia 0xc199F1072a74D4e905ABa1A84d9a45E2546B6222, Base Sepolia 0x571291b572ed32ce6751a2Cb2486EbEe8DEfB9B4,
   * see contracts/script/config/uniswap-v4.json). On Anvil it's absent and the app reads storage directly.
   */
  stateView?: Address;
  /** Block the deployment started at, so event queries don't scan the whole chain. */
  fromBlock: bigint;
  /**
   * SyndicateAgentFactory (contracts/script/DeployAgents.s.sol), on chains where agent-managed Syndicates are
   * deployed. Managers it created are shown as agents. Absent: every manager is shown as a person.
   */
  agentFactory?: Address;
  /**
   * The key of Syndicate's agent service (agent/ in service mode). Every mandate created in the app hires it; it
   * runs every mandate whose agent is this address. Absent: the app can't create mandates on this chain.
   */
  agentService?: Address;
};

/**
 * Deployments per chain id. Anvil addresses come from `forge script script/DeploySyndicate.s.sol` on a fresh
 * Anvil with the default account (deterministic, so they're the same on every fresh deploy).
 * Testnet entries are added after the real deployment.
 */
export const deployments: Partial<Record<number, Deployment>> = {
  [foundry.id]: {
    poolManager: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
    swapRouter: "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0",
    hook: "0x39Ee1EeaA3Bb4B25A4251929EACb2382298f4f80",
    router: "0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9",
    orderBook: "0x5FC8d32690cc91D4c39d9d3abcBD16989F875707",
    weth: "0x2279B7A0a67DB372996a5FaB50D91eAA73d2eBe6",
    usdc: "0x8A791620dd6260079BF849Dc5567aDC3F2FdC318",
    poolFee: 3000,
    tickSpacing: 60,
    fromBlock: 0n,
    // DeployAgents deploys through CREATE2, so this is the same on every fresh Anvil.
    agentFactory: "0xB234c0583a71A59275b28DDd23B90375b4Ca3866",
    // Anvil mnemonic index 10: the key SeedAgents gives the agent (a public test key).
    agentService: "0xBcd4042DE499D14e55001CcbB24a551F3b954096",
  },
  // Unichain Sepolia: contracts/broadcast/DeploySyndicate.s.sol/1301/run-latest.json (deployed 2026-12-01).
  1301: {
    poolManager: "0x00B036B58a818B1BC34d502D3fE730Db729e62AC",
    swapRouter: "0x9140a78c1A137c7fF1c151EC8231272aF78a99A4",
    hook: "0xbd1849333006a7c45315C181A8e0935fCA674f80",
    router: "0xc97FE5b087f87f861C1c4406BE3BDEdB3A253084",
    orderBook: "0x452A5709ed3dDDABfE0e0393f0ab5476e5f3105D",
    weth: "0x96181Af1EB359205A4f40bd557b358013B190E49",
    usdc: "0x17Fc5887CEcaa0B7E99fF07Da04bDe516A35DD4A",
    poolFee: 3000,
    tickSpacing: 60,
    stateView: "0xc199F1072a74D4e905ABa1A84d9a45E2546B6222",
    fromBlock: 69243405n,
    // contracts/broadcast/DeployAgents.s.sol/1301/run-latest.json (block 69644234).
    agentFactory: "0x1d530e0EF3c2847C03a4219cfa84307eC772F73B",
    // Syndicate's agent service key (agent/ on Railway, rules decider). Deployed 2026-12-06 with DeployAgents.s.sol.
    agentService: "0xDBCD552d844B562fe890eB90Ef712BAc6cBD8E42",
  },
  // Base Sepolia: contracts/broadcast/DeploySyndicate.s.sol/84532/run-latest.json (deployed 2026-12-01).
  84532: {
    poolManager: "0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408",
    swapRouter: "0x8B5bcC363ddE2614281aD875bad385E0A785D3B9",
    hook: "0xFD2C0cD443A4B2cA2A2f9bB29f5f7939DD61Cf80",
    router: "0x69e3432F8B68D60126584DBf3a3B8e7b717cc32e",
    orderBook: "0xc7fa076d744D3C98B27c0Ca0998dD506Db0B3d61",
    weth: "0xb819EC67b6e1d06A66F01B692DA707ccC844e45F",
    usdc: "0x9E3EA28542fD36B062ac768037fFb93708529Ad1",
    poolFee: 3000,
    tickSpacing: 60,
    stateView: "0x571291b572ed32ce6751a2Cb2486EbEe8DEfB9B4",
    fromBlock: 65870639n,
    // contracts/broadcast/DeployAgents.s.sol/84532/run-latest.json (block 67874441).
    agentFactory: "0xc7c44e3Fe8f739a70CccAF79F36b07522fc63CE6",
    // Syndicate's agent service key (agent/ on Railway, rules decider). Deployed 2026-12-06 with DeployAgents.s.sol.
    agentService: "0xDBCD552d844B562fe890eB90Ef712BAc6cBD8E42",
  },
};


/** The demo pool's key: tokens sorted by address, as Uniswap v4 requires. */
export function demoPoolKey(d: Deployment): PoolKey {
  const wethIs0 = d.weth.toLowerCase() < d.usdc.toLowerCase();
  return {
    currency0: wethIs0 ? d.weth : d.usdc,
    currency1: wethIs0 ? d.usdc : d.weth,
    fee: d.poolFee,
    tickSpacing: d.tickSpacing,
    hooks: d.hook,
  };
}

export function getDeployment(chainId: number | undefined): Deployment | undefined {
  if (chainId === undefined) return undefined;
  // The local chain only exists when it's enabled (development); production builds never use it.
  if (chainId === foundry.id && !env.localChainEnabled) return undefined;
  return deployments[chainId];
}
