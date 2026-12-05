/**
 * Syndicate Hook agent (docs/AGENTS_DESIGN.md A8): every cycle it observes a mandate's Syndicates and the open
 * orders, proposes the actions its limits allow, lets Claude (or the rules) pick one, and sends it through the
 * mandate with a note saying why. The mandate re-checks every limit on-chain.
 *
 * Two modes:
 * - Service (FACTORY set, MANDATE empty): runs every mandate whose agent is this key, i.e. every manager who hired
 *   it. Which managers, their limits and their gas money all live on-chain: the factory lists the mandates, each
 *   mandate holds its limits, and each pays the agent back for its own transactions out of its gas budget.
 * - One mandate (MANDATE set): runs just that one, for development.
 *
 *   pnpm start            run continuously
 *   pnpm once             one cycle
 *   pnpm dry              one cycle, simulate only (no transaction)
 */
import { formatEther, type Address } from "viem";

import { factoryAbi, mandateAbi } from "./abis.js";
import { act } from "./act.js";
import { connect } from "./chain.js";
import { loadConfig, uniswapLenses } from "./config.js";
import { Decider } from "./decide.js";
import { observe } from "./observe.js";
import { propose } from "./propose.js";

const config = loadConfig(process.argv.slice(2));
const clients = await connect(config);
const { chain, account, publicClient } = clients;
const symbol = chain.nativeCurrency.symbol;
const eth = (wei: bigint) => `${Number(formatEther(wei)).toLocaleString("en-US", { maximumFractionDigits: 5 })} ${symbol}`;

const lenses = uniswapLenses(chain.id);
const stateView = config.stateView ?? lenses?.stateView;
const quoter = config.quoter ?? lenses?.quoter;
if (!stateView || !quoter) {
  throw new Error(`No Uniswap StateView/V4Quoter for chain ${chain.id}: set STATE_VIEW and QUOTER (DeployAgents prints them on Anvil).`);
}
if (!config.mandate && !config.factory) {
  throw new Error("Set FACTORY to run as a service for every manager who hires this key, or MANDATE to run one mandate.");
}
const service = !config.mandate;

console.log(`Syndicate Hook agent on ${chain.name}`);
console.log(`  agent   ${account.address} (${eth(await publicClient.getBalance({ address: account.address }))} for gas)`);
console.log(
  service
    ? `  service mode: every mandate from factory ${config.factory} that hired this key, with gas budget for ${config.minGasBudget === undefined ? "at least one action" : `at least ${eth(config.minGasBudget)}`}`
    : `  single-mandate mode: mandate ${config.mandate}`,
);
console.log(`  Uniswap v4 StateView ${stateView}, V4Quoter ${quoter}`);
console.log(`  decides with ${config.decider === "claude" ? `Claude (${config.model}, effort ${config.effort}), rules as fallback` : "rules"}`);

/** The mandates this key runs now. In service mode the list is re-read every cycle, so new hires start at once. */
async function myMandates(): Promise<Address[]> {
  if (config.mandate) return [config.mandate];
  const all = await publicClient.readContract({ address: config.factory!, abi: factoryAbi, functionName: "getMandates" });
  if (all.length === 0) return [];
  // Plain parallel reads: Anvil has no Multicall3.
  const agents = await Promise.all(all.map((m) => publicClient.readContract({ address: m, abi: mandateAbi, functionName: "getAgent" })));
  const me = account.address.toLowerCase();
  return all.filter((_, i) => agents[i]?.toLowerCase() === me);
}

/** Gas one action can use (a fill or a rebalance with its swap measures 400–900k on Anvil). */
const GAS_PER_ACTION = 1_000_000n;

/** One decider per mandate: Claude's recent-decision history belongs to that manager's Syndicates only. */
const deciders = new Map<string, Decider>();
const known = new Set<string>();
let stopping = false;
process.on("SIGINT", () => {
  stopping = true;
  console.log("\nStopping after this cycle.");
});

do {
  try {
    const mandates = await myMandates();
    if (mandates.length === 0) console.log(`\n[${new Date().toISOString()}] No manager has hired this agent yet.`);
    for (const mandate of mandates) {
      if (stopping) break;
      await runMandate(mandate).catch((error: unknown) =>
        console.error(`  ${short(mandate)}: cycle failed: ${error instanceof Error ? error.message : String(error)}`),
      );
    }
  } catch (error) {
    console.error(`  Cycle failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (config.once || stopping) break;
  await new Promise((resolve) => setTimeout(resolve, config.intervalSeconds * 1000));
} while (!stopping);

function short(a: Address) {
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

async function runMandate(mandate: Address) {
  const key = mandate.toLowerCase();
  const [owner, agent, budget] = await Promise.all([
    publicClient.readContract({ address: mandate, abi: mandateAbi, functionName: "getOwner" }),
    publicClient.readContract({ address: mandate, abi: mandateAbi, functionName: "getAgent" }),
    publicClient.readContract({ address: mandate, abi: mandateAbi, functionName: "getGasBudget" }),
  ]);
  if (!known.has(key)) {
    known.add(key);
    console.log(`\nNow running mandate ${mandate} for owner ${owner} (gas budget ${eth(budget)})`);
    if (agent.toLowerCase() !== account.address.toLowerCase()) {
      console.warn(`  Warning: the mandate's agent is ${agent}; this key can't act until the owner calls setAgent.`);
    }
  }

  const obs = await observe(clients, mandate, stateView!);
  const proposal = await propose(clients, config, obs, quoter!);
  console.log(
    `\n[${new Date(obs.now * 1000).toISOString()}] mandate ${short(mandate)}: ${obs.syndicates.length} open Syndicates, ${obs.orders.length} open orders, gas budget ${eth(budget)}`,
  );
  for (const c of proposal.candidates) console.log(`  candidate ${c.id}: ${c.summary}`);
  for (const s of proposal.skipped) console.log(`  ruled out: ${s}`);

  let decider = deciders.get(key);
  if (!decider) deciders.set(key, (decider = new Decider(config)));
  const decision = await decider.decide(obs, proposal);
  if (!decision.candidate) {
    console.log(`  hold (${decision.by}): ${decision.note}`);
    return;
  }
  // A hired agent spends the owner's gas money, not its own: with too little budget it waits to be topped up.
  if (service) {
    const needed = config.minGasBudget ?? (await publicClient.getGasPrice()) * GAS_PER_ACTION;
    if (budget < needed) {
      console.log(`  hold: would ${decision.candidate.id}, but the owner's gas budget (${eth(budget)}) is below ${eth(needed)}. Waiting for a top-up.`);
      return;
    }
  }
  console.log(`  ${decision.by} chose ${decision.candidate.id}: "${decision.note}"`);
  const result = await act(clients, mandate, decision.candidate, decision.note, config.dryRun);
  if (!result.ok) console.log(`  not sent: ${result.error}`);
  else if (config.dryRun) console.log("  dry run: the simulation passed, nothing sent");
  else console.log(`  done in block ${result.block}: ${result.hash}`);
}
