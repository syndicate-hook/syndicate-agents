import { pad, toHex, type Address, type Hex } from "viem";

import { erc20Abi, hookAbi, mandateAbi, orderBookAbi, routerAbi, stateViewAbi } from "./abis.js";
import { poolIdOf, type Clients, type PoolKey } from "./chain.js";
import { amountsForLiquidity, pendingFees, sqrtFromX96, valueInToken1 } from "./math.js";

export type Token = { address: Address; symbol: string; decimals: number };

/** A pool's live state, read through Uniswap v4's StateView. */
export type PoolState = {
  poolId: Hex;
  key: PoolKey;
  sqrtPriceX96: bigint;
  /** sqrt price, raw units (float). */
  sp: number;
  tick: number;
  token0: Token;
  token1: Token;
};

export type Limits = {
  /** What the owner hired the agent to do (collecting and claiming are always allowed). */
  canRebalance: boolean;
  canFillOrders: boolean;
  minWidthTicks: number;
  maxWidthTicks: number;
  minRebalanceInterval: number;
  maxRebalancesPerDay: number;
  maxOpenSyndicates: number;
  minOrderCutBps: number;
  skinBps: number;
  maxCapitalPerFill: bigint;
  publicTerms: { cutBps: number; minJoinValue: bigint };
};

export type SyndicateView = {
  id: bigint;
  pool: PoolState;
  lower: number;
  upper: number;
  liquidity: bigint;
  /** Position value in token1 raw units (float), at the live price. */
  value: number;
  inRange: boolean;
  /** Distance from the price to the nearest edge, as a share of the width (negative when out of range). */
  edgeDistance: number;
  pending0: bigint;
  pending1: bigint;
  pendingValue: number;
  followerJoins: number;
  /** Earliest time the agent's own cooldown and the hook's cooldown both allow a rebalance. */
  rebalanceReadyAt: number;
};

export type OrderView = {
  id: bigint;
  version: number;
  owner: Address;
  pool: PoolState;
  deposit0: boolean;
  amount: bigint;
  cutBps: number;
  minSkinBps: number;
  minManagerValue: bigint;
  /** Escrow value in token1 raw units (float). */
  escrowValue: number;
  allowedPool: boolean;
};

export type Observation = {
  now: number;
  mandate: Address;
  agent: Address;
  paused: boolean;
  limits: Limits;
  openSyndicates: number;
  rebalancesUsed: number;
  rebalanceCap: number;
  /** Tokens the mandate holds, and what the router owes it (claimable), keyed by token address. */
  balances: Map<Address, bigint>;
  claimable: Map<Address, bigint>;
  tokens: Map<Address, Token>;
  syndicates: SyndicateView[];
  orders: OrderView[];
};

/** Reads everything the agent decides from. Independent reads run in parallel. */
export async function observe(
  { publicClient }: Clients,
  mandate: Address,
  stateView: Address,
): Promise<Observation> {
  const read = publicClient.readContract;
  const [router, orderBook, limits, ids, openCount, today, paused, agent, allowed, block] = await Promise.all([
    read({ address: mandate, abi: mandateAbi, functionName: "getRouter" }),
    read({ address: mandate, abi: mandateAbi, functionName: "getOrderBook" }),
    read({ address: mandate, abi: mandateAbi, functionName: "getLimits" }),
    read({ address: mandate, abi: mandateAbi, functionName: "getSyndicateIds" }),
    read({ address: mandate, abi: mandateAbi, functionName: "getOpenSyndicateCount" }),
    read({ address: mandate, abi: mandateAbi, functionName: "getRebalancesToday" }),
    read({ address: mandate, abi: mandateAbi, functionName: "isPaused" }),
    read({ address: mandate, abi: mandateAbi, functionName: "getAgent" }),
    read({ address: mandate, abi: mandateAbi, functionName: "getAllowedPools" }),
    publicClient.getBlock(),
  ]);
  const hook = await read({ address: router, abi: routerAbi, functionName: "getHook" });
  const hookCooldown = Number(await read({ address: hook, abi: hookAbi, functionName: "getRebalanceCooldown" }));
  const allowedPools = new Set((allowed as readonly Hex[]).map((p) => p.toLowerCase()));

  const tokens = new Map<Address, Token>();
  const token = async (address: Address): Promise<Token> => {
    const cached = tokens.get(address);
    if (cached) return cached;
    const [symbol, decimals] = await Promise.all([
      read({ address, abi: erc20Abi, functionName: "symbol" }),
      read({ address, abi: erc20Abi, functionName: "decimals" }),
    ]);
    const t = { address, symbol, decimals };
    tokens.set(address, t);
    return t;
  };

  const pools = new Map<Hex, Promise<PoolState>>();
  const pool = (key: PoolKey): Promise<PoolState> => {
    const poolId = poolIdOf(key);
    let p = pools.get(poolId);
    if (!p) {
      p = (async () => {
        const [[sqrtPriceX96, tick], token0, token1] = await Promise.all([
          read({ address: stateView, abi: stateViewAbi, functionName: "getSlot0", args: [poolId] }),
          token(key.currency0),
          token(key.currency1),
        ]);
        return { poolId, key, sqrtPriceX96, sp: sqrtFromX96(sqrtPriceX96), tick, token0, token1 };
      })();
      pools.set(poolId, p);
    }
    return p;
  };

  const now = Number(block.timestamp);
  const syndicates = (
    await Promise.all(
      (ids as readonly bigint[]).map(async (id) => {
        const s = await read({ address: router, abi: routerAbi, functionName: "getSyndicate", args: [id] });
        if (!s.open) return undefined;
        const p = await pool(s.key);
        const salt = pad(toHex(id), { size: 32 });
        const [[, last0, last1], [now0, now1], record, lastAgent] = await Promise.all([
          read({
            address: stateView,
            abi: stateViewAbi,
            functionName: "getPositionInfo",
            args: [p.poolId, router, s.tickLower, s.tickUpper, salt],
          }),
          read({
            address: stateView,
            abi: stateViewAbi,
            functionName: "getFeeGrowthInside",
            args: [p.poolId, s.tickLower, s.tickUpper],
          }),
          read({ address: hook, abi: hookAbi, functionName: "getSyndicateRecord", args: [id] }),
          read({ address: mandate, abi: mandateAbi, functionName: "getLastAgentRebalanceAt", args: [id] }),
        ]);
        const pending0 = pendingFees(now0, last0, s.liquidity);
        const pending1 = pendingFees(now1, last1, s.liquidity);
        const { amount0, amount1 } = amountsForLiquidity(Number(s.liquidity), p.sp, s.tickLower, s.tickUpper);
        const value = valueInToken1(amount0 + Number(s.idle0), amount1 + Number(s.idle1), p.sp);
        const width = s.tickUpper - s.tickLower;
        const inRange = p.tick >= s.tickLower && p.tick < s.tickUpper;
        const edgeDistance = Math.min(p.tick - s.tickLower, s.tickUpper - p.tick) / width;
        const agentReady = lastAgent === 0n ? 0 : Number(lastAgent) + limits.minRebalanceInterval;
        const hookReady = record.lastRebalanceAt === 0n ? 0 : Number(record.lastRebalanceAt) + hookCooldown;
        const view: SyndicateView = {
          id,
          pool: p,
          lower: s.tickLower,
          upper: s.tickUpper,
          liquidity: s.liquidity,
          value,
          inRange,
          edgeDistance,
          pending0,
          pending1,
          pendingValue: valueInToken1(Number(pending0), Number(pending1), p.sp),
          followerJoins: record.followerJoins,
          rebalanceReadyAt: Math.max(agentReady, hookReady),
        };
        return view;
      }),
    )
  ).filter((s): s is SyndicateView => s !== undefined);

  const nextOrderId = await read({ address: orderBook, abi: orderBookAbi, functionName: "getNextOrderId" });
  const orderIds = Array.from({ length: Number(nextOrderId) - 1 }, (_, i) => BigInt(i + 1));
  const orders = (
    await Promise.all(
      orderIds.map(async (id) => {
        const o = await read({ address: orderBook, abi: orderBookAbi, functionName: "getOrder", args: [id] });
        if (o.status !== 1) return undefined; // OPEN
        const p = await pool(o.key);
        const amount = Number(o.amount);
        const view: OrderView = {
          id,
          version: o.version,
          owner: o.owner,
          pool: p,
          deposit0: o.deposit0,
          amount: o.amount,
          cutBps: o.terms.cutBps,
          minSkinBps: o.terms.minSkinBps,
          minManagerValue: o.terms.minManagerValue,
          escrowValue: o.deposit0 ? valueInToken1(amount, 0, p.sp) : amount,
          allowedPool: allowedPools.has(p.poolId.toLowerCase()),
        };
        return view;
      }),
    )
  ).filter((o): o is OrderView => o !== undefined);

  // Balances and claimables for every token the mandate's Syndicates and allowed orders touch.
  const relevant = new Set<Address>();
  for (const s of syndicates) relevant.add(s.pool.token0.address).add(s.pool.token1.address);
  for (const o of orders) if (o.allowedPool) relevant.add(o.pool.token0.address).add(o.pool.token1.address);
  const balances = new Map<Address, bigint>();
  const claimable = new Map<Address, bigint>();
  await Promise.all(
    [...relevant].map(async (address) => {
      const [balance, owed] = await Promise.all([
        read({ address, abi: erc20Abi, functionName: "balanceOf", args: [mandate] }),
        read({ address: router, abi: routerAbi, functionName: "getClaimable", args: [mandate, address] }),
      ]);
      balances.set(address, balance);
      claimable.set(address, owed);
    }),
  );

  return {
    now,
    mandate,
    agent,
    paused,
    limits: { ...limits, maxRebalancesPerDay: limits.maxRebalancesPerDay, maxOpenSyndicates: limits.maxOpenSyndicates },
    openSyndicates: openCount,
    rebalancesUsed: today[0],
    rebalanceCap: today[1],
    balances,
    claimable,
    tokens,
    syndicates,
    orders,
  };
}
