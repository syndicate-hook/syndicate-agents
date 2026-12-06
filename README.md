# Syndicate Hook

### Copy-LP on Uniswap v4, where the manager's own money is in the same position as yours.

**[Live app](https://syndicate-agents.vercel.app)** · **[Litepaper (PDF)](https://syndicate-agents.vercel.app/syndicate-hook-litepaper.pdf)** · **[Deployed contracts](#deployments)** · **[Where Uniswap is used](#where-uniswap-is-used)** · **[Feedback for Uniswap](FEEDBACK.md)** · **[How AI was used](ATTRIBUTION.md)**

*Syndicate Hook started at the Uniswap Hook Incubator (UHI-11). This fork adds agent-managed Syndicates, built during ETHGlobal Agentic Markets.*

> Live on Unichain Sepolia and Base Sepolia. Testnets only: the contracts are not audited.

![A Syndicate's page: whose money is in it, the manager's floor, the shared position, and the way in](frontend/public/landing/syndicate-light.png)

---

## TL;DR

Experienced LPs (**managers**) open **Syndicates**: single Uniswap v4 positions funded with their own capital. Passive LPs (**followers**) either join a manager's Syndicate on the manager's public terms, or post an **order** with their own terms and let managers compete to fill it.

Everyone in a Syndicate shares **one position**: the same range, the same fees and the same impermanent loss. When the manager rebalances or closes, every follower moves with them. The manager earns a fee from followers' earnings, but must always hold a **minimum share of the position** themselves. If they try to take their money out below that line, the whole Syndicate closes and everyone is paid out. Every Syndicate leaves an on-chain track record (fees, rebalances, exits, result vs simply holding) that anyone can check before trusting a manager.

A hook (`SyndicateHook`) is the referee. It enforces the rules on every liquidity change, prices every entry at a manipulation-resistant **block-start snapshot**, and writes the history from the fees Uniswap v4 reports to hooks.

> A manager's accountability isn't a bond in a separate contract. It's their own money in the exact same position, exposed to the exact same impermanent loss as every follower.

---

## Try it

1. Open **[syndicate-agents.vercel.app](https://syndicate-agents.vercel.app)** and connect a wallet on **Unichain Sepolia** or **Base Sepolia**.
2. Get a little testnet ETH for gas from a faucet (for example the [Superchain faucet](https://console.optimism.io/faucet), which covers both).
3. Click **Get test tokens** in the header for free mWETH and mUSDC.
4. Join a Syndicate from **Syndicates**, post your own terms under **Orders**, or open your own Syndicate from the **Desk**. Actions that need approvals run from one click, step by step.

## Deployments

Uniswap's official v4 PoolManager on each chain, verified contracts, and six demo pools that use the hook (mWETH/mUSDC 0.3% and 0.05%, mWBTC/mUSDC, mUNI/mWETH, mLINK/mUSDC, mARB/mUSDC) with free test tokens. The demo token addresses are in [contracts/README.md](contracts/README.md#deployments).

| Contract | Unichain Sepolia (1301) | Base Sepolia (84532) |
|---|---|---|
| `SyndicateHook` | [`0xbd1849333006a7c45315C181A8e0935fCA674f80`](https://sepolia.uniscan.xyz/address/0xbd1849333006a7c45315C181A8e0935fCA674f80) | [`0xFD2C0cD443A4B2cA2A2f9bB29f5f7939DD61Cf80`](https://sepolia.basescan.org/address/0xFD2C0cD443A4B2cA2A2f9bB29f5f7939DD61Cf80) |
| `SyndicateRouter` | [`0xc97FE5b087f87f861C1c4406BE3BDEdB3A253084`](https://sepolia.uniscan.xyz/address/0xc97FE5b087f87f861C1c4406BE3BDEdB3A253084) | [`0x69e3432F8B68D60126584DBf3a3B8e7b717cc32e`](https://sepolia.basescan.org/address/0x69e3432F8B68D60126584DBf3a3B8e7b717cc32e) |
| `SyndicateOrderBook` | [`0x452A5709ed3dDDABfE0e0393f0ab5476e5f3105D`](https://sepolia.uniscan.xyz/address/0x452A5709ed3dDDABfE0e0393f0ab5476e5f3105D) | [`0xc7fa076d744D3C98B27c0Ca0998dD506Db0B3d61`](https://sepolia.basescan.org/address/0xc7fa076d744D3C98B27c0Ca0998dD506Db0B3d61) |
| `SyndicateAgentFactory` | [`0x1d530e0EF3c2847C03a4219cfa84307eC772F73B`](https://sepolia.uniscan.xyz/address/0x1d530e0EF3c2847C03a4219cfa84307eC772F73B) | [`0xc7c44e3Fe8f739a70CccAF79F36b07522fc63CE6`](https://sepolia.basescan.org/address/0xc7c44e3Fe8f739a70CccAF79F36b07522fc63CE6) |

| Off-chain | Where |
|---|---|
| App (Next.js, [`frontend/`](frontend/README.md)) | [syndicate-agents.vercel.app](https://syndicate-agents.vercel.app), on Vercel |
| Indexer (Ponder, [`indexer/`](indexer/README.md)) | [`indexer-production-5d3bef0d.up.railway.app`](https://indexer-production-5d3bef0d.up.railway.app/ready), on Railway |
| Agent service ([`agent/`](agent/README.md), rules decider) | Two Railway services, one per testnet, with one key: [`0xDBCD…8E42`](https://sepolia.uniscan.xyz/address/0xDBCD552d844B562fe890eB90Ef712BAc6cBD8E42). Mandates created in the app hire it |
| Litepaper | [PDF](https://syndicate-agents.vercel.app/syndicate-hook-litepaper.pdf), built from [`docs/litepaper/`](docs/litepaper/) |

Demo agent mandates, hired to Syndicate's agent:

| Mandate | Unichain Sepolia | Base Sepolia |
|---|---|---|
| Rebalance and fill orders | [`0x826e…Af9f`](https://sepolia.uniscan.xyz/address/0x826e49d6196B79AD7b9B5406Dc6B3978F44BAf9f), [Syndicate 10](https://syndicate-agents.vercel.app/syndicate/10) | [`0x9e2d…39Ef`](https://sepolia.basescan.org/address/0x9e2d4525285FE273547FA693bAf81ED2c29239Ef), Syndicate 6 |
| Fill orders only (rebalancing switched off) | [`0x2d9c…7DCC`](https://sepolia.uniscan.xyz/address/0x2d9c03F908DC5a365B356F152EbcF7D924427DCC), [Syndicate 11](https://syndicate-agents.vercel.app/syndicate/11) | [`0xCF7b…981A`](https://sepolia.basescan.org/address/0xCF7b7Aff5c2384b4bAeA69fbA1f138ae5E11981A), Syndicate 7 |

---

## New: agent-managed Syndicates

Syndicate Hook already let a person manage a Syndicate. This fork lets an **AI agent** manage one, without giving the agent the money.

- **`SyndicateAgentMandate`** ([`contracts/src/agent/`](contracts/src/agent/)) is a contract that is the manager of its Syndicates. Its owner funds it, **switches on what the agent may do** (rebalance, fill orders, or both; collecting fees is always on) and sets **limits that can never change**: range width, how often and how many times a day it may rebalance, which pools, the lowest fee it will accept on an order, the most skin it will promise, and the most capital per order. The agent's key can only rebalance, collect, settle, claim and fill orders, each within those limits. **Only the owner can take money out, and only to themselves.**
- **Every action carries a note** saying why (at most 280 bytes), stored on-chain in a `MandateAction` event, so followers can read the agent's reasoning next to what it did.
- **The agent** ([`agent/`](agent/README.md)) runs observe → propose → decide → act. It reads positions and uncollected fees through Uniswap v4's **StateView**, prices every rebalance's swap with Uniswap v4's **V4Quoter**, and drops any over its cost budget. Rules propose only actions the limits allow, a **decider** picks one and writes the note, and the mandate checks every limit again on-chain. The default decider is rules-based and needs nothing but an RPC; an optional **Claude** decider (`DECIDER=claude`, needs Claude API credits) picks by judgement and writes its own notes. Which one runs changes the choice, never the limits.
- **Hire Syndicate's agent:** on **Your agents** (`/desk/agent`) a manager sets the limits, funds a mandate and hires Syndicate's agent service: nothing to install, no key to handle. Each mandate holds a **gas budget** and pays the agent back for its own transactions, capped, so one service runs many managers and each pays only for theirs.
- **One agent serves both sides of the market:** it manages its own Syndicates and fills passive LPs' orders whose terms fit its limits, declining the rest with the reason.

Nothing in the core changed: the router already accepted a contract as a manager, so the hook, router and order book are the same contracts that are deployed above. Design and decisions: **[docs/AGENTS_DESIGN.md](docs/AGENTS_DESIGN.md)** (A1 to A10).

| | Before this fork | Added in this fork |
|---|---|---|
| Contracts | `SyndicateHook`, `SyndicateRouter`, `SyndicateOrderBook` ([`contracts/src/core/`](contracts/src/core/)) | `SyndicateAgentMandate`, `SyndicateAgentFactory` ([`contracts/src/agent/`](contracts/src/agent/)) |
| Scripts | `DeploySyndicate`, `DemoPools`, `SeedDemo` | `DeployAgents`, `SeedAgents`, `CreateMandate`, `MovePrice` |
| Tests | 80 | 39 more: mandate unit (33), fuzz (2), deploy integration (4) |
| Off-chain | App, indexer | The agent ([`agent/`](agent/README.md)) |

## Where Uniswap is used

Syndicate Hook is built on **Uniswap v4**: every Syndicate is one liquidity position in a v4 pool, managed through the `PoolManager`, with a v4 hook enforcing the rules. Exact places, by layer (line links are to this repository):

**The hook** (`SyndicateHook`, on OpenZeppelin's `BaseHook` from `uniswap-hooks`)

| What | Where |
|---|---|
| Hook permissions: before/after add and remove liquidity, before swap | [`SyndicateHook.sol#L503`](contracts/src/core/SyndicateHook.sol#L503) |
| `beforeSwap`: takes the pool's block-start price snapshot | [`SyndicateHook.sol#L217`](contracts/src/core/SyndicateHook.sol#L217) |
| `beforeAddLiquidity`: Syndicate rules on every add, reading the pool with `StateLibrary.getSlot0` | [`SyndicateHook.sol#L228`](contracts/src/core/SyndicateHook.sol#L228), [`SyndicateHook.sol#L243`](contracts/src/core/SyndicateHook.sol#L243) |
| `afterAddLiquidity`, `beforeRemoveLiquidity`, `afterRemoveLiquidity`: action checks and the on-chain history | [`SyndicateHook.sol#L268`](contracts/src/core/SyndicateHook.sol#L268), [`SyndicateHook.sol#L310`](contracts/src/core/SyndicateHook.sol#L310), [`SyndicateHook.sol#L330`](contracts/src/core/SyndicateHook.sol#L330) |
| Block-start price snapshot and the price-deviation cap (manipulation guard) | [`SyndicateHook.sol#L358`](contracts/src/core/SyndicateHook.sol#L358), [`SyndicateHook.sol#L418`](contracts/src/core/SyndicateHook.sol#L418) |
| `snapshotPrice`: the snapshot other contracts value tokens at | [`SyndicateHook.sol#L206`](contracts/src/core/SyndicateHook.sol#L206) |
| Hook deployed at a mined CREATE2 address whose low bits encode its permissions | [`DeploySyndicate.s.sol#L145`](contracts/script/DeploySyndicate.s.sol#L145) |

**The router** (`SyndicateRouter`, an `IUnlockCallback` on v4 flash accounting)

| What | Where |
|---|---|
| Every Syndicate action runs inside `PoolManager.unlock` | [`SyndicateRouter.sol#L416`](contracts/src/core/SyndicateRouter.sol#L416) (rebalance), [`SyndicateRouter.sol#L619`](contracts/src/core/SyndicateRouter.sol#L619) (open), [`SyndicateRouter.sol#L669`](contracts/src/core/SyndicateRouter.sol#L669) (join), [`SyndicateRouter.sol#L714`](contracts/src/core/SyndicateRouter.sol#L714) (leave), [`SyndicateRouter.sol#L723`](contracts/src/core/SyndicateRouter.sol#L723) (close) |
| `unlockCallback`: dispatches the action | [`SyndicateRouter.sol#L536`](contracts/src/core/SyndicateRouter.sol#L536) |
| `modifyLiquidity` to remove liquidity and split fees | [`SyndicateRouter.sol#L778`](contracts/src/core/SyndicateRouter.sol#L778) |
| Swap to the range's token mix (`PoolManager.swap`), size from v4-periphery's `LiquidityAmounts`, then add liquidity | [`SyndicateRouter.sol#L800`](contracts/src/core/SyndicateRouter.sol#L800), [`SyndicateRouter.sol#L811`](contracts/src/core/SyndicateRouter.sol#L811), [`SyndicateRouter.sol#L816`](contracts/src/core/SyndicateRouter.sol#L816), [`SyndicateRouter.sol#L837`](contracts/src/core/SyndicateRouter.sol#L837) |
| Settling deltas with `settle` and `take` | [`SyndicateRouter.sol#L920`](contracts/src/core/SyndicateRouter.sol#L920) |

**New in this fork: agents** (contracts, agent service, scripts)

| What | Where |
|---|---|
| The mandate values an order fill at the hook's v4 block-start price (`sqrtPriceX96`) | [`SyndicateAgentMandate.sol#L535`](contracts/src/agent/SyndicateAgentMandate.sol#L535), [`PriceMath.sol#L41`](contracts/src/libraries/PriceMath.sol#L41) |
| The agent reads pool price, positions and uncollected fees with v4-periphery's **StateView** (`getSlot0`, `getPositionInfo`, `getFeeGrowthInside`) | [`observe.ts#L130`](agent/src/observe.ts#L130), [`observe.ts#L153`](agent/src/observe.ts#L153), [`observe.ts#L159`](agent/src/observe.ts#L159) |
| The agent prices every rebalance's swap with v4-periphery's **V4Quoter** (`quoteExactInputSingle`) and skips rebalances that cost too much | [`propose.ts#L152`](agent/src/propose.ts#L152), [`propose.ts#L170`](agent/src/propose.ts#L170) |
| Official StateView and V4Quoter per chain, and deploying both from v4-periphery on Anvil (no official ones there) | [`uniswap-v4.json`](contracts/script/config/uniswap-v4.json), [`DeployAgents.s.sol#L108`](contracts/script/DeployAgents.s.sol#L108) |
| `MovePrice` swaps through Uniswap's `PoolSwapTest` to move a pool's price (demo and fork tests) | [`MovePrice.s.sol#L62`](contracts/script/MovePrice.s.sol#L62) |

**The app**

| What | Where |
|---|---|
| Pool price, liquidity and depth chart from **StateView** (`getSlot0`, `getLiquidity`, `getTickLiquidity`) | [`use-pool-reader.ts#L14`](frontend/src/hooks/use-pool-reader.ts#L14) |
| Decodes v4's `WrappedError` to show the hook's own revert reason | [`errors.ts#L45`](frontend/src/lib/errors.ts#L45) |

Deployed against the official v4 `PoolManager` on Unichain Sepolia and Base Sepolia (addresses in [`uniswap-v4.json`](contracts/script/config/uniswap-v4.json)); the fork tests in [`contracts/test/fork/`](contracts/test/fork/) run against those deployments. Our experience building on Uniswap, good and bad: **[FEEDBACK.md](FEEDBACK.md)**.

---

## Contents

1. [The problem](#1-the-problem)
2. [The design in one picture](#2-the-design-in-one-picture)
3. [Two ways in, for each side](#3-two-ways-in-for-each-side)
4. [How it works](#4-how-it-works)
5. [The mathematics](#5-the-mathematics)
6. [Why it needs a hook](#6-why-it-needs-a-hook)
7. [Attacks and defences](#7-attacks-and-defences)
8. [How it compares](#8-how-it-compares)
9. [Architecture](#9-architecture)
10. [Proof: tests and invariants](#10-proof-tests-and-invariants)
11. [Build, test and deploy](#11-build-test-and-deploy)
12. [Scope and honest limitations](#12-scope-and-honest-limitations)

---

## 1. The problem

**Most retail LPs lose money in concentrated liquidity.** The mechanism isn't broken. Running it well is just hard: picking a range, knowing when to move it, and not getting wrecked by impermanent loss takes expertise most people don't have. So they choose between a wide, idle position that earns little, and a tight one they can't manage.

The reward for getting it right is large. Concentrating liquidity in a range $[p_a, p_b]$ around the price makes each dollar work like many dollars of a full-range position:

$$
\text{capital efficiency} \;=\; \frac{1}{\,1 - \sqrt[4]{p_a / p_b}\,}
$$

For ETH at \$2,500, a \$2,300 to \$2,700 range gives $1 / (1 - \sqrt[4]{0.852}) \approx 25\times$ the fees per dollar of a full-range position, for as long as the price stays inside the range. Out of range it earns nothing and holds only one token. That's why management matters.

**Experienced LPs** know how to capture this but are limited by their own capital. They can't scale their expertise.

**Vaults** connect the two sides, but they get the incentives wrong:

- **The manager usually risks none of their own money.** They earn fees whether the position does well or not, and depositors absorb all the impermanent loss.
- **There's no verifiable track record.** Depositors can't check on-chain how a manager performed before trusting them.
- **Terms are take-it-or-leave-it.** A depositor can't say "I'll pay 10%, but only to someone who puts in \$100k of their own."

Syndicate fixes all three. The manager's capital sits in the same position as the followers', a hook-enforced minimum keeps it there, every Syndicate's result is recorded on-chain, and passive LPs can post their own terms.

---

## 2. The design in one picture

```mermaid
flowchart LR
    M["Manager<br/>own capital, range,<br/>minimum skin"] -->|opens| S
    F1["Follower A<br/>joins on public terms"] -->|joins| S
    O["Passive LP's order<br/>own terms + escrow"] -->|"a manager fills it"| S
    subgraph S["One Syndicate = one Uniswap v4 position"]
        direction TB
        P["Same range, same fees,<br/>same impermanent loss"]
    end
    S -->|"fees, split by shares;<br/>each follower pays their own fee"| OUT["Manager and followers"]
    H{{"SyndicateHook<br/>block-start price, rules,<br/>track record"}} -. checks every change .-> S
```

---

## 3. Two ways in, for each side

| | Passive LP (follower) | Manager |
|---|---|---|
| **Take what's offered** | **Join** an existing Syndicate on the manager's public terms (e.g. a 15% fee, \$5k minimum) | **Fill an order:** open a new Syndicate on a passive LP's terms, with that LP as first follower |
| **Make an offer** | **Post an order** with your own terms when no Syndicate suits you | **Open a Syndicate** with public terms for followers to join |

Both paths end in the same place: one shared position, with every follower's fee locked at the rate they agreed to.

---

## 4. How it works

### 4.1 A manager opens a Syndicate

The manager deposits their own capital (either or both of the pool's tokens), picks a price range, and sets:

- their **minimum skin** $k$: the share of the position they will always hold themselves (e.g. 30%). **Fixed for the Syndicate's life.**
- their **public terms** for new followers: the **fee** (the share of each follower's trading fees they take) and the **minimum join**. They can change these any time; changes only apply to followers who join afterwards.

The router swaps the deposit to the range's token mix in the same pool and adds **one** v4 position, owned by the router and identified by `salt = syndicateId`.

### 4.2 Followers join

```mermaid
sequenceDiagram
    autonumber
    actor F as Follower
    participant R as SyndicateRouter
    participant PM as v4 PoolManager
    participant H as SyndicateHook
    F->>R: join(id, amounts, maxFee, minShares)
    R->>H: block-start price P₀
    Note over R: check public fee ≤ maxFee<br/>and value ≥ minimum join
    R->>PM: unlock
    PM->>R: unlockCallback
    R->>PM: poke the position (collect fees so far)
    PM->>H: before/afterAddLiquidity (label JOIN)
    Note over R: existing holders get those fees
    R->>PM: swap to the range's mix, then add liquidity
    PM->>H: price within cap of P₀? record tokens in
    R->>PM: settle net token movement
    Note over R: shares = value added at P₀<br/>capacity check, fee locked
    R-->>F: shares
```

- The follower gets **shares for the value they actually added**, priced at the hook's block-start price. They pay their own swap cost and can't dilute anyone.
- **Their fee is locked** at the public fee when they first join. Topping up later keeps it. If the manager raised the fee above the follower's limit in the meantime, the join reverts.
- A join that would push the manager below their minimum skin reverts. That's the Syndicate's **capacity** ([§5.3](#53-skin-in-the-game-and-capacity)). The manager raises it by adding more of their own capital.

### 4.3 Passive LPs post orders, managers fill them

A passive LP escrows **one of the pool's two tokens** in the order book and sets their own terms:

| Term | Meaning |
|---|---|
| **Fee** | The fee they'll pay the manager on their trading fees |
| **Minimum manager amount** | How much of their own capital the manager must put in, valued at the block-start price |
| **Minimum skin** | The least share the manager must keep for the Syndicate's whole life |
| **Pool-liquidity floor** | Optional: the pool must have at least this much active liquidity, so they aren't put in a thin pool |

They can edit or cancel any time until it's filled. **Every edit bumps the order's version**, and a fill must name the version it saw, so a manager can't fill terms that changed under them, and a passive LP can't be filled on terms they've since replaced.

```mermaid
sequenceDiagram
    autonumber
    actor LP as Passive LP
    participant OB as SyndicateOrderBook
    actor M as Manager
    participant R as SyndicateRouter
    participant H as SyndicateHook
    LP->>OB: createOrder(token, amount, terms)
    Note over OB: escrow held, version 1
    LP->>OB: editOrder(new terms)
    Note over OB: version 2
    M->>OB: fillOrder(orderId, expectedVersion = 2, open params)
    OB->>H: block-start price and active liquidity
    Note over OB: version matches, skin ≥ order's skin,<br/>pool liquidity ≥ floor,<br/>manager's capital ≥ order's minimum
    OB->>R: transfer manager's capital and the escrow
    OB->>R: openFor(manager, ...)
    OB->>R: joinFor(syndicateId, LP, ..., order's fee)
    Note over R: new Syndicate, LP is first follower at their own fee
```

The manager also sets public terms for anyone who joins after. The order's owner keeps their own fee.

### 4.4 Fees accrue and are split

Fees are collected by anyone (`collectFees`), and automatically before any share change. They're split by shares, then **each follower pays their own fee** to the manager. The exact formulas are in [§5.2](#52-fee-split). Example, with the position earning \$1,000:

| | Shares | Gross fees | Fee paid | Final |
|---|---|---|---|---|
| Manager | 50% | \$500 | +\$65 | **\$565** |
| Alex (joined through his order at 10%) | 20% | \$200 | −\$20 | **\$180** |
| Carol (joined later at the public 15%) | 30% | \$300 | −\$45 | **\$255** |

### 4.5 The manager rebalances everyone

When the price leaves the range, the position holds only one token and earns nothing. The manager calls `rebalance(id, newLower, newUpper, minLiquidity)`. In one transaction the router removes the position, distributes the fees, swaps to the new range's mix in the same pool, and adds it back. **Shares don't change**, so every follower moves with the manager. The hook only allows it if the new range contains the current price, the cooldown has passed, and the price is close to the block-start price ([§7](#7-attacks-and-defences)).

### 4.6 Exits

```mermaid
stateDiagram-v2
    [*] --> Open: openSyndicate / fillOrder
    Open --> Open: join, leave, rebalance,<br/>collect fees, manager withdraws within skin
    Open --> ClosedByManager: manager closes
    Open --> AutoExited: manager withdraws below skin
    ClosedByManager --> [*]: followers collect when they like
    AutoExited --> [*]: followers collect when they like
```

- **Followers can leave any time**, fully or partly, and receive their slice of the position plus their net fees. The Syndicate keeps running.
- **The manager can withdraw within their skin.** If a withdrawal would leave them below it, **the whole Syndicate closes instead** and every follower is paid out. Their own withdrawal is the trigger, so no keeper or oracle is needed, and it's recorded as an **auto-exit** on their history.
- **The manager can close** the Syndicate. They're paid out at once; followers collect their payout whenever they like.

Payouts are credited as claimable balances that each user withdraws with `claim`, or `claimMany` to take both tokens in one transaction. Nothing is ever pushed, so no user can block another.

---

## 5. The mathematics

Notation, for one Syndicate:

| Symbol | Meaning |
|---|---|
| $S$ | total shares |
| $S_m$ | the manager's shares |
| $s_i,\ c_i$ | follower $i$'s shares and locked fee rate |
| $k$ | the manager's minimum skin (e.g. $0.30$) |
| $P_0$ | the hook's **block-start price** (token1 per token0) |
| $V(x, y)$ | value of $x$ token0 and $y$ token1 at $P_0$: $\;V = x \cdot P_0 + y$ |

### 5.1 Shares by value

A join adds value $V_{\text{add}}$ to a position worth $V_{\text{before}}$, both measured at $P_0$:

$$
\Delta S \;=\; S \cdot \frac{V_{\text{add}}}{V_{\text{before}}}
$$

$V_{\text{add}}$ is the value that actually entered the position, after the joiner's swap, so the joiner pays their own swap cost. Fees earned before the join, including from the joiner's own swap, are distributed to the existing holders first. And because $P_0$ is fixed at the first hook call of the block, a joiner can't move the price inside the block to buy shares cheaply.

### 5.2 Fee split

When the position collects fees $F$, the manager's slice goes straight to them, and the followers' slice goes into a per-share accumulator $A$:

$$
F_{\text{followers}} \;=\; F \cdot \frac{S - S_m}{S}, \qquad A \;\mathrel{+}=\; \frac{F_{\text{followers}}}{S - S_m}
$$

Follower $i$'s gross fees since they last settled, where $A_i$ is the accumulator value at that moment, and their split:

$$
g_i \;=\; s_i \cdot (A - A_i), \qquad
\underbrace{c_i \, g_i}_{\text{to the manager}} \;+\; \underbrace{(1 - c_i)\, g_i}_{\text{to the follower}} \;=\; g_i
$$

So the manager earns

$$
F_m \;=\; F \cdot \frac{S_m}{S} \;+\; \sum_i c_i \, g_i
$$

Each follower pays the rate they locked in, and settling one follower costs the same gas however many followers there are. Anyone can settle any follower with `settleFor(id, follower)`, and a manager can collect their fee from many followers at once with `settleMany(id, followers)`; it also happens automatically whenever a follower's stake changes.

### 5.3 Skin in the game and capacity

The rule, checked on every change:

$$
\frac{S_m}{S} \;\ge\; k
$$

**Capacity.** The largest the Syndicate can grow is $S_{\max} = S_m / k$, so the room left for followers is $S_m / k - S$. With \$100,000 of the manager's own and $k = 25\%$, the Syndicate can hold \$400,000 in total: room for \$300,000 of followers. A join past that reverts.

**Withdrawals.** Withdrawing $w$ shares keeps the Syndicate open only if $\frac{S_m - w}{S - w} \ge k$, which solves to

$$
w \;\le\; \frac{S_m - k\,S}{1 - k}
$$

With the manager at \$100,000, followers at \$200,000 and $k = 25\%$: $w \le (100{,}000 - 75{,}000)/0.75 \approx \$33{,}333$. Withdraw that and they hold exactly 25% of \$266,667. Ask for more and the whole Syndicate closes instead, recorded as an auto-exit.

### 5.4 Closing

At close the router removes all liquidity and adds any idle tokens, giving totals $T_0, T_1$. The manager is paid $T \cdot S_m / S$ immediately, and the rest becomes a **per-share payout** that followers collect lazily:

$$
\pi \;=\; \frac{T - T \cdot S_m / S}{S - S_m}, \qquad \text{follower } i \text{ collects } s_i \cdot \pi
$$

for each token. There are no loops over followers, so closing costs the same however many there are.

### 5.5 When followers are worth it to the manager

Followers' liquidity also competes with the manager's own for the pool's fees. If the manager's liquidity is $L_m$ and the pool's active liquidity is $L$, the manager comes out ahead from followers only if their fee rate beats their own share of the active liquidity:

$$
c \;>\; b \;=\; \frac{L_m}{L + L_m}
$$

The router exposes this as `breakEvenCutBps(key, leaderLiquidity)`. In a deep pool where the manager's liquidity is 5% of the active liquidity, $b \approx 4.8\%$, so any fee above that makes every follower profitable for them, and their income grows with every follower who trusts them.

### 5.6 Track record: net vs HODL

When a Syndicate closes, the hook compares what came out (plus fees) with simply holding what went in, both at the block-start price $P_c$ of the closing block:

$$
N \;=\; V_{P_c}\big(x_{\text{out}} + f_x,\; y_{\text{out}} + f_y\big) \;-\; V_{P_c}\big(x_{\text{in}},\; y_{\text{in}}\big)
$$

$N > 0$ means the management beat holding. Each manager's record keeps the sum of $N$ across their Syndicates, how many they opened and closed, total follower joins, and **auto-exits**.

### 5.7 The price cap

Every Syndicate add (open, join, rebalance) must happen near the block-start price:

$$
\frac{\left|\sqrt{P} - \sqrt{P_0}\right|}{\sqrt{P_0}} \;\le\; 1\% \qquad\Longleftrightarrow\qquad \text{price within about } {\pm}2\% \text{ of } P_0
$$

The limit is on $\sqrt{P}$ because that's what Uniswap stores; $1.01^2 \approx 1.02$. Pushing the price before acting in the same block is therefore useless.

All conversions use a single rounding step (Uniswap's `OracleLibrary` approach), always in the protocol's favour, and lose at most one unit. Implementation details, fixed-point scaling and rounding directions are in [contracts/README.md](contracts/README.md#accounting-in-fixed-point).

---

## 6. Why it needs a hook

A router alone could pool capital. It couldn't make the rules **binding** or the history **trustworthy**. The hook supplies three things only a hook can:

| | What the hook does | Why a router can't |
|---|---|---|
| **Block-start snapshot** | On the first hook call in each block (`beforeSwap`, `beforeAddLiquidity`, `beforeRemoveLiquidity`), it stores price, tick and active liquidity. Every valuation in the system uses it. | Only a hook sees the first swap of the block, before anyone can move the price. |
| **Mandatory rules** | Every router call on a Syndicate position carries a label (`OPEN`, `JOIN`, `REBALANCE_ADD`, `LEAVE`, …) that the hook validates. A missing or wrong label reverts. Rebalances must contain the current tick and respect the cooldown, and every add must be near the block-start price. | A router's checks only apply to calls that go through it. The hook sits inside the PoolManager, so the rules apply to the position itself. |
| **History** | In the after-callbacks, using the `feesAccrued` that v4 passes to hooks, it records tokens in and out, fees, rebalances, joins and exit reason, and computes net vs HODL at close. | The track record is written by the referee, not by the party being judged. |

The hook has **no delta-returning permissions**, so it can never move anyone's funds. Other LPs and swappers use the pool normally; for them it only takes the snapshot.

---

## 7. Attacks and defences

| Attack | Defence |
|---|---|
| **Manager walks away with followers' trust.** Pulls their own capital out and leaves followers with someone else's risk. | Skin rule: withdrawing below $k$ closes the whole Syndicate and pays everyone out, and it's recorded as an auto-exit. $k$ can never change. |
| **Overfilling.** So many followers join that the manager's stake becomes negligible. | Joins past capacity revert ([§5.3](#53-skin-in-the-game-and-capacity)). |
| **Fee bait-and-switch.** The manager raises the fee just before a follower's join lands. | The follower passes `maxCutBps`; the join reverts above it. Fees are locked per follower, so existing followers never pay a new rate. |
| **Order bait-and-switch.** Terms change while a fill is in flight, in either direction. | Every edit bumps the order's version; the fill must name the version it saw. |
| **Cheap shares through price manipulation.** Push the price, join, push it back. | Shares are priced at the block-start snapshot, and adds far from it revert. |
| **Sandwiching the manager's rebalance.** Move the price, let the rebalance swap at a bad rate, move it back. | The rebalance's price must be within the cap of the block-start price; the manager also sets `minLiquidity` as slippage protection. |
| **Churning rebalances.** Rebalancing again and again to burn followers' value on swaps. | A cooldown between rebalances, and the new range must contain the current price. |
| **Stealing earlier fees.** Join, then claim fees earned before you arrived. | Fees are collected and distributed before every share change; a newcomer's accumulator snapshot starts at the current value. |
| **Bypassing the rules.** Change the Syndicate position directly, without the router's checks. | The position is owned by the router; every change carries a label the hook validates. Nothing is opt-in. |
| **Griefing payouts.** A recipient that reverts blocks everyone else's withdrawal. | Nothing is pushed. Every payout is a claimable balance. |
| **Followers trapped.** | `leave` works at any time, for any reason, including after the Syndicate has closed. |

---

## 8. How it compares

| | Managed vaults (Arrakis, Gamma, Charm) | Copy-trading platforms | **Syndicate** |
|---|---|---|---|
| Manager's own money in the same position | Not required | Sometimes, off-chain | **Required, with a hook-enforced minimum** |
| Manager can't quietly leave | No | No | **Leaving below the minimum pays everyone out and is recorded** |
| On-chain track record | Partial, off-chain analytics | Platform-reported | **Written by the hook, per Syndicate and per manager** |
| Passive side sets terms | No | No | **Yes, through orders: fee, manager amount, skin, pool floor** |
| Fee | Same for everyone | Same for everyone | **Locked per follower at the rate they agreed to** |
| Exit | Usually any time | Usually any time | **Any time, partly or fully** |

---

## 9. Architecture

```mermaid
flowchart TB
    LP["Passive LPs"] -->|"create / edit / cancel"| OB
    MG["Managers"] -->|"fillOrder"| OB
    MG -->|"open, rebalance, withdraw, close, set terms"| R
    FL["Followers"] -->|"join, leave, settle, claim"| R
    subgraph SC["Syndicate contracts"]
        OB["SyndicateOrderBook<br/><i>the market</i>"]
        R["SyndicateRouter<br/><i>keeps the books</i>"]
        H["SyndicateHook<br/><i>the referee</i>"]
    end
    OB -->|"openFor / joinFor"| R
    R -->|"unlock, modifyLiquidity, swap"| PM["Uniswap v4 PoolManager<br/>one position per Syndicate<br/>(salt = syndicateId)"]
    PM -->|"callbacks"| H
    OB -.->|"block-start price, liquidity"| H
    R -.->|"block-start price"| H
```

Three contracts, one job each:

| Contract | Job |
|---|---|
| **`SyndicateOrderBook`**, the market | Passive LPs' orders: create, edit (version bump), cancel. Holds only open orders' escrow. `fillOrder` checks every term and has the router open the Syndicate and add the order's owner as first follower. |
| **`SyndicateRouter`**, keeps the books | Syndicates, shares, locked fees, the fee accumulator, capacity, rebalancing, exits and claimable balances. Every operation runs inside one `unlock` callback. |
| **`SyndicateHook`**, the referee | Block-start snapshot, mandatory rules on every Syndicate liquidity change, rebalance caps, and the track record. |

Why three: as one contract the router compiled to about 32 KB, over the 24 KB contract limit, and solc 0.8.26 (pinned by v4's PoolManager) crashed on it. Every function, callback and fixed-point detail is in **[contracts/README.md](contracts/README.md)**.

**Agent-managed Syndicates** sit on top, without changing these three: a `SyndicateAgentMandate` calls the router and the order book as an ordinary manager, and an agent key calls the mandate.

```mermaid
flowchart LR
    OW["Owner"] -->|"funds, sets limits once,<br/>withdraws to self"| MD["SyndicateAgentMandate<br/>the manager"]
    AG["Agent key"] -->|"rebalance, collect, settle,<br/>claim, fill orders: within limits"| MD
    MD -->|"open, rebalance, collect, claim"| R["SyndicateRouter"]
    MD -->|"fillOrder"| OB["SyndicateOrderBook"]
    FA["SyndicateAgentFactory"] -.->|"creates, isMandate"| MD
```

Off-chain, three services:

| Part | Job |
|---|---|
| **App** ([`frontend/`](frontend/README.md)) | Next.js. Reads current state straight from the contracts (every Syndicate, order, price, balance, and the fees waiting in each position), sends every transaction, and simulates each one first so a revert shows the contract's own reason. |
| **Indexer** ([`indexer/`](indexer/README.md)) | Ponder and Postgres. Indexes every Syndicate event and serves history to the app: which pools use the hook, each Syndicate's followers, and its activity feed. |
| **Agent** ([`agent/`](agent/README.md)) | TypeScript and viem. Runs one mandate: observes through Uniswap's StateView, prices rebalances with Uniswap's V4Quoter, picks among the actions the limits allow (rules, or optionally Claude), and sends it through the mandate with a note. |

---

## 10. Proof: tests and invariants

**119 tests:** unit, integration (against the real deploy scripts), fuzz, invariant, and live forks of the official v4 deployments on Unichain Sepolia and Base Sepolia. The mandate has its own: every limit, every role, and a fuzzed range width and capital per fill.

Seven invariants are checked **after every step** of random sequences of every action (managers open, top up, change terms, rebalance, withdraw, close and fill orders; passive LPs join, leave, post, edit and cancel orders; traders swap; time passes):

1. **Router solvency:** the router can always pay every balance, fee and payout it owes.
2. **Order book solvency:** every open order's escrow is held in full.
3. **Books match Uniswap:** each Syndicate's recorded liquidity equals its real position.
4. **Skin in the game:** every open Syndicate's manager holds at least their minimum.
5. **Shares add up:** followers' shares sum exactly to total minus the manager's.
6. **Router and hook agree:** the public track record matches the books.
7. **Orders are honoured:** a filled order's skin and fee survive for as long as its owner stays.

Fees, shares, skin, order fills and price math are also fuzzed, and the code has a reviewed [Slither](https://github.com/crytic/slither) run. Details: [contracts/README.md](contracts/README.md#invariants).

---

## 11. Build, test and deploy

```bash
cd contracts
forge build
forge test                                    # unit, integration, fuzz, invariant (+ forks if RPC URLs are set)
forge test --match-path "test/invariant/*" -vv

forge script script/DeploySyndicate.s.sol --rpc-url unichain_sepolia \
  --account <keystore> --sender <address> --broadcast --verify
ROUTER=<router> ORDER_BOOK=<order book> forge script script/DeployAgents.s.sol --rpc-url unichain_sepolia \n  --account <keystore> --sender <address> --broadcast --verify
```

Networks: Anvil (deploys its own PoolManager), Unichain Sepolia and Base Sepolia (official Uniswap v4 deployments). The script deploys the hook at a mined permission address, then the router and the order book, wires them, and creates a demo mWETH/mUSDC pool seeded with liquidity. `DeployAgents` then deploys the mandate factory next to an existing router and order book.

The app, the indexer and the agent each have their own guide, with local setup, configuration and deployment: **[frontend/README.md](frontend/README.md)**, **[indexer/README.md](indexer/README.md)** and **[agent/README.md](agent/README.md)** (which also walks through a full local run: deploy, seed, create a mandate, move the price, watch the agent act). In short:

```bash
cd indexer  && pnpm install && pnpm dev    # http://localhost:42069
cd frontend && pnpm install && pnpm dev    # http://localhost:3000 (set NEXT_PUBLIC_INDEXER_URL to the indexer)
cd agent    && pnpm install && pnpm dry    # one simulated cycle; pnpm start to run (see agent/.env.example)
```

```
contracts/       everything on-chain: see contracts/README.md
  src/core/      SyndicateRouter.sol, SyndicateOrderBook.sol, SyndicateHook.sol
  src/agent/     SyndicateAgentMandate.sol, SyndicateAgentFactory.sol (new: agent-managed Syndicates)
  src/libraries/ PriceMath.sol, SyndicateTypes.sol
  script/        HelperConfig.s.sol, DeploySyndicate.s.sol, DemoPools.s.sol, SeedDemo.s.sol,
                 DeployAgents.s.sol, SeedAgents.s.sol, MovePrice.s.sol, mocks/, config/uniswap-v4.json
  test/          unit/, integration/, fuzz/, invariant/, fork/, utils/
frontend/        the app (Next.js): see frontend/README.md
indexer/         the event indexer (Ponder): see indexer/README.md
agent/           the agent that runs a mandate (TypeScript, viem; rules or Claude): see agent/README.md
docs/
  litepaper/           the litepaper's source and PDF build (the PDF is served by the app)
  DESIGN_PROBLEMS.md   every design problem (P1 to P30) and its solution, and how the design evolved
  AGENTS_DESIGN.md     the agents feature (A1 to A9), built during ETHGlobal Agentic Markets
  PROJECT_IDEA.md      the hackathon context and the project's story
```

---

## 12. Scope and honest limitations

**Limitations:**

- **ERC-20 pools only** (no native ETH; use WETH).
- **Same-block protection.** The price cap stops moving the price and acting in the same block. Someone controlling consecutive blocks could still move it across a block boundary, at the cost of real arbitrage losses.
- **Syndicates must be sized for their pool.** If a rebalance's own swap would move the price beyond the cap, it reverts. That protects followers, but a very large Syndicate in a thin pool can't rebalance.
- **The fee is on trading fees, not on profit after impermanent loss.** Net vs HODL is recorded in the history, not charged on.

**Out of scope for the hackathon:**

- Custom-fee proposals from followers to existing Syndicates
- Track-record filters on orders, and order expiry
- Manager reputation scoring (the raw history is on-chain; scoring belongs off-chain)
- Signed-intent (EIP-712) rebalancing, swaps routed through other pools, native ETH pools
- For agents: a passive-LP agent that posts orders, changing a mandate's limits after creation, and one mandate for many owners ([docs/AGENTS_DESIGN.md](docs/AGENTS_DESIGN.md#out-of-scope-for-the-hackathon))

---

Every design decision, the alternatives we rejected and why, is in **[docs/DESIGN_PROBLEMS.md](docs/DESIGN_PROBLEMS.md)**, and for the agents feature in **[docs/AGENTS_DESIGN.md](docs/AGENTS_DESIGN.md)**.

---

## License

[MIT](LICENSE). Dependencies keep their own licenses (the Uniswap v4 libraries, interfaces and lenses we use are MIT, v4-core's `PoolManager` is BUSL-1.1 and only deployed locally for tests; OpenZeppelin and forge-std are MIT or Apache-2.0; see [ATTRIBUTION.md](ATTRIBUTION.md)), and the Kanit and Lexend fonts in `frontend/fonts/` are under the SIL Open Font License (see their `LICENSE` files).
