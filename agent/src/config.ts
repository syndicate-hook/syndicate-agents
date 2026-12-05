import { readFileSync } from "node:fs";
import { getAddress, isAddress, type Address, type Hex } from "viem";

/** Everything the agent needs, from the environment (see .env.example). */
export type Config = {
  rpcUrl: string;
  agentKey: Hex;
  mandate: Address;
  /** Uniswap v4 StateView and V4Quoter; from contracts/script/config/uniswap-v4.json on the testnets. */
  stateView?: Address;
  quoter?: Address;
  decider: "claude" | "rules";
  model: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  intervalSeconds: number;
  /** Slippage tolerance on the liquidity floor (`minLiquidity`) of rebalances and fills. */
  slippageBps: number;
  /** Rebalances whose quoted swap costs more than this share of the position are dropped. */
  maxRebalanceCostBps: number;
  /** Collect fees once they are at least this share of the position. */
  minCollectBps: number;
  /** A range is "drifting" when the price is within this share of its width from an edge. */
  edgeBps: number;
  /** Width of the ranges the agent opens when filling orders. */
  fillWidthTicks: number;
  once: boolean;
  dryRun: boolean;
};

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}: copy .env.example to .env and fill it in.`);
  return value;
}

function address(name: string, value: string): Address {
  if (!isAddress(value)) throw new Error(`${name} is not an address: ${value}`);
  return getAddress(value);
}

function optionalAddress(name: string): Address | undefined {
  const value = process.env[name];
  return value ? address(name, value) : undefined;
}

function num(name: string, fallback: number): number {
  const value = process.env[name];
  if (!value) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${name} must be a non-negative number: ${value}`);
  return n;
}

export function loadConfig(argv: string[]): Config {
  const rpcUrl = required("RPC_URL");
  if (!/^(https?|wss?):\/\//.test(rpcUrl)) throw new Error(`RPC_URL must be an http(s) or ws(s) URL: ${rpcUrl}`);
  const agentKey = required("AGENT_PRIVATE_KEY");
  if (!/^0x[0-9a-fA-F]{64}$/.test(agentKey)) throw new Error("AGENT_PRIVATE_KEY must be a 32-byte hex key");

  const decider = (process.env.DECIDER ?? "claude") as Config["decider"];
  if (decider !== "claude" && decider !== "rules") throw new Error(`DECIDER must be claude or rules: ${decider}`);
  const effort = (process.env.CLAUDE_EFFORT ?? "low") as Config["effort"];

  return {
    rpcUrl,
    agentKey: agentKey as Hex,
    mandate: address("MANDATE", required("MANDATE")),
    stateView: optionalAddress("STATE_VIEW"),
    quoter: optionalAddress("QUOTER"),
    decider,
    model: process.env.CLAUDE_MODEL ?? "claude-opus-5-5",
    effort,
    intervalSeconds: num("INTERVAL_SECONDS", 30),
    slippageBps: num("SLIPPAGE_BPS", 300),
    maxRebalanceCostBps: num("MAX_REBALANCE_COST_BPS", 100),
    minCollectBps: num("MIN_COLLECT_BPS", 5),
    edgeBps: num("EDGE_BPS", 1_000),
    fillWidthTicks: num("FILL_WIDTH_TICKS", 1_920),
    once: argv.includes("--once"),
    dryRun: argv.includes("--dry-run"),
  };
}

/** Uniswap's official v4 lens addresses per testnet, shared with the contracts' deploy scripts. */
export function uniswapLenses(chainId: number): { stateView: Address; quoter: Address } | undefined {
  const path = new URL("../../contracts/script/config/uniswap-v4.json", import.meta.url);
  const json = JSON.parse(readFileSync(path, "utf8")) as Record<string, { StateView?: string; Quoter?: string }>;
  const entry = json[String(chainId)];
  if (!entry?.StateView || !entry.Quoter) return undefined;
  return { stateView: getAddress(entry.StateView), quoter: getAddress(entry.Quoter) };
}
