"use client";

import { CheckIcon } from "lucide-react";
import Link from "next/link";
import { formatUnits } from "viem";

import { Badge } from "@/components/ui/badge";
import { Paged } from "@/components/show-more";
import type { MandateInfo, MandateActionKind, MandateNote } from "@/hooks/use-agents";
import type { PoolPricing } from "@/hooks/use-market";
import { formatBps, formatUsd, shortAddress } from "@/lib/format";
import { timeAgo } from "@/lib/time";

/** A range `width` ticks wide, centred on the price, as "±x%" of the price. */
function widthPct(width: number) {
  const pct = (Math.pow(1.0001, width / 2) - 1) * 100;
  return `±${pct < 10 ? pct.toFixed(1) : Math.round(pct)}%`;
}

function minutes(seconds: number) {
  if (seconds < 60) return `${seconds} seconds`;
  const m = Math.round(seconds / 60);
  return m < 60 ? `${m} minute${m === 1 ? "" : "s"}` : `${Math.round(m / 60)} hour${m >= 90 ? "s" : ""}`;
}

/**
 * Who runs an agent-managed Syndicate and the limits it can't break, in plain words. `pool` values the
 * per-order capital cap (it's in the pool's second token).
 */
export function MandateLimits({ info, pool }: { info: MandateInfo; pool?: PoolPricing }) {
  const { limits } = info;
  const cap = pool
    ? formatUsd(Number(formatUnits(limits.maxCapitalPerFill, pool.token1.decimals)) * pool.usdPerToken1)
    : limits.maxCapitalPerFill.toString();
  const width = `${widthPct(limits.minWidthTicks)} to ${widthPct(limits.maxWidthTicks)} around the price`;
  // Only what the owner switched on: an ability that's off isn't listed at all.
  const abilities: { title: string; detail: string[] }[] = [
    ...(limits.canRebalance
      ? [
          {
            title: "Rebalance",
            detail: [
              `Ranges ${width}`,
              `At most ${limits.maxRebalancesPerDay} a day, ${minutes(limits.minRebalanceInterval)} apart per Syndicate`,
              `Used today: ${info.rebalancesUsed} of ${info.rebalanceCap}`,
            ],
          },
        ]
      : []),
    ...(limits.canFillOrders
      ? [
          {
            title: "Fill passive LPs' orders",
            detail: [
              `Orders paying a fee of at least ${formatBps(limits.minOrderCutBps)}`,
              `Up to ${cap} of its own capital per order`,
              ...(limits.canRebalance ? [] : [`Ranges ${width}`]),
              `New followers pay ${formatBps(limits.publicTerms.cutBps)}`,
            ],
          },
        ]
      : []),
    { title: "Collect fees and claim", detail: ["Moves earnings into its Syndicates and the mandate, never out"] },
  ];
  const can = abilities.map((a) => a.title.toLowerCase().replace("passive lps'", "passive LPs'"));
  return (
    <section className="flex flex-col gap-4 rounded-2xl border bg-card p-6" aria-labelledby="agent-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="agent-heading" className="text-[22px] font-semibold">
          Run by an agent
        </h2>
        {info.paused && <Badge variant="warn">Paused by its owner</Badge>}
      </div>
      <p className="text-muted-foreground">
        The manager here is a mandate contract. Its owner,{" "}
        <Link href={`/manager/${info.owner}`} className="text-highlight hover:underline">
          {shortAddress(info.owner)}
        </Link>
        , funded it; an agent key, {shortAddress(info.agent)}, runs it within limits fixed when it was created. The agent may only{" "}
        {can.length > 1 ? `${can.slice(0, -1).join(", ")} and ${can[can.length - 1]}` : can[0]}. It can&apos;t take money out: only the owner
        can, and only to themselves.
      </p>
      <div className="flex flex-col gap-2">
        <h3 className="text-[13px] font-medium text-muted-foreground">What the agent can do</h3>
        <ul className="grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-2">
          {abilities.map((a) => (
            <li key={a.title} className="flex flex-col gap-1 bg-card px-4 py-3">
              <span className="flex items-center gap-2 text-sm font-medium">
                <CheckIcon className="size-4 text-highlight" aria-hidden />
                {a.title}
              </span>
              <ul className="flex flex-col gap-0.5 pl-6 text-[13px] text-muted-foreground">
                {a.detail.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </div>
      <dl className="grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-2">
        {(
          [
            ["Skin", `Keeps at least ${formatBps(limits.skinBps)} in every Syndicate`],
            ["Open Syndicates", `${info.openSyndicates} of at most ${limits.maxOpenSyndicates}`],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="flex flex-col gap-0.5 bg-card px-4 py-3">
            <dt className="text-[13px] text-muted-foreground">{label}</dt>
            <dd className="text-sm">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-[13px] text-muted-foreground">The mandate checks every limit on-chain, on every action the agent takes.</p>
    </section>
  );
}

const ACTION_LABEL: Record<MandateActionKind, string> = {
  open: "Opened a Syndicate",
  fill: "Filled an order",
  rebalance: "Rebalanced",
  collect: "Collected fees",
  settle: "Settled followers' fees",
  claim: "Claimed what it was owed",
  withdraw: "Withdrew capital",
  close: "Closed a Syndicate",
};

/** The agent's own explanation of an action, as it wrote it on-chain. */
export function AgentNote({ note, byOwner }: { note: string; byOwner?: boolean }) {
  if (!note) return null;
  return (
    <span className="block border-l-2 border-follower pl-3 text-sm text-muted-foreground">
      <span className="font-medium text-foreground">{byOwner ? "Owner" : "Agent"}:</span> {note}
    </span>
  );
}

/** Everything a mandate did, newest first, each with its note. */
export function MandateFeed({ notes, owner, showSyndicate }: { notes: MandateNote[]; owner: string; showSyndicate?: boolean }) {
  if (notes.length === 0) return <p className="text-muted-foreground">The agent hasn&apos;t acted yet.</p>;
  return (
    <Paged items={notes} step={15}>
      {(visible) => (
        <ol className="flex flex-col">
          {visible.map((n) => (
            <li key={`${n.tx}-${n.logIndex}`} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b py-3 last:border-b-0">
              <span className="w-[72px] shrink-0 text-[13px] text-muted-foreground">{timeAgo(n.time)}</span>
              <span className="flex min-w-0 flex-[1_1_260px] flex-col gap-1.5">
                <span>
                  {ACTION_LABEL[n.kind]}
                  {showSyndicate && n.syndicateId > 0n && (
                    <>
                      {" "}
                      in{" "}
                      <Link href={`/syndicate/${n.syndicateId}`} className="text-highlight hover:underline">
                        Syndicate {n.syndicateId.toString()}
                      </Link>
                    </>
                  )}
                </span>
                <AgentNote note={n.note} byOwner={n.caller.toLowerCase() === owner.toLowerCase()} />
              </span>
            </li>
          ))}
        </ol>
      )}
    </Paged>
  );
}
