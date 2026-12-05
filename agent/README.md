# Syndicate Hook agent

The off-chain half of agent-managed Syndicates ([docs/AGENTS_DESIGN.md](../docs/AGENTS_DESIGN.md), A8 and A10). It runs `SyndicateAgentMandate`s: for each, it keeps the mandate's Syndicates in range, collects and claims their fees, and fills passive LPs' orders that fit the mandate's limits. Every action goes through the mandate, which checks the limits again on-chain, and carries a short note saying why. The note is stored in the `MandateAction` event, where followers can read it.

**Live:** two services on Railway (`pnpm start`), one per testnet, both with Syndicate's agent key [`0xDBCD552d844B562fe890eB90Ef712BAc6cBD8E42`](https://sepolia.uniscan.xyz/address/0xDBCD552d844B562fe890eB90Ef712BAc6cBD8E42), `DECIDER=rules` and that chain's `FACTORY`, `STATE_VIEW` and `QUOTER` (addresses in the root README's Deployments). Every mandate created in the app hires this key.

The agent's key can't withdraw anything. Only the mandate's owner can take money out, and only to their own address.

## Two modes

| Mode | Set | Runs |
| --- | --- | --- |
| **Service** (default) | `FACTORY` | Every mandate the factory lists whose agent is this key, i.e. every manager who hired it on **Your agents** in the app. The list is re-read every cycle, so a new hire starts within one interval. A mandate whose gas budget can't pay for one more action at the current gas price (or is below `MIN_GAS_BUDGET`, if set) is skipped until its owner tops it up. |
| **One mandate** | `MANDATE` | That one mandate (`FACTORY` is ignored). For development and debugging; the app always hires the service. |

Gas: the key pays each transaction up front, and the mandate pays it back from its gas budget (gas used plus the base cost, at a capped price). Each manager pays for their own mandate's actions only. Which managers hired the service, and what each allows, are read from the chain every cycle: the service keeps no database.

## One cycle

| Step | File | What happens |
| --- | --- | --- |
| Observe | [`src/observe.ts`](src/observe.ts) | Reads the mandate (limits, Syndicates, today's rebalances), each Syndicate's position and uncollected fees through **Uniswap v4's StateView** (`getSlot0`, `getPositionInfo`, `getFeeGrowthInside`), the order book's open orders, and the mandate's balances and claimables. |
| Propose | [`src/propose.ts`](src/propose.ts) | Rules turn that into **candidates** that already fit the limits: recentre or widen a range the price has left (or is about to leave), fill an order, collect fees once they're worth the gas, claim what the router owes. Each rebalance's swap is priced with **Uniswap v4's V4Quoter**; one over the cost budget is ruled out. Everything ruled out is listed with its reason. |
| Decide | [`src/decide.ts`](src/decide.ts) | A **decider** picks one candidate (or "hold") and writes the note. It only chooses among checked options and never writes calldata. Two are built in: **rules** (the default) take the top-priority candidate with its template note; **Claude** (`DECIDER=claude`) picks by judgement and writes its own note, as structured output checked against the candidate list, falling back to rules on any API error. |
| Act | [`src/act.ts`](src/act.ts) | Simulates the mandate call as the next block, then sends it and waits for the receipt. A revert is decoded by name, including the hook's errors wrapped by Uniswap v4's `WrappedError`. |

The loop is in [`src/index.ts`](src/index.ts); the floating-point range math in [`src/math.ts`](src/math.ts). ABIs are generated from the Foundry build by [`scripts/gen-abis.mjs`](scripts/gen-abis.mjs) (`pnpm abis` after `forge build`).

## Run it locally

From `contracts/`, on a fresh Anvil (`anvil` in another terminal), with Anvil's first key as `<anvil-key-0>`:

```sh
forge script script/DeploySyndicate.s.sol --rpc-url anvil --private-key <anvil-key-0> --broadcast
forge script script/SeedDemo.s.sol        --rpc-url anvil --broadcast
forge script script/DeployAgents.s.sol    --rpc-url anvil --private-key <anvil-key-0> --broadcast   # factory, StateView, V4Quoter
forge script script/SeedAgents.s.sol      --rpc-url anvil --broadcast                              # mandate, agent key, orders
```

Then in `agent/`:

```sh
pnpm install
cp .env.example .env    # set AGENT_PRIVATE_KEY to the key SeedAgents printed (the service key); the other defaults match a fresh Anvil
pnpm dry                # one cycle, simulated only
pnpm start              # run continuously
```

To run the agent on a testnet, or on Anvil with your own keys, `CreateMandate` sets up a mandate for any agent address: it creates it, funds it and its gas budget, gives the agent gas and opens its first Syndicate (from `contracts/`):

```sh
AGENT=<agent address> FACTORY=<factory> forge script script/CreateMandate.s.sol --rpc-url <chain> --account <owner keystore> --sender <owner> --broadcast
```

To give the agent something to react to, move the price out of the Syndicates' ranges (from `contracts/`):

```sh
UP=true USD=8000000 forge script script/MovePrice.s.sol --rpc-url anvil --broadcast
```

**Deciders.** The rules decider is the default and is the one shown in the demo: it needs nothing but an RPC. The Claude decider is optional and needs Claude API credits (an `ant auth login` sign-in, or `ANTHROPIC_API_KEY`); set `DECIDER=claude` to use it. Either way, the safety comes from the mandate: a decider can only pick among actions the limits allow, and the mandate checks them again on-chain.

## On a testnet

Deploy the factory next to the live contracts (`ROUTER=… ORDER_BOOK=… forge script script/DeployAgents.s.sol --rpc-url unichain_sepolia --account <name> --broadcast --verify`), create and fund a mandate with `CreateMandate` (above), and set `RPC_URL`, `AGENT_PRIVATE_KEY` and either `FACTORY` (service) or `MANDATE` (one mandate). For the app to offer the service, put its key's address in `agentService` in `frontend/src/config/deployments.ts`. Leave `STATE_VIEW` and `QUOTER` empty: the agent reads Uniswap's official addresses for the chain from `contracts/script/config/uniswap-v4.json`.

## Settings

See [`.env.example`](.env.example). The ones that shape decisions:

| Variable | Default | Meaning |
| --- | --- | --- |
| `MAX_REBALANCE_COST_BPS` | 100 | Skip a rebalance whose quoted swap costs more than 1% of the position |
| `MIN_COLLECT_BPS` | 5 | Collect once fees reach 0.05% of the position |
| `EDGE_BPS` | 1000 | Offer a recentre when the price is within 10% of the width from an edge |
| `SLIPPAGE_BPS` | 300 | Liquidity floor on rebalances and fills: 3% below the estimate |
| `FILL_WIDTH_TICKS` | 1920 | Range width for fills (about ±10% here), clamped to the mandate's limits |
| `CLAUDE_MODEL` / `CLAUDE_EFFORT` | `claude-opus-5-5` / `low` | Model and effort for decisions |
