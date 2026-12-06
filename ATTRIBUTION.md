# Attribution

## How AI was used to build this

I (Muzammil Quraishi, "Eunum") built Syndicate Hook and Syndicate Agents with **Claude (Anthropic), through Claude Code**, as a pair programmer, from the first idea to the deployed apps. I decided what to build and every trade-off, tested it myself on Anvil and the testnets, deployed it, and wrote the commits; Claude did much of the thinking-out-loud, the code and the docs with me. This file says where, so it's clear what AI did.

### Where Claude helped

| Area | What Claude did |
|---|---|
| **Brainstorming the feature** | Explored ideas for the ETHGlobal Continuity track (automated managers, order-filling bots, signed-intent rebalancing) and helped narrow them to one feature: an agent that manages Syndicates without holding the money. |
| **Solving the design problems** | Worked through each problem with me and wrote it up in [`docs/AGENTS_DESIGN.md`](docs/AGENTS_DESIGN.md) (A1 to A10): the mandate as the manager, the agent's limits, where money can leave, how an agent's reasoning is recorded, and who pays for gas. Also helped drop features: on 2026-12-05 we cut "use your own agent" to keep managers from ever handling a key. |
| **Contracts** | Drafted `SyndicateAgentMandate` and `SyndicateAgentFactory`, the gas-budget refunds and the ability switches, following my Solidity conventions; wrote the unit, fuzz, integration and fork tests (119 in total with the original contracts) and the Foundry scripts (`DeployAgents`, `SeedAgents`, `CreateMandate`, `MovePrice`). |
| **The agent service** | Wrote [`agent/`](agent/README.md) in TypeScript: observe through Uniswap's StateView, price rebalances with the V4Quoter, propose actions within the limits, decide (rules, or the optional Claude decider) and act through the mandate. |
| **Indexer and frontend** | Extended the Ponder indexer to follow every mandate, and built the app's agent pages: the create form with ability switches, the mandate cards, the agent's notes and limits on Syndicate pages, and owner controls through the mandate. |
| **Wiring it together** | Kept ABIs in sync across contracts, agent, indexer and app; ran end-to-end tests on Anvil and rehearsals on local forks of both testnets before the real deploy; filled in deployment addresses; prepared the Railway and Vercel settings. |
| **Debugging** | For example, found that Anvil's public test keys carry EIP-7702 delegations on the real testnets (so a plain `transfer` to them fails), and that our refund overhead was overestimating gas. |
| **Docs** | Wrote and maintained the READMEs, [`SECURITY.md`](SECURITY.md), the design notes, the litepaper, [`FEEDBACK.md`](FEEDBACK.md) (from the problems we hit; I reviewed it) and this file. |

The original Syndicate Hook (the hook, router and order book, built at the Uniswap Hook Incubator, UHI-11) was built the same way, with Claude Code as a pair programmer.

### What stayed human

- The product: what Syndicates and agents are for, and what to build, cut or postpone.
- Every design decision Claude proposed was accepted, changed or rejected by me.
- Testing by hand in the browser and with my wallets, deploying the contracts with my own keys, and running the hosted services.
- All git history: every commit is mine.

### AI inside the product

The agent service decides with **rules** by default: plain code, no AI at run time. An optional **Claude decider** (`DECIDER=claude`, needs an Anthropic API key) can pick among the actions the rules allow and write the note itself. It is not what runs on the testnets. Either way, the mandate contract checks every limit on-chain, so the decider can change the choice, never the limits.

## Software and assets

Built on, with thanks:

- **Uniswap** v4-core and v4-periphery, and the official v4 deployments on Unichain Sepolia and Base Sepolia. The libraries, interfaces and lenses we import are MIT; v4-core's `PoolManager` is BUSL-1.1, and we only deploy our own copy on a local Anvil for testing (the testnets use Uniswap's).
- **OpenZeppelin** Contracts and uniswap-hooks (MIT), **forge-std** and **Foundry** (MIT/Apache-2.0).
- **viem**, **wagmi**, **RainbowKit** (MIT), **Next.js** and **React** (MIT), **Base UI** and **shadcn/ui** components (MIT), **Motion** (MIT), **TanStack Query** (MIT).
- **Ponder** (MIT) for the indexer, **KaTeX** (MIT) and **Puppeteer** (Apache-2.0) for the litepaper PDF.
- **Kanit** and **Lexend** fonts (SIL Open Font License), in [`frontend/fonts/`](frontend/fonts/).
- **Claude Code** and the **Uniswap AI** plugins for Claude Code (`uniswap-viem`, `uniswap-hooks`).

Hosting: Vercel (app) and Railway (indexer and agent service).
