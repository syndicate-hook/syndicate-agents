/**
 * Concentrated-liquidity math for decisions, in floating point on raw token units. Precise enough to rank and explain
 * actions; every amount that reaches the chain is re-checked there (slippage floors, the hook's caps).
 */

const Q96 = 2 ** 96;

/** sqrt(price of token0 in token1), raw units, at a tick. */
export const sqrtAtTick = (tick: number): number => Math.pow(1.0001, tick / 2);

export const sqrtFromX96 = (sqrtPriceX96: bigint): number => Number(sqrtPriceX96) / Q96;

/** Token amounts held by `liquidity` in [lower, upper] at sqrt price `sp`. */
export function amountsForLiquidity(liquidity: number, sp: number, lower: number, upper: number) {
  const sa = sqrtAtTick(lower);
  const sb = sqrtAtTick(upper);
  if (sp <= sa) return { amount0: (liquidity * (sb - sa)) / (sa * sb), amount1: 0 };
  if (sp >= sb) return { amount0: 0, amount1: liquidity * (sb - sa) };
  return { amount0: (liquidity * (sb - sp)) / (sp * sb), amount1: liquidity * (sp - sa) };
}

/** Value in token1 of (amount0, amount1) at sqrt price `sp`. */
export const valueInToken1 = (amount0: number, amount1: number, sp: number): number => amount1 + amount0 * sp * sp;

/** Value in token1 of one unit of liquidity in [lower, upper] at `sp`. */
export function valuePerLiquidity(sp: number, lower: number, upper: number): number {
  const { amount0, amount1 } = amountsForLiquidity(1, sp, lower, upper);
  return valueInToken1(amount0, amount1, sp);
}

/** Share of a range's value held in token1 at `sp` (0 below the range, 1 above it). */
export function token1Share(sp: number, lower: number, upper: number): number {
  const { amount0, amount1 } = amountsForLiquidity(1, sp, lower, upper);
  const value = valueInToken1(amount0, amount1, sp);
  return value === 0 ? 0 : amount1 / value;
}

/** Rounds a tick down to the spacing (towards negative infinity). */
export const alignDown = (tick: number, spacing: number): number => Math.floor(tick / spacing) * spacing;

/**
 * A range `width` ticks wide (an even number of spacings, see `clampWidth`) centred on `tick`. It contains `tick`:
 * base <= tick < base + spacing <= base + half.
 */
export function centredRange(tick: number, width: number, spacing: number): { lower: number; upper: number } {
  const half = Math.max(spacing, alignDown(width / 2, spacing));
  const base = alignDown(tick, spacing);
  return { lower: base - half, upper: base + half };
}

/** Clamps a width to [min, max], rounded to an even number of spacings. */
export function clampWidth(width: number, min: number, max: number, spacing: number): number {
  const step = 2 * spacing;
  const clamped = Math.min(Math.max(width, min), max);
  const rounded = Math.round(clamped / step) * step;
  if (rounded < min) return rounded + step;
  if (rounded > max) return rounded - step;
  return rounded;
}

/** Fees owed to a position: (growth inside now - growth at last touch) * liquidity / 2^128, wrapping like Solidity. */
export function pendingFees(growthNow: bigint, growthLast: bigint, liquidity: bigint): bigint {
  const delta = (growthNow - growthLast) & ((1n << 256n) - 1n);
  return (delta * liquidity) >> 128n;
}

export const bps = (part: number, whole: number): number => (whole === 0 ? 0 : (part / whole) * 10_000);

/** A float token amount as a bigint, rounded down (never asks for more than intended). */
export const toUnits = (amount: number): bigint => (amount <= 0 ? 0n : BigInt(Math.floor(amount)));
