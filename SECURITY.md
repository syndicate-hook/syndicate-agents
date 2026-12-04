# Security

## Status

Syndicate Hook is a hackathon project that started at the Uniswap Hook Incubator (UHI-11), **deployed on testnets only** (Unichain Sepolia and Base Sepolia). **The contracts have not been audited.** Do not deploy them to mainnet or use them with real funds.

What has been done:

- 80 tests: unit, integration against the real deploy script, fuzz, invariant (seven invariants checked after every step of random action sequences), and forks of the official Uniswap v4 deployments.
- A reviewed [Slither](https://github.com/crytic/slither) static-analysis run.
- No admin keys: no owner, no pause, no upgrades. The deployer's only powers were two one-time wiring calls at deployment, both already used.

The design's threat model and defences are in the [README](README.md#7-attacks-and-defences) and in [docs/DESIGN_PROBLEMS.md](docs/DESIGN_PROBLEMS.md).

## Reporting a vulnerability

Please report security issues **privately**, not in a public issue:

- Use GitHub's **[private vulnerability reporting](https://github.com/0xEunum/syndicate/security/advisories/new)** for this repository (the **Security** tab → **Report a vulnerability**).

Include what you found, the affected contract and function, how to reproduce it (a Foundry test is ideal), and the impact you expect. You'll get a reply within a few days. Since nothing holds real value, testnet issues can also be discussed openly after they're fixed.

## Scope

In scope: the contracts in [`contracts/src/`](contracts/src/) (`SyndicateHook`, `SyndicateRouter`, `SyndicateOrderBook` and their libraries).

Also welcome, at lower priority: the app ([`frontend/`](frontend/)) and the indexer ([`indexer/`](indexer/)), for example anything that could make the app show a user wrong balances or send a transaction they didn't intend.

Out of scope: the demo tokens (`MockERC20`, freely mintable by design), Uniswap v4 itself, and the known limitations listed in the [README](README.md#12-scope-and-honest-limitations), such as multi-block price manipulation.
