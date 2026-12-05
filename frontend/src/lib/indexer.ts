import { foundry } from "wagmi/chains";

import { env } from "@/config/env";

/**
 * Reads events from the Syndicate indexer (indexer/, a Ponder app) instead of scanning the RPC.
 *
 * On testnets, scanning event logs from the deployment block through the browser's RPC hits range limits and
 * pruned history; the indexer has every event already. On Anvil it scans the RPC, unless an indexer runs in local
 * mode (NEXT_PUBLIC_ANVIL_INDEXER_URL).
 */
export function indexerFor(chainId: number): string | undefined {
  if (chainId === foundry.id) return env.anvilIndexerUrl;
  return env.indexerUrl;
}

/** Turns the indexer's {"$bigint": "123"} values back into bigints. */
function revive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(revive);
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    if (typeof o.$bigint === "string" && Object.keys(o).length === 1) return BigInt(o.$bigint);
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, revive(v)]));
  }
  return value;
}

type IndexedLog = { blockNumber: bigint; logIndex: number; timestamp: bigint; transactionHash: `0x${string}`; args: unknown };

async function fetchIndexed(
  base: string,
  chainId: number,
  contract: string,
  name: string,
  syndicateId?: bigint,
  address?: string,
): Promise<IndexedLog[]> {
  const q = new URLSearchParams({ chainId: String(chainId), contract, name });
  if (syndicateId !== undefined) q.set("syndicateId", syndicateId.toString());
  if (address !== undefined) q.set("address", address);
  const res = await fetch(`${base.replace(/\/$/, "")}/logs?${q}`);
  if (!res.ok) throw new Error(`Indexer request failed (${res.status})`);
  const rows = (await res.json()) as { blockNumber: string; logIndex: number; timestamp: string; transactionHash: `0x${string}`; args: unknown }[];
  return rows.map((r) => ({
    blockNumber: BigInt(r.blockNumber),
    logIndex: r.logIndex,
    timestamp: BigInt(r.timestamp),
    transactionHash: r.transactionHash,
    args: revive(r.args),
  }));
}

/**
 * The events of `contract`'s `name` (optionally for one Syndicate): from the indexer when there is one,
 * otherwise from `scan` (the RPC). Indexed events carry the same `blockNumber` and decoded `args` as the
 * RPC's logs, which is all the app reads from them.
 */
export async function eventLogs<T>(opts: {
  chainId: number;
  contract: "SyndicateRouter" | "SyndicateOrderBook" | "PoolManager" | "SyndicateAgentFactory" | "SyndicateAgentMandate";
  name: string;
  syndicateId?: bigint;
  /** Only events emitted by this contract, e.g. one mandate's. */
  address?: string;
  scan: () => Promise<T[]>;
}): Promise<T[]> {
  const base = indexerFor(opts.chainId);
  if (!base) return opts.scan();
  return (await fetchIndexed(base, opts.chainId, opts.contract, opts.name, opts.syndicateId, opts.address)) as unknown as T[];
}
