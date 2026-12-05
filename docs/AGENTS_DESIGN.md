# Syndicate Hook: Agents Design

The new feature built during ETHGlobal Agentic Markets (Dec 2026): **agent-managed Syndicates**. An AI agent runs a manager's Syndicates and fills passive LPs' orders, and an on-chain mandate limits what it can do. Everything in this file is new; the design before the event is in [DESIGN_PROBLEMS.md](DESIGN_PROBLEMS.md) (P1–P30).

**Status legend:** ✅ Solved · 🟡 Proposed (direction chosen, details open) · ❌ Open

---

## The idea in one paragraph

Bob wants to be a Syndicate manager but can't watch the pool all day. He deploys a **mandate**: a small contract that holds his capital and becomes the manager of his Syndicates. He gives an **agent key** to an off-chain agent and sets the limits it must work within. The agent rebalances when the price leaves the range, collects fees when they're worth the gas, and fills passive LPs' orders whose terms fit Bob's strategy. It can never withdraw. Only Bob can take money out, and only to his own address. Followers see an "Agent-managed" Syndicate whose limits are public and fixed on-chain, plus a feed of every action the agent took and why.

That puts agents on both sides of the market: managers' agents run Syndicates and fill orders, and passive LPs' orders are the demand they compete for.

## What it builds on (unchanged)

The router, order book and hook are not modified. Every safety rule from before still applies to the agent exactly as it applies to a human manager:

- Skin in the game, fixed per Syndicate (P21, P26)
- The hook's rebalance caps: the range must contain the current tick, there's a cooldown, and the price must stay near the block-start price (P13)
- Each follower's fee is locked at join (P25)
- Fills must name the order version they saw (P28, P29)

This works because the router only checks `s.leader == msg.sender`, and the leader can be a contract.

---

### ✅ A1: Who is the manager when an agent runs the Syndicate?

**Problem:** `rebalance`, `leaderWithdraw` and `leaderClose` are manager-only. If Bob gives the agent his own key, the agent can also withdraw his capital, close the Syndicate and drain his wallet. If the agent's EOA is the manager, its key holds the money.

**Solution:** A **`SyndicateAgentMandate`** contract is the manager. It holds the capital, opens Syndicates and fills orders as `msg.sender`. Two roles:

- **Owner (Bob):** funds the mandate, withdraws, closes Syndicates, sets and revokes the agent, and pauses it.
- **Agent:** may call only the actions in A2, only within the limits in A3 and A4.

The hook's per-manager history is keyed by manager address, so **each mandate builds its own track record**, separate from Bob's personal one. "This agent has run 4 Syndicates with no auto-exits" is then a fact on-chain.

### ✅ A2: What exactly can the agent do?

**Problem:** We need a short list that's easy to check.

**Solution:**

| Action                                 | Agent | Owner | Why                                                                        |
| -------------------------------------- | :---: | :---: | -------------------------------------------------------------------------- |
| `rebalance` (within A3)                |  ✅   |  ✅   | The core job                                                               |
| `collectFees`, `settleMany`, `claim`   |  ✅   |  ✅   | Keeps fees current; claimed tokens stay in the mandate                     |
| `fillOrder` (within A4)                |  ✅   |  ✅   | Takes on passive LPs                                                       |
| `openSyndicate` (within A4)            |  ❌   |  ✅   | Bob decides when to launch a public Syndicate                              |
| `setPublicTerms`                       |  ❌   |  ✅   | Pricing for followers is Bob's call                                        |
| `leaderWithdraw`, `leaderClose`        |  ❌   |  ✅   | Moving principal out is never automated                                    |
| `withdraw(token, amount)` to the owner |  ❌   |  ✅   | Sends only to the owner's address, so a stolen agent key can't redirect it |
| `setAgent`, `pause`                    |  ❌   |  ✅   | Revoke or rotate the agent at any time                                     |

There is no generic `execute(target, data)`. Each allowed action is its own function, so the permission list is the contract's interface.

### ✅ A3: Limits on rebalancing

**Problem:** A buggy, compromised or misled agent could rebalance too often (paying swap costs each time), pick ranges that are too narrow or too wide, or accept bad slippage.

**Solution:** Limits set by the owner when the mandate is created, checked on every agent rebalance, on top of the hook's caps (P13):

- **Range width:** between `minWidthTicks` and `maxWidthTicks`.
- **Agent cooldown:** `minRebalanceInterval`, stricter than the hook's, per Syndicate.
- **Daily cap:** at most `maxRebalancesPerDay` across the mandate.
- **Slippage:** the agent must pass a non-zero `minLiquidity`. The hook's price-deviation cap already stops it rebalancing into a price moved in the same block.

The worst a misbehaving agent can do is a small, bounded number of rebalances a day, each inside the hook's caps. It can't take principal.

### ✅ A4: Limits on filling orders

**Problem:** A fill commits Bob's capital to a new Syndicate. An agent filling every order it sees could tie up all the capital in bad pools, at fees too low to be worth it, or with a skin Bob doesn't want.

**Solution:** Fill limits, also set at creation:

- **Pool allowlist:** only pools Bob picked (each one already uses the Syndicate hook).
- **Capital per fill:** at most `maxCapitalPerFill` (value in token1 at the block-start price, as in P26).
- **Open Syndicates:** at most `maxOpenSyndicates` at once.
- **Minimum fee:** only orders whose `cutBps ≥ minOrderCutBps`, because the order's fee is the agent's pay.
- **Skin:** the mandate always opens with its own fixed `skinBps`. Orders asking for more skin are skipped; the order book's check (P26) is still the backstop.
- **Range width:** the same as A3.

The mandate approves the order book for exactly the fill amount, just before the fill.

### ✅ A5: Where the money goes

**Problem:** Payouts must reach Bob, and a stolen agent key must not change that.

**Solution:** The router credits the mandate's claimable balance, because the mandate is the manager. `claim` (agent or owner) moves tokens into the mandate, where they can fund the next fill. Only `withdraw` moves tokens out of the mandate, and it always sends them to `owner`. A stolen agent key can make the agent work badly within the limits, but it can't steal anything.

### ✅ A6: How do followers know a Syndicate is agent-managed?

**Problem:** The router doesn't know what a mandate is, and the frontend and indexer need a reliable signal. Anyone can claim their contract is a mandate.

**Solution:** A **`SyndicateAgentFactory`** deploys every mandate and records it: `isMandate(address)` plus a `MandateCreated(mandate, owner, agent, limits)` event. A Syndicate is agent-managed if and only if its manager passes `isMandate`. Limits are immutable after creation, so the limits a follower read before joining are still the limits after joining (the same reasoning as P23).

Each mandate gets its own contract (not one shared contract holding many mandates), so every mandate keeps its own track record (A1).

### ✅ A7: Explaining what the agent did

**Problem:** "An AI moved my position" is worrying if nobody can see why.

**Solution:** Every rebalance, collection, settlement, claim and fill takes a short `note` (at most 280 bytes) that the mandate emits in `MandateAction(syndicateId, action, caller, note)`; `caller` tells the agent's actions from the owner's, e.g. _"Price left the range at tick 1,240; recentred to ±600 ticks; 3rd rebalance today."_ The indexer stores these events, and the frontend shows them as an activity feed on the Syndicate's page. The reasons are on-chain, in the same transaction as the action.

### ✅ A8: How the agent decides (off-chain)

**Problem:** An LLM shouldn't write calldata, and the demo has to work without an API key.

**Solution:** A TypeScript service (viem) in `agent/`, running in a loop:

1. **Observe:** pool price and tick (Uniswap v4 StateView), each Syndicate's range, liquidity and pending fees (router views), open orders (indexer), and the mandate's limits and today's count.
2. **Propose:** deterministic rules produce **candidate actions** that already pass the mandate's limits: "rebalance to range X", "collect fees" (only above a minimum value, so nobody pays gas to collect dust), "fill order N with range Y".
3. **Price it:** for each rebalance candidate, quote the swap to the new range's token mix with Uniswap v4's **V4Quoter**. A rebalance whose swap costs more than a set budget (1% of the position by default) is dropped, and the cost goes into the note.
4. **Decide:** a decider picks among the candidates (or "do nothing") and writes the note. The default is rules: the top-priority candidate with a template note. The optional Claude decider (`DECIDER=claude`) picks by judgement, e.g. widening instead of recentring when the price keeps swinging, and writes its own note, as structured output (`{choice, note}`) checked against the candidate list; on a refusal or an API error it falls back to rules. Both can only choose what the rules proposed, so the decider changes the choice, never the limits.
5. **Act:** simulate the transaction as the next block, then send it through the mandate. (Simulating on the last mined block can fail the hook's price check, P13, when that block held a big trade: the hook compares with the price at the start of the block.)

Built in [`agent/`](../agent/README.md) (2026-12-05) and run end to end on Anvil with the rules decider: the agent filled two orders, declined one below its minimum fee, recentred three Syndicates after the price left their ranges (swap costs of 0.16–0.17% quoted by V4Quoter), and collected and claimed fees.

The model only chooses among valid options. The contract checks the limits again either way.

### ✅ A9: Pausing and revoking

**Problem:** If the agent misbehaves, Bob needs to stop it immediately.

**Solution:** `pause()` and `setAgent(newAgent)` (owner only) take effect in the next block. Bob can still do everything himself while the agent is paused: close, withdraw, rebalance. Followers are never stuck: `leave` works as always, whoever the manager is.

---

## Contracts (new)

- **`SyndicateAgentMandate`**: roles, limits, the actions in A2, `MandateAction` events. It follows the repo's Solidity conventions.
- **`SyndicateAgentFactory`**: deploys mandates, `isMandate`, `MandateCreated`.

Contracts live in `contracts/src/agent/`; the core contracts are in `contracts/src/core/`. Tests (built 2026-12-05): `test/unit/SyndicateAgentMandate.t.sol` (23 tests: every permission and every limit) and `test/fuzz/SyndicateAgentMandateFuzz.t.sol` (range width and capital per fill, 1,000 runs each), sharing the `test/utils/AgentBase.sol` fixture. The unit tests also cover the full fee flow against the real router, order book and hook (fill → fees → collect → settle → claim → owner withdraw, with the router solvent).

## Off-chain (new)

- **`agent/`**: the observe → propose → decide → act loop (A8). Decides by rules by default; the optional Claude decider (`DECIDER=claude`) needs Claude API credits.
- **Indexer**: `MandateCreated` and `AgentAction`.
- **Frontend**: an "Agent-managed" badge, the mandate's limits on the Syndicate page, and the agent activity feed. Creating a mandate in the app is a stretch goal; the demo creates one with a script.

## Out of scope for the hackathon

- **A passive-LP agent** that posts orders for followers. Passive LPs post orders by hand, and agents fill them.
- **Changing limits after creation.** Bob deploys a new mandate instead.
- **Agents for many owners in one mandate,** and fee-sharing between Bob and an agent operator.
- **Running the agent as a hosted service.** For the demo it runs locally, against Anvil and the testnets.
