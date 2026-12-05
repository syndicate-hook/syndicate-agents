import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";

import type { Config } from "./config.js";
import type { Observation } from "./observe.js";
import type { Candidate, Proposal } from "./propose.js";

/** The mandate rejects notes over 280 bytes (A7). */
const MAX_NOTE_BYTES = 280;

export type Decision = {
  /** The chosen candidate, or undefined to hold this cycle. */
  candidate?: Candidate;
  note: string;
  by: "claude" | "rules";
};

const SYSTEM = `You are the agent that runs a Syndicate Hook mandate on Uniswap v4.

A Syndicate is one shared Uniswap v4 liquidity position: the manager's own capital plus followers' capital, with the manager keeping a fixed minimum share ("skin"). The mandate is the manager, and you operate it. The mandate's owner fixed your limits on-chain: range widths, cooldowns, a daily rebalance cap, a pool allowlist, the lowest order fee you may accept, your skin, the capital you may put into one fill, and whether you may rebalance and fill orders at all. You cannot withdraw money; only the owner can.

Each cycle you receive the mandate's state and a list of candidate actions. Code has already checked every candidate against your limits and priced each rebalance's swap with Uniswap's V4Quoter. Choose one candidate by its id, or "hold" when nothing is worth doing now.

How to choose:
- A range the price has left earns no fees for anyone, so moving it back usually comes first. Prefer the cheaper of two similar options unless the price keeps leaving narrow ranges.
- Filling an order brings in a passive LP who pays the fee in their order. Prefer orders with higher fees and more capital.
- Collecting and claiming fees is housekeeping: worth doing when nothing more valuable is waiting.
- Doing nothing is right when every option costs more than it is likely to earn.

Write the note that is stored on-chain with the action and shown to followers: one or two plain sentences, at most 240 characters, saying what you did and why, with the numbers that matter. If you hold, say why in the same style.`;

const DecisionSchema = z.object({
  choice: z.string().describe('A candidate id from the list, or "hold"'),
  note: z.string().describe("The on-chain note: what and why, at most 240 characters"),
});

export class Decider {
  private client = new Anthropic();
  private claudeOff = false;
  private history: string[] = [];

  constructor(private config: Config) {
    this.claudeOff = config.decider === "rules";
  }

  async decide(obs: Observation, proposal: Proposal): Promise<Decision> {
    const decision =
      this.claudeOff || proposal.candidates.length === 0
        ? this.byRules(proposal, obs.paused)
        : await this.byClaude(obs, proposal).catch((error: unknown) => this.onClaudeError(error, proposal));
    this.remember(decision);
    return { ...decision, note: clampNote(decision.note) };
  }

  /** The top-priority candidate, with its template note. */
  private byRules(proposal: Proposal, paused = false): Decision {
    const top = proposal.candidates[0];
    if (!top) {
      if (paused) return { note: "Holding: the owner has paused the agent.", by: "rules" };
      const ruledOut = proposal.skipped.length;
      return {
        note: ruledOut
          ? `Nothing worth doing: ${ruledOut} option${ruledOut === 1 ? " was" : "s were"} ruled out by the limits or the cost budget.`
          : "Nothing to do: every Syndicate is in range, its fees are too small to collect, and no order is open.",
        by: "rules",
      };
    }
    return { candidate: top, note: top.note, by: "rules" };
  }

  private async byClaude(obs: Observation, proposal: Proposal): Promise<Decision> {
    const response = await this.client.beta.messages.parse({
      model: this.config.model,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: this.config.effort, format: betaZodOutputFormat(DecisionSchema) },
      system: SYSTEM,
      messages: [{ role: "user", content: describe(obs, proposal, this.history) }],
    });

    if (response.stop_reason === "refusal") {
      console.warn(`  Claude declined (${response.stop_details?.category ?? "no category"}); using the rules.`);
      return this.byRules(proposal);
    }
    const parsed = response.parsed_output;
    if (!parsed) {
      console.warn(`  Claude's answer didn't parse (stop: ${response.stop_reason}); using the rules.`);
      return this.byRules(proposal);
    }
    if (parsed.choice === "hold") return { note: parsed.note, by: "claude" };
    const candidate = proposal.candidates.find((c) => c.id === parsed.choice);
    if (!candidate) {
      console.warn(`  Claude chose "${parsed.choice}", which isn't a candidate; using the rules.`);
      return this.byRules(proposal);
    }
    return { candidate, note: parsed.note, by: "claude" };
  }

  private onClaudeError(error: unknown, proposal: Proposal): Decision {
    if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
      console.warn("  No working Claude credentials (run `ant auth login` or set ANTHROPIC_API_KEY); using the rules from now on.");
      this.claudeOff = true;
    } else if (error instanceof Anthropic.RateLimitError) {
      console.warn("  Claude is rate limited; using the rules this cycle.");
    } else if (error instanceof Anthropic.APIError) {
      console.warn(`  Claude API error ${error.status}: ${error.message}; using the rules this cycle.`);
    } else {
      console.warn(`  Couldn't reach Claude (${error instanceof Error ? error.message : String(error)}); using the rules this cycle.`);
    }
    return this.byRules(proposal);
  }

  private remember(decision: Decision) {
    const what = decision.candidate ? decision.candidate.id : "hold";
    this.history.push(`${new Date().toISOString()} ${what}: ${decision.note}`);
    if (this.history.length > 5) this.history.shift();
  }
}

/** The user message: the mandate's state, the candidates, what was ruled out, and the last few decisions. */
function describe(obs: Observation, proposal: Proposal, history: string[]): string {
  const syndicates = obs.syndicates.map(
    (s) =>
      `- Syndicate ${s.id}: range [${s.lower}, ${s.upper}], price tick ${s.pool.tick} (${s.inRange ? "in range" : "OUT of range"}), ` +
      `${s.followerJoins} follower joins, fees waiting ${s.pendingValue > 0 ? "yes" : "none"}.`,
  );
  const candidates = proposal.candidates.map((c) => `- id "${c.id}": ${c.summary}`);
  return [
    `Mandate ${obs.mandate}. Open Syndicates ${obs.openSyndicates}/${obs.limits.maxOpenSyndicates}; agent rebalances today ${obs.rebalancesUsed}/${obs.rebalanceCap}.`,
    "",
    "Syndicates:",
    ...(syndicates.length ? syndicates : ["- none open"]),
    "",
    "Candidates (each already fits your limits):",
    ...candidates,
    "",
    "Ruled out this cycle:",
    ...(proposal.skipped.length ? proposal.skipped.map((s) => `- ${s}`) : ["- nothing"]),
    "",
    "Your last decisions:",
    ...(history.length ? history.map((h) => `- ${h}`) : ["- none yet"]),
  ].join("\n");
}

/** Cuts a note to the mandate's byte limit without splitting a character. */
function clampNote(note: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(note).length <= MAX_NOTE_BYTES) return note;
  let out = note;
  while (encoder.encode(`${out}…`).length > MAX_NOTE_BYTES) out = out.slice(0, -1);
  return `${out}…`;
}
