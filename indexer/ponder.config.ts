import { createConfig, factory } from "ponder";
import { getAbiItem } from "viem";

import { syndicateAgentFactoryAbi, syndicateAgentMandateAbi } from "./abis/agents";
import { poolManagerAbi, syndicateOrderBookAbi, syndicateRouterAbi } from "./abis/syndicate";
import { ANVIL, DEPLOYMENTS } from "./src/deployments";

/**
 * One or more RPC URLs per chain, comma-separated. Ponder spreads requests across them, so pairing a provider
 * key (fast, but rate- and range-limited on free plans) with the chain's public RPC shares the load.
 */
function rpcs(value: string | undefined, fallback: string): string[] {
  const list = (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length ? list : [fallback];
}

const { unichainSepolia: uni, baseSepolia: base } = DEPLOYMENTS;

/**
 * Seconds of recent history Ponder treats as reorg-able. Ponder finds its "finalized" block with a binary search
 * that can probe blocks from the chain's start, which pruned public RPCs can't serve. 0 skips that search and
 * treats the latest block as final: fine on these L2 testnets (one sequencer, reorgs are very rare). With an
 * archive RPC (Alchemy, Infura), set PONDER_REORG_WINDOW=180 (Ponder's default) for full reorg safety.
 */
const reorgWindow = Number(process.env.PONDER_REORG_WINDOW ?? 0);

/**
 * Which chains to follow, from PONDER_CHAINS (set it in .env.local):
 *  - "testnets" (default): Unichain Sepolia and Base Sepolia, the live deployment.
 *  - "anvil": a local Anvil only (PONDER_RPC_URL_31337, default http://127.0.0.1:8545), to test the whole stack
 *    before anything is deployed. Addresses are the fresh-Anvil defaults in src/deployments.ts (the agent factory's
 *    can be overridden with PONDER_ANVIL_AGENT_FACTORY).
 */
const chainsMode = process.env.PONDER_CHAINS ?? "testnets";
if (chainsMode !== "testnets" && chainsMode !== "anvil") {
  throw new Error(`PONDER_CHAINS must be "testnets" or "anvil", not "${chainsMode}"`);
}
const anvilRpc = chainsMode === "anvil" ? (process.env.PONDER_RPC_URL_31337 ?? "http://127.0.0.1:8545") : undefined;
const anvil = {
  ...ANVIL,
  agentFactory: (process.env.PONDER_ANVIL_AGENT_FACTORY ?? ANVIL.agentFactory) as `0x${string}`,
};

/** Every mandate the agent factory on `deployment`'s chain has created, found from its MandateCreated events. */
function mandates(deployment: { agentFactory: `0x${string}`; agentStartBlock: number }) {
  return {
    address: factory({
      address: deployment.agentFactory,
      event: getAbiItem({ abi: syndicateAgentFactoryAbi, name: "MandateCreated" }),
      parameter: "mandate",
    }),
    startBlock: deployment.agentStartBlock,
  };
}

type Followed = {
  router: `0x${string}`;
  orderBook: `0x${string}`;
  poolManager: `0x${string}`;
  startBlock: number;
  agentFactory: `0x${string}`;
  agentStartBlock: number;
};

/** The contracts to follow on one chain. */
function contractsOn(d: Followed) {
  return {
    router: { address: d.router, startBlock: d.startBlock },
    orderBook: { address: d.orderBook, startBlock: d.startBlock },
    poolManager: { address: d.poolManager, startBlock: d.startBlock },
    agentFactory: { address: d.agentFactory, startBlock: d.agentStartBlock },
    mandates: mandates(d),
  };
}

const local = anvilRpc ? contractsOn(anvil) : undefined;
const u = contractsOn(uni);
const b = contractsOn(base);

/**
 * Per contract, its address on each followed chain: Anvil alone in local mode, both testnets otherwise. Typed as
 * all three so Ponder's types cover every chain; at runtime only the followed chains are present.
 */
function on<K extends keyof typeof u>(key: K) {
  return (local ? { anvil: local[key] } : { unichainSepolia: u[key], baseSepolia: b[key] }) as unknown as Record<
    "anvil" | "unichainSepolia" | "baseSepolia",
    (typeof u)[K]
  >;
}

export default createConfig({
  chains: (anvilRpc
    ? {
        // Anvil resets: never reuse cached RPC data (Ponder's Foundry guide).
        anvil: { id: anvil.chainId, rpc: anvilRpc, cacheRpcRequests: false, reorgWindow: 0 },
      }
    : {
        unichainSepolia: {
          id: uni.chainId,
          rpc: rpcs(process.env.PONDER_RPC_URL_1301, "https://sepolia.unichain.org"),
          reorgWindow,
        },
        baseSepolia: {
          id: base.chainId,
          rpc: rpcs(process.env.PONDER_RPC_URL_84532, "https://base-sepolia-rpc.publicnode.com"),
          reorgWindow,
        },
      }) as unknown as Record<"anvil" | "unichainSepolia" | "baseSepolia", { id: number; rpc: string | string[]; reorgWindow: number }>,
  contracts: {
    SyndicateRouter: { abi: syndicateRouterAbi, chain: on("router") },
    SyndicateOrderBook: { abi: syndicateOrderBookAbi, chain: on("orderBook") },
    // Every pool initialized on Uniswap's PoolManager; the handler keeps only those using the Syndicate hook.
    PoolManager: { abi: poolManagerAbi, chain: on("poolManager") },
    // Agent-managed Syndicates: the factory, and every mandate it creates (Ponder's factory pattern).
    SyndicateAgentFactory: { abi: syndicateAgentFactoryAbi, chain: on("agentFactory") },
    SyndicateAgentMandate: { abi: syndicateAgentMandateAbi, chain: on("mandates") },
  },
});
