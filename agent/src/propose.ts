import { formatUnits, type Address } from "viem";

import { quoterAbi } from "./abis.js";
import type { Clients } from "./chain.js";
import type { Config } from "./config.js";
import {
  amountsForLiquidity,
  bps,
  centredRange,
  clampWidth,
  token1Share,
  toUnits,
  valuePerLiquidity,
} from "./math.js";
import type { Observation, OrderView, PoolState, SyndicateView } from "./observe.js";

/** One action the agent may take this cycle. Every candidate already fits the mandate's limits (A3, A4). */
export type Candidate = { id: string; priority: number; summary: string; note: string } & (
  | { kind: "rebalance"; syndicateId: bigint; lower: number; upper: number; minLiquidity: bigint }
  | {
      kind: "fill";
      orderId: bigint;
      version: number;
      amount0: bigint;
      amount1: bigint;
      lower: number;
      upper: number;
      minLiquidity: bigint;
    }
  | { kind: "collect"; syndicateId: bigint }
  | { kind: "claim"; currencies: Address[] }
);

export type Proposal = {
  candidates: Candidate[];
  /** Things the agent looked at and ruled out, with the reason: context for the decision and the log. */
  skipped: string[];
};

/** Human amount of a token1 raw value (float) for notes, e.g. "12,450 mUSDC". */
export function money(value: number, pool: PoolState): string {
  const human = Number(formatUnits(toUnits(value), pool.token1.decimals));
  const digits = human >= 100 ? 0 : 2;
  return `${human.toLocaleString("en-US", { maximumFractionDigits: digits })} ${pool.token1.symbol}`;
}

/**
 * A range as prices people read, e.g. "2,282–2,764 mUSDC/mWETH": the pricier token quoted in the other, so a
 * mWETH/mUSDC pool reads in dollars whichever token sorts first.
 */
export function priceRange(pool: PoolState, lower: number, upper: number): string {
  const scale = 10 ** (pool.token0.decimals - pool.token1.decimals);
  const p = (tick: number) => Math.pow(1.0001, tick) * scale; // token1 per token0, human units
  let [a, b] = [p(lower), p(upper)];
  let label = `${pool.token1.symbol}/${pool.token0.symbol}`;
  if (a < 1) {
    [a, b] = [1 / b, 1 / a];
    label = `${pool.token0.symbol}/${pool.token1.symbol}`;
  }
  const fmt = (x: number) => x.toLocaleString("en-US", { maximumFractionDigits: x >= 100 ? 0 : 4 });
  return `${fmt(a)}–${fmt(b)} ${label}`;
}

const pct = (b: number): string => `${(b / 100).toFixed(b < 100 ? 2 : 1)}%`;

export async function propose(clients: Clients, config: Config, obs: Observation, quoter: Address): Promise<Proposal> {
  const candidates: Candidate[] = [];
  const skipped: string[] = [];
  if (obs.paused) return { candidates, skipped: ["The owner has paused the agent."] };

  for (const s of obs.syndicates) {
    await proposeRebalances(clients, config, obs, quoter, s, candidates, skipped);
    proposeCollect(config, s, candidates);
  }
  proposeFills(config, obs, candidates, skipped);
  proposeClaim(obs, candidates);

  candidates.sort((a, b) => b.priority - a.priority);
  return { candidates, skipped };
}

async function proposeRebalances(
  clients: Clients,
  config: Config,
  obs: Observation,
  quoter: Address,
  s: SyndicateView,
  out: Candidate[],
  skipped: string[],
) {
  const drifting = s.inRange && s.edgeDistance < config.edgeBps / 10_000;
  if (s.inRange && !drifting) return;

  const where = s.inRange
    ? `price is ${pct(s.edgeDistance * 10_000)} of the range's width from its edge`
    : `the price has left the range ${priceRange(s.pool, s.lower, s.upper)} and it earns no fees`;
  if (!obs.limits.canRebalance) {
    skipped.push(`Syndicate ${s.id}: ${where}, but the owner hasn't allowed the agent to rebalance.`);
    return;
  }
  if (obs.now < s.rebalanceReadyAt) {
    skipped.push(`Syndicate ${s.id}: ${where}, but its cooldown runs ${s.rebalanceReadyAt - obs.now}s more.`);
    return;
  }
  if (obs.rebalancesUsed >= obs.rebalanceCap) {
    skipped.push(`Syndicate ${s.id}: ${where}, but today's ${obs.rebalanceCap} agent rebalances are used up.`);
    return;
  }

  const { minWidthTicks, maxWidthTicks } = obs.limits;
  const spacing = s.pool.key.tickSpacing;
  const width = s.upper - s.lower;
  const widths = new Map<string, number>([["recentre", clampWidth(width, minWidthTicks, maxWidthTicks, spacing)]]);
  if (!s.inRange) widths.set("widen", clampWidth(width * 1.5, minWidthTicks, maxWidthTicks, spacing));

  const seen = new Set<number>();
  for (const [label, w] of widths) {
    if (seen.has(w)) continue;
    seen.add(w);
    const { lower, upper } = centredRange(s.pool.tick, w, spacing);
    const cost = await quoteRebalanceCost(clients, quoter, s, lower, upper);
    const costBps = bps(cost, s.value);
    if (costBps > config.maxRebalanceCostBps) {
      skipped.push(
        `Syndicate ${s.id}: a ${label} to ${priceRange(s.pool, lower, upper)} would cost ${pct(costBps)} in its swap (Uniswap V4Quoter), over the ${pct(config.maxRebalanceCostBps)} budget.`,
      );
      continue;
    }
    const minLiquidity = toUnits(
      ((s.value - cost) / valuePerLiquidity(s.pool.sp, lower, upper)) * (1 - config.slippageBps / 10_000),
    );
    out.push({
      id: `rebalance-${s.id}-${label}`,
      kind: "rebalance",
      priority: s.inRange ? 40 : 100,
      summary:
        `${label === "widen" ? "Widen and recentre" : "Recentre"} Syndicate ${s.id} (${money(s.value, s.pool)}) to ${priceRange(s.pool, lower, upper)} (${w} ticks): ${where}. ` +
        `Swap cost quoted by Uniswap V4Quoter: ${money(cost, s.pool)} (${pct(costBps)}). Rebalances used today: ${obs.rebalancesUsed}/${obs.rebalanceCap}.`,
      note: `${s.inRange ? "Price near the range's edge" : `Price left ${priceRange(s.pool, s.lower, s.upper)}`}; ${label === "widen" ? "widened and recentred" : "recentred"} to ${priceRange(s.pool, lower, upper)}. Swap cost ${pct(costBps)} (Uniswap V4Quoter). Rebalance ${obs.rebalancesUsed + 1}/${obs.rebalanceCap} today.`,
      syndicateId: s.id,
      lower,
      upper,
      minLiquidity,
    });
  }
}

/**
 * What moving to [lower, upper] costs in the swap to the new range's token mix: the swap's value at the mid price
 * minus what Uniswap's V4Quoter says it returns (pool fee plus price impact), in token1 raw units.
 */
async function quoteRebalanceCost(
  { publicClient }: Clients,
  quoter: Address,
  s: SyndicateView,
  lower: number,
  upper: number,
): Promise<number> {
  const { amount0, amount1 } = amountsForLiquidity(Number(s.liquidity), s.pool.sp, s.lower, s.upper);
  const price = s.pool.sp * s.pool.sp; // token1 per token0, raw
  const wanted1 = token1Share(s.pool.sp, lower, upper) * s.value;
  const zeroForOne = amount1 < wanted1;
  const amountIn = zeroForOne ? (wanted1 - amount1) / price : amount1 - wanted1;
  const valueIn = zeroForOne ? amountIn * price : amountIn;
  if (valueIn < s.value * 1e-6 || amountIn < 1) return 0;

  const { result } = await publicClient.simulateContract({
    address: quoter,
    abi: quoterAbi,
    functionName: "quoteExactInputSingle",
    args: [{ poolKey: s.pool.key, zeroForOne, exactAmount: toUnits(amountIn), hookData: "0x" }],
  });
  const out = Number(result[0]);
  const valueOut = zeroForOne ? out : out * price;
  return Math.max(0, valueIn - valueOut);
}

function proposeCollect(config: Config, s: SyndicateView, out: Candidate[]) {
  if (s.pendingValue <= 0) return;
  const share = bps(s.pendingValue, s.value);
  if (share < config.minCollectBps) return;
  out.push({
    id: `collect-${s.id}`,
    kind: "collect",
    priority: 20,
    summary: `Collect Syndicate ${s.id}'s fees: ${money(s.pendingValue, s.pool)} waiting in the pool (${pct(share)} of the position, above the ${pct(config.minCollectBps)} minimum worth the gas).`,
    note: `Collected ${money(s.pendingValue, s.pool)} of fees (${pct(share)} of the position), enough to be worth the gas.`,
    syndicateId: s.id,
  });
}

function proposeFills(config: Config, obs: Observation, out: Candidate[], skipped: string[]) {
  const { limits } = obs;
  if (!limits.canFillOrders) {
    if (obs.orders.length > 0) skipped.push(`${obs.orders.length} open order(s): the owner hasn't allowed the agent to fill orders.`);
    return;
  }
  for (const o of obs.orders) {
    const reason = fillRefusal(obs, o);
    if (reason) {
      skipped.push(`Order ${o.id} (${money(o.escrowValue, o.pool)}, ${pct(o.cutBps)} fee): ${reason}.`);
      continue;
    }
    const cap = Number(limits.maxCapitalPerFill) * 0.95;
    const minimum = Number(o.minManagerValue) * 1.02;
    if (minimum > cap) {
      skipped.push(`Order ${o.id}: it needs at least ${money(minimum, o.pool)} of manager capital, over the mandate's per-fill limit.`);
      continue;
    }
    const capital = Math.min(cap, Math.max(Number(o.minManagerValue) * 1.1, o.escrowValue * 2));
    const price = o.pool.sp * o.pool.sp;
    const amount0 = toUnits(capital / 2 / price);
    const amount1 = toUnits(capital / 2);
    const have0 = obs.balances.get(o.pool.token0.address) ?? 0n;
    const have1 = obs.balances.get(o.pool.token1.address) ?? 0n;
    if (have0 < amount0 || have1 < amount1) {
      skipped.push(`Order ${o.id}: the mandate doesn't hold the ${money(capital, o.pool)} this fill needs.`);
      continue;
    }

    const spacing = o.pool.key.tickSpacing;
    const width = clampWidth(config.fillWidthTicks, limits.minWidthTicks, limits.maxWidthTicks, spacing);
    const { lower, upper } = centredRange(o.pool.tick, width, spacing);
    const minLiquidity = toUnits(
      (capital / valuePerLiquidity(o.pool.sp, lower, upper)) * (1 - config.slippageBps / 10_000),
    );
    out.push({
      id: `fill-${o.id}`,
      kind: "fill",
      priority: 60 + o.cutBps / 1_000,
      summary:
        `Fill order ${o.id}: a passive LP escrows ${money(o.escrowValue, o.pool)} and pays a ${pct(o.cutBps)} fee (mandate minimum ${pct(limits.minOrderCutBps)}), asks for ${pct(o.minSkinBps)} skin (mandate keeps ${pct(limits.skinBps)}). ` +
        `Opens a new Syndicate with ${money(capital, o.pool)} of the mandate's capital over ${priceRange(o.pool, lower, upper)} (${width} ticks). Open Syndicates: ${obs.openSyndicates}/${limits.maxOpenSyndicates}.`,
      note: `Filled order ${o.id}: ${pct(o.cutBps)} fee, ${pct(o.minSkinBps)} skin asked (we keep ${pct(limits.skinBps)}). Put in ${money(capital, o.pool)} over ${priceRange(o.pool, lower, upper)}.`,
      orderId: o.id,
      version: o.version,
      amount0,
      amount1,
      lower,
      upper,
      minLiquidity,
    });
  }
}

/** Why the mandate's limits rule an order out, or undefined if they don't (A4). */
function fillRefusal(obs: Observation, o: OrderView): string | undefined {
  const { limits } = obs;
  if (!o.allowedPool) return "its pool isn't on the mandate's allowlist";
  if (o.cutBps < limits.minOrderCutBps) return `its fee is below the mandate's ${pct(limits.minOrderCutBps)} minimum`;
  if (o.minSkinBps > limits.skinBps) return `it asks for ${pct(o.minSkinBps)} skin, more than the mandate's fixed ${pct(limits.skinBps)}`;
  if (obs.openSyndicates >= limits.maxOpenSyndicates)
    return `the mandate already runs ${obs.openSyndicates}/${limits.maxOpenSyndicates} Syndicates`;
  return undefined;
}

function proposeClaim(obs: Observation, out: Candidate[]) {
  const currencies = [...obs.claimable].filter(([, amount]) => amount > 0n).map(([address]) => address);
  if (currencies.length === 0) return;
  const parts = currencies.map((address) => {
    const t = obs.tokens.get(address);
    const amount = obs.claimable.get(address) ?? 0n;
    return t ? `${Number(formatUnits(amount, t.decimals)).toLocaleString("en-US", { maximumFractionDigits: 4 })} ${t.symbol}` : `${amount}`;
  });
  out.push({
    id: "claim",
    kind: "claim",
    priority: 10,
    summary: `Claim ${parts.join(" and ")} the router owes the mandate (fees and cuts), into the mandate where it can fund the next fill.`,
    note: `Claimed ${parts.join(" and ")} of fees and cuts into the mandate.`,
    currencies,
  });
}
