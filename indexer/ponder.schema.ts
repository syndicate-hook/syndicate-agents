import { index, onchainTable } from "ponder";

/**
 * Every Syndicate event, as it happened. Deliberately one generic table for now: the app's reads map one-to-one
 * onto "the events of contract X named Y (for Syndicate Z)", exactly what it used to ask the RPC for. Purpose-built
 * tables (current followers, per-manager stats) come with the production indexer.
 */
export const event = onchainTable(
  "event",
  (t) => ({
    /** `${chainId}:${Ponder's event id}`, unique across chains. */
    id: t.text().primaryKey(),
    chainId: t.integer().notNull(),
    /** "SyndicateRouter", "SyndicateOrderBook", "PoolManager", "SyndicateAgentFactory" or "SyndicateAgentMandate". */
    contract: t.text().notNull(),
    /** The contract that emitted it: tells one mandate's events from another's. */
    address: t.hex().notNull(),
    /** Event name, e.g. "Joined". */
    name: t.text().notNull(),
    /** The Syndicate it's about, when it has one. */
    syndicateId: t.bigint(),
    blockNumber: t.bigint().notNull(),
    logIndex: t.integer().notNull(),
    timestamp: t.bigint().notNull(),
    transactionHash: t.hex().notNull(),
    /** The decoded arguments, with bigints encoded as {"$bigint": "123"} (JSON has no bigint). */
    args: t.json().notNull(),
  }),
  (table) => ({
    byKind: index().on(table.chainId, table.contract, table.name),
    bySyndicate: index().on(table.chainId, table.syndicateId),
    byAddress: index().on(table.chainId, table.address),
  }),
);
