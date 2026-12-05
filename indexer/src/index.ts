import { type Context, ponder } from "ponder:registry";
import { event as eventTable } from "ponder:schema";

import { HOOK_BY_CHAIN } from "./deployments";

/** JSON can't hold bigints: encode them as {"$bigint": "123"} so the app can turn them back exactly. */
export function toJson(value: unknown): unknown {
  if (typeof value === "bigint") return { $bigint: value.toString() };
  if (Array.isArray(value)) return value.map(toJson);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toJson(v)]));
  }
  return value;
}

type Stored = {
  id: string;
  args: Record<string, unknown>;
  block: { number: bigint; timestamp: bigint };
  log: { logIndex: number; address: `0x${string}` };
  transaction: { hash: `0x${string}` };
};

/** Stores one event. Shared by every handler below. */
async function store(
  context: { chain: { id: number }; db: Context<"SyndicateRouter:Joined">["db"] },
  contract: string,
  name: string,
  e: Stored,
) {
  const syndicateId = typeof e.args.syndicateId === "bigint" ? e.args.syndicateId : null;
  await context.db.insert(eventTable).values({
    id: `${context.chain.id}:${e.id}`,
    chainId: context.chain.id,
    contract,
    address: e.log.address.toLowerCase() as `0x${string}`,
    name,
    syndicateId,
    blockNumber: e.block.number,
    logIndex: e.log.logIndex,
    timestamp: e.block.timestamp,
    transactionHash: e.transaction.hash,
    args: toJson(e.args) as Record<string, unknown>,
  });
}

// Router: the life of every Syndicate.
ponder.on("SyndicateRouter:SyndicateOpened", ({ event, context }) => store(context, "SyndicateRouter", "SyndicateOpened", event));
ponder.on("SyndicateRouter:Joined", ({ event, context }) => store(context, "SyndicateRouter", "Joined", event));
ponder.on("SyndicateRouter:Left", ({ event, context }) => store(context, "SyndicateRouter", "Left", event));
ponder.on("SyndicateRouter:Rebalanced", ({ event, context }) => store(context, "SyndicateRouter", "Rebalanced", event));
ponder.on("SyndicateRouter:FeesDistributed", ({ event, context }) => store(context, "SyndicateRouter", "FeesDistributed", event));
ponder.on("SyndicateRouter:FollowerSettled", ({ event, context }) => store(context, "SyndicateRouter", "FollowerSettled", event));
ponder.on("SyndicateRouter:PublicTermsUpdated", ({ event, context }) =>
  store(context, "SyndicateRouter", "PublicTermsUpdated", event),
);
ponder.on("SyndicateRouter:SyndicateClosed", ({ event, context }) => store(context, "SyndicateRouter", "SyndicateClosed", event));
ponder.on("SyndicateRouter:Claimed", ({ event, context }) => store(context, "SyndicateRouter", "Claimed", event));

// Order book: orders, edits, fills and cancels.
ponder.on("SyndicateOrderBook:OrderCreated", ({ event, context }) => store(context, "SyndicateOrderBook", "OrderCreated", event));
ponder.on("SyndicateOrderBook:OrderEdited", ({ event, context }) => store(context, "SyndicateOrderBook", "OrderEdited", event));
ponder.on("SyndicateOrderBook:OrderFilled", ({ event, context }) => store(context, "SyndicateOrderBook", "OrderFilled", event));
ponder.on("SyndicateOrderBook:OrderCancelled", ({ event, context }) =>
  store(context, "SyndicateOrderBook", "OrderCancelled", event),
);

// Agent-managed Syndicates: mandates created, and every mandate's actions with the agent's note.
ponder.on("SyndicateAgentFactory:MandateCreated", ({ event, context }) =>
  store(context, "SyndicateAgentFactory", "MandateCreated", event),
);
ponder.on("SyndicateAgentMandate:MandateAction", ({ event, context }) =>
  store(context, "SyndicateAgentMandate", "MandateAction", event),
);
ponder.on("SyndicateAgentMandate:AgentSet", ({ event, context }) => store(context, "SyndicateAgentMandate", "AgentSet", event));
ponder.on("SyndicateAgentMandate:PausedSet", ({ event, context }) => store(context, "SyndicateAgentMandate", "PausedSet", event));
ponder.on("SyndicateAgentMandate:Withdrawn", ({ event, context }) => store(context, "SyndicateAgentMandate", "Withdrawn", event));

// PoolManager: keep only pools created with the Syndicate hook.
ponder.on("PoolManager:Initialize", async ({ event, context }) => {
  if (event.args.hooks.toLowerCase() !== HOOK_BY_CHAIN[context.chain.id]) return;
  await store(context, "PoolManager", "Initialize", event);
});
