/**
 * Syndicate Hook agent (docs/AGENTS_DESIGN.md A8): every cycle it observes the mandate's Syndicates and the open
 * orders, proposes the actions its limits allow, lets Claude (or the rules) pick one, and sends it through the
 * mandate with a note saying why. The mandate re-checks every limit on-chain.
 *
 *   pnpm start            run continuously
 *   pnpm once             one cycle
 *   pnpm dry              one cycle, simulate only (no transaction)
 */
import { formatEther } from "viem";

import { mandateAbi } from "./abis.js";
import { act } from "./act.js";
import { connect } from "./chain.js";
import { loadConfig, uniswapLenses } from "./config.js";
import { Decider } from "./decide.js";
import { observe } from "./observe.js";
import { propose } from "./propose.js";

const config = loadConfig(process.argv.slice(2));
const clients = await connect(config);
const { chain, account, publicClient } = clients;

const lenses = uniswapLenses(chain.id);
const stateView = config.stateView ?? lenses?.stateView;
const quoter = config.quoter ?? lenses?.quoter;
if (!stateView || !quoter) {
  throw new Error(`No Uniswap StateView/V4Quoter for chain ${chain.id}: set STATE_VIEW and QUOTER (DeployAgents prints them on Anvil).`);
}

const [owner, agent] = await Promise.all([
  publicClient.readContract({ address: config.mandate, abi: mandateAbi, functionName: "getOwner" }),
  publicClient.readContract({ address: config.mandate, abi: mandateAbi, functionName: "getAgent" }),
]);
const gas = await publicClient.getBalance({ address: account.address });

console.log(`Syndicate Hook agent on ${chain.name}`);
console.log(`  mandate ${config.mandate} (owner ${owner})`);
console.log(`  agent   ${account.address} (${formatEther(gas)} ${chain.nativeCurrency.symbol} for gas)`);
console.log(`  Uniswap v4 StateView ${stateView}, V4Quoter ${quoter}`);
console.log(`  decides with ${config.decider === "claude" ? `Claude (${config.model}, effort ${config.effort}), rules as fallback` : "rules"}`);
if (agent.toLowerCase() !== account.address.toLowerCase()) {
  console.warn(`  Warning: the mandate's agent is ${agent}; this key can't act until the owner calls setAgent.`);
}

const decider = new Decider(config);
let stopping = false;
process.on("SIGINT", () => {
  stopping = true;
  console.log("\nStopping after this cycle.");
});

do {
  await cycle().catch((error: unknown) => console.error(`  Cycle failed: ${error instanceof Error ? error.message : String(error)}`));
  if (config.once || stopping) break;
  await new Promise((resolve) => setTimeout(resolve, config.intervalSeconds * 1000));
} while (!stopping);

async function cycle() {
  const obs = await observe(clients, config.mandate, stateView!);
  const proposal = await propose(clients, config, obs, quoter!);

  console.log(`\n[${new Date(obs.now * 1000).toISOString()}] ${obs.syndicates.length} open Syndicates, ${obs.orders.length} open orders`);
  for (const c of proposal.candidates) console.log(`  candidate ${c.id}: ${c.summary}`);
  for (const s of proposal.skipped) console.log(`  ruled out: ${s}`);

  const decision = await decider.decide(obs, proposal);
  if (!decision.candidate) {
    console.log(`  hold (${decision.by}): ${decision.note}`);
    return;
  }
  console.log(`  ${decision.by} chose ${decision.candidate.id}: "${decision.note}"`);
  const result = await act(clients, config.mandate, decision.candidate, decision.note, config.dryRun);
  if (!result.ok) console.log(`  not sent: ${result.error}`);
  else if (config.dryRun) console.log("  dry run: the simulation passed, nothing sent");
  else console.log(`  done in block ${result.block}: ${result.hash}`);
}
