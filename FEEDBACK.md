# Feedback for Uniswap

Hi, I'm Eunum. I built Syndicate Hook at the Uniswap Hook Incubator (UHI-11), and for ETHGlobal Agentic Markets I added agents that can manage Syndicates. Everything below is stuff I actually ran into while building. If you want to see where I use Uniswap in the code, it's all listed in the [README](README.md#where-uniswap-is-used).

**What I used:** v4-core (`PoolManager`, `unlock`, `StateLibrary`, `TransientStateLibrary`, `PoolSwapTest`), v4-periphery (`StateView`, `V4Quoter`, `LiquidityAmounts`), OpenZeppelin's `uniswap-hooks` (`BaseHook`), the official v4 deployments on Unichain Sepolia and Base Sepolia, and the Uniswap AI plugins for Claude Code (`uniswap-viem`, `uniswap-hooks`).

## What I liked

- **`unlock` and flash accounting.** My router runs every Syndicate action (open, join, leave, rebalance, close, even with a swap in the middle) inside one `unlock`, and settles each token once at the end. I don't think this design was even possible on v3.
- **Hooks see every liquidity change.** With before/after add and remove liquidity, my hook can enforce the rules (the manager's minimum share, the price check) and keep an on-chain history of every Syndicate, no matter who calls.
- **OpenZeppelin's `BaseHook`** handled the permission flags and address checks, so I could focus on my own rules.
- **`StateView` and `V4Quoter` are what made my agent possible.** The agent reads prices, positions and fees through StateView, and asks the V4Quoter what a rebalance swap will cost before doing it. The quoter runs through my hook too, so its numbers matched what really happened.
- **Official deployments on the testnets.** I could fork-test against the real PoolManager, StateView and V4Quoter, and deploy to two chains with the same scripts.
- **Mining the hook address** with the CREATE2 deployer worked the same on Anvil and both testnets.

## What was hard (and what would help)

1. **No StateView or V4Quoter on local Anvil.** My agent needs both, so I had to deploy them myself from v4-periphery just to test locally. A one-command local setup (PoolManager, lenses, PoolSwapTest, PositionManager) at fixed addresses would save a lot of time.

2. **Copying addresses by hand.** I made my own `uniswap-v4.json` for each chain by copying from the docs and checking each address has code. One didn't: the Base Sepolia `ReservesLens` in the deployments docs has no contract behind it (checked on 2026-11-25). A deployments file or package I can import (chain → contract → address) would be great.

3. **`WrappedError` hides my hook's errors.** When my hook reverts, wallets, viem and explorers just show `WrappedError(...)`. I had to decode the inner error myself to show users a readable message. A helper in the SDK, a docs page, or explorers unwrapping it would really help.

4. **Uncollected fees need manual math.** To show fees waiting in the pool, I combine `getPositionInfo`, `getFeeGrowthInside` and the fee-growth formula myself, in both the app and the agent. A lens function that just returns a position's owed fees would be nice.

5. **Swapping from scripts on testnets.** I used `PoolSwapTest` to move a demo pool's price, even though it's a test contract, because encoding a v4 swap through the Universal Router from a Foundry script is a lot of work. A simple swap helper or a Foundry example for testnets would help.

6. **No standard block-start price.** To stop someone moving the price and acting in the same block, my hook saves the price on the first touch of every block and checks against it. I think most hooks that value tokens need this. A documented pattern or library for it would help.

7. **Empty testnet pools.** There wasn't much liquidity to use on the testnets, so I deployed mock tokens and seeded my own pools for the demo. A few seeded pools with a token faucet would make demos easier.

## Uniswap AI plugins

I had the `uniswap-viem` and `uniswap-hooks` plugins on in Claude Code while building. The viem skill helped with the agent's clients and contract reads. A skill for using StateView and V4Quoter from TypeScript (reads, quotes, decoding `WrappedError`) would have saved me the most time.
