"use client";

import { useQuery } from "@tanstack/react-query";
import { erc20Abi, formatEther, getAbiItem, type Address, type Hex } from "viem";
import { useAccount, useBalance, useChainId, useGasPrice, usePublicClient, useReadContract, useReadContracts } from "wagmi";

import { getDeployment } from "@/config/deployments";
import { syndicateAgentFactoryAbi, syndicateAgentMandateAbi, syndicateRouterAbi } from "@/generated/contracts";
import type { TokenInfo } from "@/hooks/use-market";
import { eventLogs } from "@/lib/indexer";
import { scanLogs } from "@/lib/logs";

/** SyndicateAgentMandate.Action, in order. */
export const MANDATE_ACTIONS = ["open", "fill", "rebalance", "collect", "settle", "claim", "withdraw", "close"] as const;
export type MandateActionKind = (typeof MANDATE_ACTIONS)[number];

/** One action a mandate took, with the note its agent (or owner) wrote. */
export type MandateNote = {
  syndicateId: bigint;
  kind: MandateActionKind;
  caller: Address;
  note: string;
  block: bigint;
  logIndex: number;
  time: number;
  tx: Hex;
};

/**
 * Every mandate the chain's agent factory has created, as a set of lowercase addresses: the managers to show as
 * agents. One read for the whole app (react-query shares it between components).
 */
export function useAgentMandates() {
  const chainId = useChainId();
  const factory = getDeployment(chainId)?.agentFactory;
  const query = useReadContract({
    chainId,
    address: factory,
    abi: syndicateAgentFactoryAbi,
    functionName: "getMandates",
    query: { enabled: Boolean(factory), refetchInterval: 30_000, staleTime: 15_000 },
  });
  const set = new Set((query.data ?? []).map((a) => a.toLowerCase()));
  return { isMandate: (address: string | undefined) => Boolean(address && set.has(address.toLowerCase())), query };
}

/** A mandate's owner, agent, limits and today's rebalances; nothing when `mandate` isn't one. */
export function useMandate(mandate: Address | undefined) {
  const chainId = useChainId();
  const { isMandate } = useAgentMandates();
  const enabled = isMandate(mandate);
  const contract = { chainId, address: mandate, abi: syndicateAgentMandateAbi } as const;
  const reads = useReadContracts({
    contracts: [
      { ...contract, functionName: "getOwner" },
      { ...contract, functionName: "getAgent" },
      { ...contract, functionName: "isPaused" },
      { ...contract, functionName: "getLimits" },
      { ...contract, functionName: "getRebalancesToday" },
      { ...contract, functionName: "getOpenSyndicateCount" },
    ],
    allowFailure: false,
    query: { enabled, refetchInterval: 10_000 },
  });
  if (!enabled || !reads.data) return { isMandate: enabled, data: undefined, isLoading: enabled && reads.isLoading };
  const [owner, agent, paused, limits, [rebalancesUsed, rebalanceCap], openSyndicates] = reads.data;
  return {
    isMandate: true,
    isLoading: false,
    data: { address: mandate!, owner, agent, paused, limits, rebalancesUsed, rebalanceCap, openSyndicates },
  };
}

export type MandateInfo = NonNullable<ReturnType<typeof useMandate>["data"]>;

/** Block timestamps already looked up ("chainId:block" → seconds). */
const blockTimes = new Map<string, number>();

/**
 * Everything a mandate did, newest first, each with its note (MandateAction events). From the indexer when there
 * is one, otherwise scanned from the RPC.
 */
export function useMandateNotes(mandate: Address | undefined) {
  const chainId = useChainId();
  const client = usePublicClient({ chainId });
  const deployment = getDeployment(chainId);
  const { isMandate } = useAgentMandates();
  const enabled = Boolean(client && deployment && isMandate(mandate));

  return useQuery({
    queryKey: ["mandate-notes", chainId, mandate?.toLowerCase()],
    enabled,
    refetchInterval: 6_000,
    queryFn: async (): Promise<MandateNote[]> => {
      if (!client || !deployment || !mandate) throw new Error("not ready");
      const event = getAbiItem({ abi: syndicateAgentMandateAbi, name: "MandateAction" });
      type Log = {
        blockNumber: bigint;
        logIndex: number | null;
        transactionHash: Hex | null;
        timestamp?: bigint;
        args: { syndicateId?: bigint; action?: number; caller?: Address; note?: string };
      };
      const logs = (await eventLogs({
        chainId,
        contract: "SyndicateAgentMandate",
        name: "MandateAction",
        address: mandate.toLowerCase(),
        scan: () =>
          scanLogs({
            key: `${chainId}:mandate:${mandate.toLowerCase()}`,
            chainId,
            fromBlock: deployment.fromBlock,
            latestBlock: () => client.getBlockNumber(),
            fetch: (fromBlock, toBlock) => client.getLogs({ address: mandate, event, fromBlock, toBlock }),
          }),
      })) as unknown as Log[];

      // Indexed events carry their block's time; RPC logs (local Anvil without an indexer) need one getBlock each.
      const times = new Map<bigint, number>();
      for (const l of logs) if (typeof l.timestamp === "bigint") times.set(l.blockNumber, Number(l.timestamp));
      const missing = [...new Set(logs.map((l) => l.blockNumber))].filter((b) => !times.has(b));
      await Promise.all(
        missing.map(async (b) => {
          const key = `${chainId}:${b}`;
          const time = blockTimes.get(key) ?? Number((await client.getBlock({ blockNumber: b })).timestamp);
          blockTimes.set(key, time);
          times.set(b, time);
        }),
      );

      return logs
        .map((l) => ({
          syndicateId: l.args.syndicateId ?? 0n,
          kind: MANDATE_ACTIONS[l.args.action ?? 0] ?? "open",
          caller: (l.args.caller ?? "0x") as Address,
          note: l.args.note ?? "",
          block: l.blockNumber,
          logIndex: l.logIndex ?? 0,
          time: times.get(l.blockNumber) ?? 0,
          tx: (l.transactionHash ?? "0x") as Hex,
        }))
        .sort((a, b) => (a.block === b.block ? b.logIndex - a.logIndex : a.block > b.block ? -1 : 1));
    },
  });
}

/** The mandates the connected wallet owns (the factory's per-owner list), oldest first. */
export function useMyMandates() {
  const chainId = useChainId();
  const { address } = useAccount();
  const factory = getDeployment(chainId)?.agentFactory;
  return useReadContract({
    chainId,
    address: factory,
    abi: syndicateAgentFactoryAbi,
    functionName: "getMandatesOf",
    args: address ? [address] : undefined,
    query: { enabled: Boolean(factory && address), refetchInterval: 10_000 },
  });
}

/**
 * What a mandate holds: its own balance of each token, and what the router owes it (fees, cuts and payouts from
 * closed Syndicates), which `claim` moves into the mandate.
 */
export function useMandateBalances(mandate: Address | undefined, tokens: TokenInfo[]) {
  const chainId = useChainId();
  const router = getDeployment(chainId)?.router;
  const reads = useReadContracts({
    contracts:
      mandate && router
        ? tokens.flatMap((t) => [
            { chainId, address: t.address, abi: erc20Abi, functionName: "balanceOf", args: [mandate] } as const,
            { chainId, address: router, abi: syndicateRouterAbi, functionName: "getClaimable", args: [mandate, t.address] } as const,
          ])
        : [],
    query: { enabled: Boolean(mandate && router && tokens.length), refetchInterval: 5_000 },
  });
  return tokens.map((token, i) => ({
    token,
    balance: (reads.data?.[i * 2]?.result as bigint | undefined) ?? 0n,
    claimable: (reads.data?.[i * 2 + 1]?.result as bigint | undefined) ?? 0n,
  }));
}

/** Gas one agent action can use: a fill or a rebalance with its swap measures 400–900k on Anvil. */
const GAS_PER_ACTION = 1_000_000n;
/** The budget warning fires when what's left pays for fewer than this many actions at today's gas price. */
const ACTIONS_LEFT_WARNING = 20n;

/** How many agent actions the suggested gas budget pays for. */
const SUGGESTED_ACTIONS = 100n;

/**
 * The gas budget to suggest, in native currency as a decimal string: 100 agent actions at the chain's current gas
 * price, rounded up to two significant digits (on the L2 testnets that's well under 0.001 ETH). Undefined until the
 * gas price is known.
 */
export function useSuggestedGasBudget(): string | undefined {
  const chainId = useChainId();
  const gasPrice = useGasPrice({ chainId, query: { refetchInterval: 60_000 } });
  if (gasPrice.data === undefined) return undefined;
  const wei = gasPrice.data * GAS_PER_ACTION * SUGGESTED_ACTIONS;
  if (wei === 0n) return "0.0001";
  const digits = wei.toString().length;
  const step = digits > 2 ? 10n ** BigInt(digits - 2) : 1n;
  return formatEther(((wei + step - 1n) / step) * step);
}

/**
 * An address's native balance (a mandate's gas budget, an agent key's gas), refreshed every few seconds. `isLow`
 * when it pays for fewer than 20 agent actions at the chain's current gas price, so the warning means the same on
 * Anvil (about 1 gwei) as on an L2 testnet (a tiny fraction of that).
 */
export function useGasBalance(address: Address | undefined) {
  const chainId = useChainId();
  const balance = useBalance({ chainId, address, query: { enabled: Boolean(address), refetchInterval: 8_000 } });
  const gasPrice = useGasPrice({ chainId, query: { enabled: Boolean(address), refetchInterval: 30_000 } });
  const low = gasPrice.data !== undefined ? gasPrice.data * GAS_PER_ACTION * ACTIONS_LEFT_WARNING : undefined;
  const actionsLeft = gasPrice.data && balance.data ? balance.data.value / (gasPrice.data * GAS_PER_ACTION) : undefined;
  return { balance: balance.data, actionsLeft, isLow: balance.data !== undefined && low !== undefined && balance.data.value < low };
}
