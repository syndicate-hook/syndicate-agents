# Syndicate Contracts

The smart contracts behind **Syndicate**, a market for Uniswap v4 liquidity management with skin in the game. For what Syndicate is and how it works for users, see the [root README](../README.md); for every design decision and why, see [DESIGN_PROBLEMS.md](../docs/DESIGN_PROBLEMS.md).

Built with [Foundry](https://book.getfoundry.sh/) on [Uniswap v4](https://github.com/Uniswap/v4-core) and [OpenZeppelin Uniswap Hooks](https://github.com/OpenZeppelin/uniswap-hooks). The formulas behind shares, fees, skin and the track record are explained with worked examples in the [root README](../README.md#5-the-mathematics); this file covers how the contracts implement them.

---

## Contents

- [Deployments](#deployments)
- [Architecture](#architecture)
- [Core contracts](#core-contracts)
- [Agent contracts](#agent-contracts)
- [Key mechanics](#key-mechanics)
- [Operations and hook labels](#operations-and-hook-labels)
- [Accounting in fixed point](#accounting-in-fixed-point)
- [Scripts](#scripts)
- [Tests](#tests)
- [Invariants](#invariants)
- [Static analysis](#static-analysis)
- [Configuration](#configuration)
- [Known limitations](#known-limitations)

---

## Deployments

| Contract | Unichain Sepolia (1301) | Base Sepolia (84532) |
|---|---|---|
| `SyndicateHook` | [`0xbd1849333006a7c45315C181A8e0935fCA674f80`](https://sepolia.uniscan.xyz/address/0xbd1849333006a7c45315C181A8e0935fCA674f80) | [`0xFD2C0cD443A4B2cA2A2f9bB29f5f7939DD61Cf80`](https://sepolia.basescan.org/address/0xFD2C0cD443A4B2cA2A2f9bB29f5f7939DD61Cf80) |
| `SyndicateRouter` | [`0xc97FE5b087f87f861C1c4406BE3BDEdB3A253084`](https://sepolia.uniscan.xyz/address/0xc97FE5b087f87f861C1c4406BE3BDEdB3A253084) | [`0x69e3432F8B68D60126584DBf3a3B8e7b717cc32e`](https://sepolia.basescan.org/address/0x69e3432F8B68D60126584DBf3a3B8e7b717cc32e) |
| `SyndicateOrderBook` | [`0x452A5709ed3dDDABfE0e0393f0ab5476e5f3105D`](https://sepolia.uniscan.xyz/address/0x452A5709ed3dDDABfE0e0393f0ab5476e5f3105D) | [`0xc7fa076d744D3C98B27c0Ca0998dD506Db0B3d61`](https://sepolia.basescan.org/address/0xc7fa076d744D3C98B27c0Ca0998dD506Db0B3d61) |
| `SyndicateAgentFactory` | [`0x1d530e0EF3c2847C03a4219cfa84307eC772F73B`](https://sepolia.uniscan.xyz/address/0x1d530e0EF3c2847C03a4219cfa84307eC772F73B) | [`0xc7c44e3Fe8f739a70CccAF79F36b07522fc63CE6`](https://sepolia.basescan.org/address/0xc7c44e3Fe8f739a70CccAF79F36b07522fc63CE6) |
| Demo `mWETH` (18 decimals) | [`0x96181Af1EB359205A4f40bd557b358013B190E49`](https://sepolia.uniscan.xyz/address/0x96181Af1EB359205A4f40bd557b358013B190E49) | [`0xb819EC67b6e1d06A66F01B692DA707ccC844e45F`](https://sepolia.basescan.org/address/0xb819EC67b6e1d06A66F01B692DA707ccC844e45F) |
| Demo `mUSDC` (6 decimals) | [`0x17Fc5887CEcaa0B7E99fF07Da04bDe516A35DD4A`](https://sepolia.uniscan.xyz/address/0x17Fc5887CEcaa0B7E99fF07Da04bDe516A35DD4A) | [`0x9E3EA28542fD36B062ac768037fFb93708529Ad1`](https://sepolia.basescan.org/address/0x9E3EA28542fD36B062ac768037fFb93708529Ad1) |
| Demo `mWBTC` (8 decimals) | [`0x1A59E62F60985310EA96Be74DED1814AEcae4b54`](https://sepolia.uniscan.xyz/address/0x1A59E62F60985310EA96Be74DED1814AEcae4b54) | [`0xF45cB4Cf754425a91979e098eC78b6d8D8a6d97D`](https://sepolia.basescan.org/address/0xF45cB4Cf754425a91979e098eC78b6d8D8a6d97D) |
| Demo `mUNI` (18 decimals) | [`0x8047b4B07d1597Fbc158fD57A638636d8190A8f1`](https://sepolia.uniscan.xyz/address/0x8047b4B07d1597Fbc158fD57A638636d8190A8f1) | [`0x18468D59E9F34544FFF90a8b011Fd67B176193A0`](https://sepolia.basescan.org/address/0x18468D59E9F34544FFF90a8b011Fd67B176193A0) |
| Demo `mLINK` (18 decimals) | [`0xe2bB3C5074A85fe87CbE63DFc16d9802F6AbAD49`](https://sepolia.uniscan.xyz/address/0xe2bB3C5074A85fe87CbE63DFc16d9802F6AbAD49) | [`0x302277b9fE2Bde456595AC7C8E5970d854c83C34`](https://sepolia.basescan.org/address/0x302277b9fE2Bde456595AC7C8E5970d854c83C34) |
| Demo `mARB` (18 decimals) | [`0xA8bb0284A67e81b4E5Abfa5E56d81cc2c8C9348f`](https://sepolia.uniscan.xyz/address/0xA8bb0284A67e81b4E5Abfa5E56d81cc2c8C9348f) | [`0x9503E70CFe146B04281e925E8B735DFF0bbA3541`](https://sepolia.basescan.org/address/0x9503E70CFe146B04281e925E8B735DFF0bbA3541) |

Deployed 2026-12-01 with `DeploySyndicate.s.sol`, all verified. The broadcast logs are in `broadcast/DeploySyndicate.s.sol/<chainId>/`.

Demo pools (2026-12-02, `DemoPools.s.sol`), all using the Syndicate hook, on both chains: mWETH/mUSDC 0.3% (the original) and 0.05%, mWBTC/mUSDC 0.3%, mUNI/mWETH 0.3%, mLINK/mUSDC 0.3% and mARB/mUSDC 1%. Each has six layered positions from ±1% to ±40% around its price, so depth peaks at the price like a real pool. Every demo token is freely mintable from the app's "Get test tokens".

Uniswap v4 contracts used (official deployments, see [`script/config/uniswap-v4.json`](script/config/uniswap-v4.json)):

| | Unichain Sepolia | Base Sepolia |
|---|---|---|
| PoolManager | `0x00B036B58a818B1BC34d502D3fE730Db729e62AC` | `0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408` |
| PoolModifyLiquidityTest | `0x5fa728C0A5cfd51BEe4B060773f50554c0C8A7AB` | `0x37429cD17Cb1454C34E7F50b09725202Fd533039` |
| PoolSwapTest | `0x9140a78c1A137c7fF1c151EC8231272aF78a99A4` | `0x8B5bcC363ddE2614281aD875bad385E0A785D3B9` |

---

## Architecture

Three contracts, one job each:

```mermaid
flowchart LR
    LP["Passive LPs"] --> OB["SyndicateOrderBook<br/>the market"]
    MG["Managers"] --> OB
    MG --> R["SyndicateRouter<br/>keeps the books"]
    FL["Followers"] --> R
    OB -->|"openFor / joinFor"| R
    R -->|"unlock: modifyLiquidity, swap"| PM["v4 PoolManager<br/>one position per Syndicate<br/>salt = syndicateId"]
    PM -->|"callbacks"| H["SyndicateHook<br/>the referee"]
```

| Contract | Job | Size (limit 24,576 B) |
|---|---|---|
| [`SyndicateRouter`](src/core/SyndicateRouter.sol) | Syndicates: shares, fees, rebalancing, exits, claims | ~22.0 KB |
| [`SyndicateHook`](src/core/SyndicateHook.sol) | The referee: block-start snapshot, rules on every action, history | ~8.4 KB |
| [`SyndicateOrderBook`](src/core/SyndicateOrderBook.sol) | The market: passive LPs' orders and filling them | ~5.2 KB |
| [`SyndicateAgentMandate`](src/agent/SyndicateAgentMandate.sol) | Agent-managed Syndicates: a manager contract an agent runs within fixed limits ([below](#agent-contracts)) | ~10.7 KB |
| [`SyndicateAgentFactory`](src/agent/SyndicateAgentFactory.sol) | Creates mandates and tells the app which managers are mandates | ~14.5 KB |

Wiring (one-time, at deploy): `hook.setRouter(router)` and `router.setOrderBook(orderBook)`. Only the router's positions are Syndicate positions in the hook's eyes; only the order book can call the router's `openFor` / `joinFor`.

**Why three contracts:** as one contract, the router compiled to ~32 KB, over the 24 KB limit (EIP-170), and solc 0.8.26 (pinned by v4's PoolManager) crashed on it with an internal compiler error. See [P30](../docs/DESIGN_PROBLEMS.md).

---

## Core contracts

### `SyndicateRouter`

Keeps the books. Owns one v4 position per Syndicate (`salt = syndicateId`); tracks the manager's and each follower's shares and locked fee.

| Function | Who | What |
|---|---|---|
| `openSyndicate(key, OpenParams)` | manager | Opens a Syndicate with his capital, range, minimum skin (fixed for life) and public terms |
| `join(id, JoinParams)` | follower / manager | Joins on the public terms (follower) or adds capital (manager). Shares for the value added; reverts above `maxCutBps`, below the minimum join, or above capacity |
| `leave(id, shares)` | follower | Exits fully or partly, any time; on a closed Syndicate, collects the close payout |
| `setPublicTerms(id, PublicTerms)` | manager | Changes the fee and minimum join for **new** followers |
| `rebalance(id, tickLower, tickUpper, minLiquidity)` | manager | Moves everyone to a new range (remove → fees → swap → add) |
| `leaderWithdraw(id, shares)` | manager | Withdraws within his skin; below it, auto-exits the whole Syndicate |
| `leaderClose(id)` | manager | Closes the Syndicate; followers collect lazily |
| `collectFees(id)` | anyone | Collects and distributes the position's fees |
| `settleFor(id, follower)` | anyone | Settles a follower's fees: their net to them, their fee to the manager |
| `settleMany(id, followers)` | anyone | `settleFor` for many followers in one transaction, e.g. the manager collecting their fee from everyone |
| `claim(currency)` | anyone | Withdraws the caller's claimable balance of one token |
| `claimMany(currencies)` | anyone | Withdraws several claimable balances in one transaction, e.g. both of a pool's tokens after leaving |
| `openFor` / `joinFor` | order book only | Used by `fillOrder` |
| `setOrderBook(orderBook)` | deployer, once | Wiring |

Views: `getSyndicate`, `getFollower`, `getFollowerOwed`, `getPendingLeaderCut`, `getClaimable`, `getCapacityShares`, `breakEvenCutBps`, `getOrderBook`, `getHook`, `getPoolManager`, `getDeployer`, `getNextSyndicateId`.

### `SyndicateOrderBook`

The market. A passive LP escrows one of the pool's two tokens with their own terms; a manager fills it, opening a new Syndicate with the LP as first follower at their own fee.

| Function | Who | What |
|---|---|---|
| `createOrder(key, deposit0, amount, OrderTerms)` | passive LP | Escrows and posts: fee, minimum skin, minimum manager amount, pool-liquidity floor |
| `editOrder(orderId, OrderTerms)` | owner | Replaces terms; bumps the version |
| `cancelOrder(orderId)` | owner | Refunds the escrow |
| `fillOrder(orderId, expectedVersion, OpenParams)` | manager | Checks every term, moves capital and escrow to the router, `openFor` + `joinFor` |

Views: `getOrder`, `getNextOrderId`, `getRouter`, `getHook`.

### `SyndicateHook`

Built on OpenZeppelin's audited `BaseHook` (every callback is `onlyPoolManager`). Permissions: `beforeSwap`, `beforeAddLiquidity`, `afterAddLiquidity`, `beforeRemoveLiquidity`, `afterRemoveLiquidity`. **No delta-returning permissions**: the hook can never move anyone's funds.

| Callback | What it does |
|---|---|
| `beforeSwap` | Takes the block-start snapshot (only) |
| `beforeAddLiquidity` | Snapshot; for router adds: action label required, price within the cap of the block-start price; rebalances must contain the current tick and respect the cooldown |
| `afterAddLiquidity` | History: opens the record, counts tokens in and follower joins, records fees |
| `beforeRemoveLiquidity` | Snapshot; for router removals: a valid removal label on an open Syndicate |
| `afterRemoveLiquidity` | History: fees, tokens out, closes the record (exit reason, net vs HODL) |

External: `setRouter` (deployer, once), `snapshot` / `snapshotPrice` (take or read this block's snapshot), `peekSnapshot`, `getSyndicateRecord`, `getLeaderStats`, `getRouter`, `getDeployer`, `getMaxSqrtPriceDeviationBps`, `getRebalanceCooldown`.

Other LPs and swappers use the pool normally; for them the hook only takes the snapshot.

### Libraries

- [`SyndicateTypes`](src/libraries/SyndicateTypes.sol): the `Action` labels the router attaches to every PoolManager call (`OPEN`, `JOIN`, `SWAP`, `POKE`, `REBALANCE_REMOVE`, `REBALANCE_ADD`, `LEAVE`, `CLOSE_LEADER`, `CLOSE_AUTO_EXIT`), `ExitReason`, and the `hookData` encoding `abi.encode(Action, syndicateId, actor)`.
- [`PriceMath`](src/libraries/PriceMath.sol): values token amounts at a `sqrtPriceX96`, rounding down once (Uniswap's `OracleLibrary` approach).

---

## Agent contracts

Added during ETHGlobal Agentic Markets; design in [docs/AGENTS_DESIGN.md](../docs/AGENTS_DESIGN.md) (A1 to A9). The core contracts are unchanged: the router checks `s.leader == msg.sender`, so a contract can be a manager like anyone else.

### `SyndicateAgentMandate`

One owner, one agent key, limits fixed at creation. The mandate is the manager (`leader`) of every Syndicate it opens or fills.

| Who | Can call | Held to |
|---|---|---|
| Owner or agent | `rebalance`, `fillOrder`, `collectFees`, `settleMany`, `claim` | The agent only: the limits below. The owner isn't limited. |
| Owner only | `openSyndicate`, `setPublicTerms`, `leaderWithdraw`, `leaderClose`, `withdraw` (tokens or the gas budget, to the owner only), `setAgent`, `setPaused` | — |
| Anyone | a plain transfer of native currency (`receive`): tops up the gas budget | — |

`Limits`, immutable after creation:

| Field | Applies to | Checked |
|---|---|---|
| `canRebalance`, `canFillOrders` | Agent rebalances, agent fills | Switched off: the agent can't do it at all (`RebalanceNotAllowed`, `FillNotAllowed`), and that ability's other limits are unused. Collect, settle and claim have no switch |
| `minWidthTicks`, `maxWidthTicks` | Agent rebalances and fills | Range width in bounds (A3) |
| `minRebalanceInterval`, `maxRebalancesPerDay` | Agent rebalances | Own cooldown per Syndicate, on top of the hook's; daily cap across all of them |
| `maxOpenSyndicates` | Agent fills | Open Syndicates below the cap |
| `minOrderCutBps`, `skinBps`, `maxCapitalPerFill` | Agent fills | Order pays at least this fee, asks for no more skin than this, and the capital put in (at the hook's block-start price) is under the cap (A4) |
| `publicTerms` | Agent fills | The public terms the new Syndicate gets |
| Allowed pools | Agent fills | The order's pool is on the list given at creation |

**Gas budget.** The mandate's native balance (`getGasBudget()`) pays its agent back after each agent action: gas used plus the 21,000 base cost, at the transaction's gas price capped at base fee + 2 gwei, never more than the budget holds (`GasRefunded`). The owner's own calls aren't refunded. So one agent service can run many owners' mandates and each owner pays only for their own (A10).

Every agent action also needs a non-zero `minLiquidity`. Every operator action takes a `note` (at most 280 bytes) and emits `MandateAction(syndicateId, action, caller, note)`. Approvals are exact and reset to zero after each call. There is no generic `execute`: the agent can't call anything else, and nothing it can call pays out to anyone but the router, order book or owner.

### `SyndicateAgentFactory`

`createMandate(agent, limits, allowedPools)` deploys a mandate with the caller as owner and emits `MandateCreated`. `isMandate(address)` is how the app and indexer tell an agent-managed Syndicate (its leader is a mandate) from a person's. `getMandatesOf(owner)` lists an owner's mandates, oldest first, for the owner's page in the app.

---

## Key mechanics

- **One shared position.** All of a Syndicate's capital is one v4 position; when the manager rebalances or closes, everyone moves with him.
- **Shares by value.** Joins mint `totalShares × valueAdded / valueBefore`, priced at the hook's block-start snapshot. The joiner's own swap cost is theirs; fees earned before a join (including from the joiner's own swap) go to the existing holders.
- **Per-follower fees.** Fees are split by shares: the manager's share goes straight to him; the followers' gross share goes into a per-share accumulator. Each follower's fee (locked when they join) is applied when they settle: net to them, fee to the manager. O(1) for any number of followers.
- **Skin.** `leaderShares / totalShares ≥ minSkinBps`, always. Joins beyond it revert (capacity); the manager's withdrawal below it auto-exits everyone.
- **Lazy close.** Closing pays the manager immediately and stores the followers' payout per share; each follower collects with `leave`. No loops.
- **Block-start snapshot.** The first hook call in each block stores price, tick and active liquidity in regular storage (it must survive across transactions in a block). Every Syndicate valuation and every Syndicate add is checked against it, so moving the price within a block can't game them.
- **Settlement.** Every operation runs inside one `unlock` callback; the router settles only the net token movement with the PoolManager. Payouts are claimable balances; nothing is pushed.

---

## Operations and hook labels

Every router operation is one `unlock`. Inside the callback, each PoolManager call carries `hookData = abi.encode(Action, syndicateId, actor)`, and the hook rejects router calls with a missing or unexpected label.

| Router operation | PoolManager calls inside `unlock`, with their label | What the hook checks or records |
|---|---|---|
| `openSyndicate` / `openFor` | `swap` (`SWAP`) to the range's mix, then add (`OPEN`) | Price within the cap of the block-start price; the Syndicate isn't already open. Opens the record, tokens in. |
| `join` / `joinFor` | zero-liquidity remove (`POKE`) to collect fees at the old shares, `swap` (`SWAP`), add (`JOIN`) | Price cap. Tokens in, fees, follower joins. |
| `rebalance` | remove all (`REBALANCE_REMOVE`), `swap` (`SWAP`), add at the new range (`REBALANCE_ADD`) | Price cap; the new range contains the current tick; the cooldown has passed. Rebalance count and time. |
| `collectFees` | zero-liquidity remove (`POKE`) | Fees. |
| `leave`, `leaderWithdraw` within skin | partial remove (`LEAVE`) | Tokens out, fees. |
| `leaderClose`, `leaderWithdraw` below skin | remove all (`CLOSE_LEADER` or `CLOSE_AUTO_EXIT`) | Closes the record: exit reason, close time, net vs HODL; updates the manager's stats. |

A rebalance, end to end:

```mermaid
sequenceDiagram
    autonumber
    actor M as Manager
    participant R as SyndicateRouter
    participant PM as PoolManager
    participant H as SyndicateHook
    M->>R: rebalance(id, newLower, newUpper, minLiquidity)
    R->>PM: unlock
    PM->>R: unlockCallback(REBALANCE)
    R->>PM: modifyLiquidity(−all, REBALANCE_REMOVE)
    PM->>H: beforeRemove: snapshot, label valid
    PM->>H: afterRemove: record fees, tokens out
    Note over R: distribute fees at current shares
    R->>PM: swap to the new range's mix (SWAP)
    R->>PM: modifyLiquidity(+L, REBALANCE_ADD)
    PM->>H: beforeAdd: price cap, tick in range, cooldown
    PM->>H: afterAdd: rebalance count
    Note over R: L ≥ minLiquidity, else revert
    R->>PM: settle net amounts
    Note over R: shares unchanged: every follower moved with the manager
```

Any failed check reverts the whole `unlock`, so a rebalance either completes or leaves the old position exactly as it was.

---

## Accounting in fixed point

**Prices.** `PriceMath` converts at a `sqrtPriceX96` with one rounding step, as Uniswap's `OracleLibrary` does:

$$
\text{token0 in token1} \;=\; \left\lfloor \frac{x \cdot \sqrt{P}_{X96}^{\,2}}{2^{192}} \right\rfloor
\quad\text{when } \sqrt{P}_{X96} < 2^{128}, \text{ otherwise via an X128 ratio}
$$

Values are always in token1 units. Rounding is down, so a conversion never favours the holder and loses at most one unit (fuzzed).

**Fee accumulator.** Per Syndicate and per token, `accGrossX128` is the followers' gross fees per follower share, scaled by $2^{128}$:

$$
\texttt{accGrossX128} \mathrel{+}= \left\lfloor \frac{F_{\text{followers}} \cdot 2^{128}}{S - S_m} \right\rfloor
$$

Each follower stores a `debt` equal to $\lfloor s_i \cdot \texttt{accGrossX128} / 2^{128} \rfloor$ at their last settlement. Their pending gross is the current value minus `debt`, their fee is $\lfloor g \cdot \texttt{cutBps} / 10{,}000 \rfloor$, and the rest is theirs. Because every term rounds down, the sum of what's paid never exceeds what was collected; the dust stays in the router (invariant 1).

**Close payout.** `closePerShareX128` stores $\lfloor (T - T_m) \cdot 2^{128} / (S - S_m) \rfloor$ per token, and `leave` on a closed Syndicate pays $\lfloor s_i \cdot \texttt{closePerShareX128} / 2^{128} \rfloor$.

**Skin check without division.** The rule $S_m / S \ge k$ is checked as $S_m \cdot 10{,}000 \ge S \cdot \texttt{minSkinBps}$, so no precision is lost.

**Block-start snapshot.** `Snapshot { blockNumber, sqrtPriceX96, tick, liquidity }` per pool, in regular storage (not transient), because it has to survive across all the transactions in a block. The first hook call in a block overwrites it; later calls in the same block reuse it.

---

## Scripts

| File | What |
|---|---|
| [`HelperConfig.s.sol`](script/HelperConfig.s.sol) | Picks the network by `block.chainid`. Anvil (31337): deploys a fresh PoolManager and the v4 test routers. Unichain Sepolia (1301) and Base Sepolia (84532): reads the official addresses from `config/uniswap-v4.json`. Also sets the hook's price cap (100 bps on sqrtPrice ≈ 2% on price) and rebalance cooldown (1 min on Anvil, 5 min on testnets). |
| [`DeploySyndicate.s.sol`](script/DeploySyndicate.s.sol) | Mines a CREATE2 salt whose address encodes the hook's permissions and deploys the hook by calling the deterministic CREATE2 deployer (`0x4e59…956C`) explicitly (so the address is the mined one on every chain; `new X{salt}` isn't routed through it reliably when broadcasting). Then deploys the router and order book, wires them, and creates a demo mWETH/mUSDC pool at $2,500 (0.3% fee) seeded with ~10,000 mWETH + 25M mUSDC. `run()` returns every address. |
| [`DemoPools.s.sol`](script/DemoPools.s.sol) | Adds five more pools that use the Syndicate hook (mWETH/mUSDC 0.05%, mWBTC/mUSDC 0.3%, mUNI/mWETH 0.3%, mLINK/mUSDC 0.3%, mARB/mUSDC 1%) and gives every demo pool six layered positions from ±1% to ±40% around its price, so depth peaks at the price and tapers outwards like a real pool. Run once after `DeploySyndicate`. |
| [`SeedDemo.s.sol`](script/SeedDemo.s.sol) | Anvil only. Fills a fresh deployment with a believable market: managers with open Syndicates, followers, a closed Syndicate (track record), passive LP orders (one filled, one open) and trading volume. Actors are Anvil's default accounts, derived from its public test mnemonic. |
| [`DeployAgents.s.sol`](script/DeployAgents.s.sol) | Deploys `SyndicateAgentFactory` next to an existing router and order book (`ROUTER`, `ORDER_BOOK`; default to the fresh-Anvil addresses) and checks they're wired to each other. Everything goes through the CREATE2 deployer with a fixed salt, so addresses don't depend on what ran before, and running it again reuses what's there. On Anvil it also deploys Uniswap's `StateView` and `V4Quoter` for the agent; on testnets the agent uses the official ones from `config/uniswap-v4.json`. |
| [`SeedAgents.s.sol`](script/SeedAgents.s.sol) | Anvil only. Creates and funds a mandate (with a 1 ETH gas budget) run by the agent service key, opens an agent-managed Syndicate with a follower, and posts two orders: one that fits the mandate's limits and one whose fee is too low. Prints the mandate and the agent's (public, Anvil) key. Run after `SeedDemo`. |
| [`CreateMandate.s.sol`](script/CreateMandate.s.sol) | Any chain (Anvil, Unichain Sepolia, Base Sepolia). The signer creates a mandate for an agent key (`AGENT`), funds it with demo tokens (`FUND_USD`, half mWETH at the pool's price, half mUSDC), sends the agent gas (`AGENT_GAS`), fills the mandate's gas budget (`GAS_BUDGET`), and opens its first public Syndicate on the mWETH/mUSDC 0.3% pool (`OPEN_USD`, 0 to skip). The signer is the owner. |
| [`MovePrice.s.sol`](script/MovePrice.s.sol) | Anvil only. One large trade that moves the demo pool's price (`UP`, `USD`), so the agent has a range to rebalance. |
| [`mocks/MockERC20.sol`](script/mocks/MockERC20.sol) | Freely mintable demo token with configurable decimals (testnet faucet). |
| [`config/uniswap-v4.json`](script/config/uniswap-v4.json) | Official Uniswap v4 addresses per chain, verified on-chain. |

```bash
# Local
anvil
forge script script/DeploySyndicate.s.sol --rpc-url http://127.0.0.1:8545 --private-key <anvil-key> --broadcast
forge script script/SeedDemo.s.sol --rpc-url http://127.0.0.1:8545 --broadcast
forge script script/DeployAgents.s.sol --rpc-url http://127.0.0.1:8545 --private-key <anvil-key> --broadcast
forge script script/SeedAgents.s.sol --rpc-url http://127.0.0.1:8545 --broadcast

# Testnets
forge script script/DeploySyndicate.s.sol --rpc-url unichain_sepolia \
  --account <keystore> --sender <address> --broadcast --verify
forge script script/DeploySyndicate.s.sol --rpc-url base_sepolia \
  --account <keystore> --sender <address> --broadcast --verify
```

`--sender` matters: the script uses it as the hook's deployer (who wires it) and as the recipient of the demo tokens.

---

## Tests

119 tests, organised by kind:

| Folder | Tests | What |
|---|---|---|
| `unit/` | 84 | Each contract in isolation (fast fixture, hook placed with `deployCodeTo`): router (29), order book (12), hook (10), agent mandate and factory (33) |
| `integration/` | 15 | The real deploy scripts on Anvil: wiring and permissions (5), full lifecycles on both market paths (2), `HelperConfig` per chain (4), `DeployAgents` (4: wiring check, a mandate running a Syndicate, Uniswap's StateView and V4Quoter reading the hooked pool) |
| `fuzz/` | 13 | Stateless properties over 1,000+ inputs each: fees, shares, skin, order fills (6), `PriceMath` (5), mandate range width and capital per fill (2) |
| `invariant/` | 7 properties | Stateful campaign over random sequences of every action (see below) |
| `fork/` | 6 | Deploys with the real script against the official PoolManagers on Unichain Sepolia and Base Sepolia and runs both market paths; skipped without RPC URLs |
| `utils/` | — | Fixtures: `UnitBase` (isolated), `AgentBase` (a mandate on top of it), `ScriptDeployedBase` (real deploy), `DealFlow` (shared scenarios) |

```bash
forge test                                        # everything (forks if RPC URLs are set in .env)
forge test --match-path "test/unit/*"
forge test --match-path "test/fuzz/*"
forge test --match-path "test/invariant/*" -vv    # -vv prints the per-action coverage
forge test --match-path "test/fork/*"
forge coverage --ir-minimum --no-match-coverage "(script|test)"
```

---

## Invariants

Properties that must hold **after any sequence of actions** by anyone. A handler ([`test/invariant/handlers/SyndicateHandler.sol`](test/invariant/handlers/SyndicateHandler.sol)) fires random but realistic sequences of every user action (managers open, top up, change terms, rebalance, withdraw, close and fill orders; passive LPs join, leave, post, edit and cancel orders; anyone collects fees and settles one follower or many; users claim one token or several; traders swap; time passes) against the system deployed by the real script. All seven are checked after every step ([`test/invariant/SyndicateInvariant.t.sol`](test/invariant/SyndicateInvariant.t.sol)).

| # | Invariant | Why it matters |
|---|---|---|
| 1 | **Router solvency.** The router's balance always covers every idle balance, every claimable balance, and every follower's unsettled fees (their share and the manager's pending fee) and close payout. | Everyone can always withdraw what they're owed. |
| 2 | **Order book solvency.** The order book always holds the full escrow of every open order. | A passive LP can always cancel and get their tokens back. |
| 3 | **Books match Uniswap.** Each Syndicate's recorded liquidity equals its actual position's liquidity in the PoolManager. | Shares always map to real liquidity. |
| 4 | **Skin in the game.** In every open Syndicate, the manager holds at least his minimum skin. | Followers' core protection. |
| 5 | **Shares add up.** In every open Syndicate, followers' shares sum exactly to total minus the manager's. | No shares created or lost. |
| 6 | **Router and hook agree.** Open in the router ⇔ open in the hook's history; closed Syndicates hold no liquidity or dust and have a close time. | The public track record is truthful. |
| 7 | **Orders are honoured.** A filled order's Syndicate keeps at least the order's skin, and its owner pays the order's fee for as long as they keep that stake. | A passive LP's terms survive the fill. |

Each campaign: 64 sequences × 50 actions, `fail_on_revert = true` (the handler catches the reverts it expects; anything else fails the run).

**Also fuzzed** ([`test/fuzz/`](test/fuzz/)):

- Fees are split exactly: each follower pays their own fee, and the total paid out never exceeds what was collected.
- A join's shares follow the value it added.
- An order fill succeeds exactly when it meets every term (manager amount, skin).
- The manager's withdrawal auto-exits everyone exactly when it would break his skin; no join can push him below it.
- Price conversions never round in the holder's favour, and lose at most one unit.
- The agent's range width is accepted exactly when it's within the mandate's bounds, and its capital per fill exactly when it's under the cap.

---

## Static analysis

[Slither](https://github.com/crytic/slither) (102 detectors) on our code:

```bash
slither . --filter-paths "lib/|test/|script/"
```

**Fixed:** missing zero-address checks on the one-time wiring (`setRouter`, `setOrderBook`, the hook's deployer).

**Reviewed and accepted** (41 results):

| Detector | Why it's accepted |
|---|---|
| reentrancy (state written after PoolManager calls) | Inherent to Uniswap v4: the router calls `unlock` / `modifyLiquidity` and records the result. Every external entry point is `nonReentrant` (OpenZeppelin transient guard), `unlockCallback` only accepts the PoolManager, and the hook never calls back. |
| reentrancy-balance (`_pull`) | The deliberate before/after balance measurement that makes deposits fee-on-transfer safe, under `nonReentrant`. |
| incorrect-equality | Intentional `== 0` checks and the snapshot's "first call in this block" check; no manipulable balance is compared exactly. |
| uninitialized-local | Memory structs that start at zero and are filled field by field. |
| unused-return | Unneeded fields of `getSlot0` and unneeded `unlock` results. |
| timestamp | The rebalance cooldown is a time comparison by design. |

An unfiltered `slither .` also reports ~110 results in audited dependencies (v4-core `FullMath`'s intentional XOR, `BitMath` shifts, assembly, OpenZeppelin's `CurrencySettler`, which we only call with `payer = address(this)`) and one false positive from two contracts named `BaseHook` (OpenZeppelin's, which we use, and v4-periphery's).

---

## Configuration

[`foundry.toml`](foundry.toml):

- **solc 0.8.26, EVM `cancun`, `via_ir`**: matches v4-core; Cancun for transient storage.
- **`optimizer_runs = 200`**: favours deploy size so the router stays under 24 KB (P30).
- **Remappings**: one copy of each dependency (`@uniswap/v4-core`, `@uniswap/v4-periphery`, `@openzeppelin/contracts`, `@openzeppelin/uniswap-hooks`), pinned to the commits OpenZeppelin's hooks library is tested with.
- **Fuzz**: 1,000 runs. **Invariant**: 64 runs × depth 50, `fail_on_revert = true`.
- **RPC / Etherscan aliases**: `unichain_sepolia`, `base_sepolia`.

Environment ([`.env.example`](.env.example); copy to `.env`):

```
UNICHAIN_SEPOLIA_RPC_URL=
BASE_SEPOLIA_RPC_URL=
ETHERSCAN_API_KEY=      # Etherscan v2: one key covers both chains
```

Deployments use a Foundry keystore (`--account`), so no private key is ever stored in `.env`.

---

## Known limitations

- **ERC-20 pools only** (no native ETH; use WETH).
- **Same-block protection only.** The price cap stops moving the price and acting in the same block; an attacker controlling consecutive blocks could still move it across a block boundary, at the cost of real arbitrage losses.
- **Thin pools reject big rebalances.** If a rebalance's own swap would move the price beyond the cap, it reverts; that protects followers but means Syndicates should be sized for their pool.
- **Fees, not profit after IL.** The manager's fee applies to trading fees; net vs HODL is recorded in the history but not charged on.
- **Demo tokens** (`mWETH`, `mUSDC`) are freely mintable and for testnets only.
