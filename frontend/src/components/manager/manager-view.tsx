"use client";

import { CheckIcon, CopyIcon, UserXIcon } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { isAddress } from "viem";
import { useAccount } from "wagmi";

import { AgentBadge } from "@/components/agent/manager-link";
import { MandateFeed, MandateLimits } from "@/components/agent/mandate-panel";
import { SkinRing } from "@/components/skin-ring";
import { Badge } from "@/components/ui/badge";
import { Paged } from "@/components/show-more";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useMandate, useMandateNotes } from "@/hooks/use-agents";
import { useFollowers } from "@/hooks/use-followers";
import { useMarket, type SyndicateRow } from "@/hooks/use-market";
import { formatBps, formatPrice, formatSignedUsd, formatUsd, shortAddress } from "@/lib/format";
import { formatDate } from "@/lib/time";
import { cn } from "@/lib/utils";

function duration(from: number, to: number) {
  const days = Math.max(0, (to - from) / 86_400);
  if (days >= 1) return `${Math.round(days)} day${Math.round(days) === 1 ? "" : "s"}`;
  const hours = Math.max(0, (to - from) / 3600);
  return hours >= 1 ? `${Math.round(hours)} hour${Math.round(hours) === 1 ? "" : "s"}` : "under an hour";
}

/** One bar per closed Syndicate: magenta above the line for a gain vs holding, wine below for a loss. */
function ResultChart({ closed }: { closed: SyndicateRow[] }) {
  const max = Math.max(1, ...closed.map((r) => Math.abs(r.netVsHodlUsd)).filter(Number.isFinite));
  return (
    <div className="flex flex-col gap-2">
      <div
        className="flex gap-3"
        role="img"
        aria-label={`Net versus holding per closed Syndicate: ${closed.map((r) => `Syndicate ${r.id}, ${formatSignedUsd(r.netVsHodlUsd)}`).join("; ")}`}
      >
        {closed.map((r) => {
          const h = (Math.abs(r.netVsHodlUsd) / max) * 100;
          return (
            <Tooltip key={r.id.toString()}>
            <TooltipTrigger
              render={<div className="group/bar flex min-w-0 flex-1 cursor-default flex-col items-center rounded-lg transition-colors hover:bg-accent/60" />}
              aria-hidden="true"
            >
              <div className="flex h-24 w-full items-end justify-center border-b border-dashed">
                {r.netVsHodlUsd > 0 && <div className="w-3/5 max-w-12 rounded-t-md bg-manager" style={{ height: `${Math.max(3, h)}%` }} />}
              </div>
              <div className="flex h-12 w-full items-start justify-center">
                {r.netVsHodlUsd < 0 && <div className="w-3/5 max-w-12 rounded-b-md bg-warn" style={{ height: `${Math.max(6, h)}%` }} />}
              </div>
              <span className="text-[12px] text-muted-foreground">#{r.id.toString()}</span>
              <span className={cn("font-heading text-[13px] font-medium", r.netVsHodlUsd > 0 && "text-highlight")}>
                {formatSignedUsd(r.netVsHodlUsd)}
              </span>
            </TooltipTrigger>
            <TooltipContent className="flex-col items-start gap-0.5 px-3 py-2">
              <span className="font-medium">
                Syndicate {r.id.toString()}, {r.pool.pairLabel}
              </span>
              <span>
                Ran {duration(r.openedAt, r.closedAt)}, closed {formatDate(r.closedAt)}
              </span>
              <span>Fees earned {formatUsd(r.feesUsd)}</span>
              <span>Net vs holding {formatSignedUsd(r.netVsHodlUsd)}</span>
              <span className="opacity-80">{r.exitReason === 2 ? "Auto-exited: the manager went below their floor" : "Closed by the manager"}</span>
            </TooltipContent>
            </Tooltip>
          );
        })}
      </div>
    </div>
  );
}

export function CopyAddress({ address, size }: { address: string; size?: React.ComponentProps<typeof Button>["size"] }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="outline"
      size={size}
      onClick={async () => {
        await navigator.clipboard.writeText(address);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
      {copied ? "Copied" : "Copy address"}
    </Button>
  );
}

export function ManagerView() {
  const params = useParams<{ address: string }>();
  const raw = params.address ?? "";
  const valid = isAddress(raw);
  const market = useMarket();
  const { address: me } = useAccount();
  const mine = useMemo(
    () =>
      market.status === "ready" && valid
        ? market.syndicates.filter((r) => r.leader.toLowerCase() === raw.toLowerCase()).sort((a, b) => Number(b.id - a.id))
        : [],
    [market, raw, valid],
  );
  const open = mine.filter((r) => r.open);
  const closed = mine.filter((r) => !r.open).sort((a, b) => Number(a.id - b.id));
  const leaders = useMemo(() => new Map(open.map((r) => [r.id, r.leader] as const)), [open]);
  const followers = useFollowers(leaders);
  const mandate = useMandate(valid ? raw : undefined);
  const notes = useMandateNotes(valid ? raw : undefined);

  if (!valid) {
    return (
      <main className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-10">
        <p className="text-muted-foreground">That isn&apos;t a valid address.</p>
      </main>
    );
  }
  if (market.status !== "ready") {
    return (
      <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-10 sm:px-10">
        <Skeleton className="h-14 w-80 rounded-xl" />
        <Skeleton className="h-28 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </main>
    );
  }
  if (mine.length === 0) {
    return (
      <main className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-10">
        <Empty className="rounded-2xl border bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <UserXIcon />
            </EmptyMedia>
            <EmptyTitle>{shortAddress(raw)} hasn&apos;t run a Syndicate yet</EmptyTitle>
            <EmptyDescription>A manager&apos;s record starts with their first Syndicate.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button render={<Link href="/app" />}>See all Syndicates</Button>
          </EmptyContent>
        </Empty>
      </main>
    );
  }

  const stats = mine[0].leaderStats;
  const since = Math.min(...mine.map((r) => r.openedAt).filter((t) => t > 0));
  const feesEarned = mine.reduce((s, r) => s + r.feesUsd, 0);
  const isMe = me?.toLowerCase() === raw.toLowerCase();

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-4 py-8 sm:px-10 sm:py-10">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div className="flex flex-col gap-2.5">
          <span className="text-[13px] text-muted-foreground">
            {mandate.isMandate ? "Manager: an agent's mandate" : "Manager"}
            {isMe && ", that's you"}
            {mandate.data && me?.toLowerCase() === mandate.data.owner.toLowerCase() && ", owned by you"}
          </span>
          <h1 className="flex flex-wrap items-center gap-3 text-[40px] font-semibold break-all sm:text-[54px]">
            {shortAddress(raw)}
            {mandate.isMandate && <AgentBadge />}
          </h1>
          <p className="max-w-[64ch] text-muted-foreground">
            Managing since {formatDate(since)}. Every number on this page is recorded by the Syndicate hook as it happens, not reported
            by the manager.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <CopyAddress address={raw} />
          {isMe && <Button render={<Link href="/desk" />}>Go to your desk</Button>}
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-3 lg:grid-cols-5">
        {[
          ["Net vs holding, all closed", stats.closed === 0 ? "None yet" : formatSignedUsd(stats.netVsHodlUsd), "valued at each close", stats.netVsHodlUsd > 0 && stats.closed > 0],
          ["Syndicates", String(stats.opened), `${open.length} open, ${stats.closed} closed`, false],
          ["Follower joins", String(stats.followerJoins), "across all Syndicates", false],
          ["Fees earned", formatUsd(feesEarned), "for everyone in them", false],
          ["Auto-exits", String(stats.autoExits), stats.autoExits === 0 ? "never broke a floor" : "went below a floor", false],
        ].map(([label, value, sub, good]) => (
          <div key={label as string} className="flex flex-col gap-1 bg-card px-5 py-4 max-sm:last:col-span-2">
            <dt className="text-[13px] text-muted-foreground">{label}</dt>
            <dd className={cn("font-heading text-2xl font-medium", good && "text-highlight")}>{value}</dd>
            <dd className="text-[13px] text-muted-foreground">{sub}</dd>
          </div>
        ))}
      </dl>

      {mandate.data && (
        <div className="flex flex-wrap items-start gap-5">
          <div className="min-w-0 flex-[1_1_420px]">
            <MandateLimits info={mandate.data} pool={mine[0].pool} />
          </div>
          <section className="flex min-w-0 flex-[1_1_420px] flex-col gap-2 rounded-2xl border bg-card p-6" aria-labelledby="notes-heading">
            <h2 id="notes-heading" className="text-[22px] font-semibold">
              What the agent did, and why
            </h2>
            <p className="text-[13px] text-muted-foreground">Each note is written by the agent and stored on-chain with the action.</p>
            {notes.data ? (
              <MandateFeed notes={notes.data} owner={mandate.data.owner} showSyndicate />
            ) : notes.isError ? (
              <p className="text-sm text-muted-foreground">Couldn&apos;t load the agent&apos;s actions. Retrying.</p>
            ) : (
              <Skeleton className="h-40 w-full rounded-2xl" />
            )}
          </section>
        </div>
      )}

      <div className="flex flex-wrap items-stretch gap-5">
        <section className="flex min-w-0 flex-[1_1_420px] flex-col gap-4 rounded-2xl border bg-card p-6" aria-labelledby="results-heading">
          <h2 id="results-heading" className="text-[22px] font-semibold">
            Result per closed Syndicate
          </h2>
          {closed.length === 0 ? (
            <p className="text-muted-foreground">No closed Syndicates yet. The result vs holding is recorded when one closes.</p>
          ) : (
            <ResultChart closed={closed.slice(-20)} />
          )}
          <p className="text-[13px] text-muted-foreground">
            What came out plus fees, minus simply holding what went in, both valued at the price when each Syndicate closed.
          </p>
        </section>

        <section className="flex min-w-0 flex-[1_1_420px] flex-col gap-4 rounded-2xl border bg-card p-6" aria-labelledby="open-heading">
          <h2 id="open-heading" className="text-[22px] font-semibold">
            Open now
          </h2>
          {open.length === 0 && <p className="text-muted-foreground">No open Syndicates right now.</p>}
          <Paged items={open}>
          {(visible) => visible.map((r) => (
            <div key={r.id.toString()} className="flex flex-wrap items-center gap-5 border-b pb-4 last:border-b-0 last:pb-0">
              <SkinRing managerPct={r.managerPct} floorPct={r.floorPct} size={84} thickness={13} label={`${Math.round(r.managerPct)}%`} sublabel="manager" />
              <dl className="grid min-w-0 flex-1 grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                <dt className="text-muted-foreground">Syndicate {r.id.toString()}</dt>
                <dd className="text-right">{formatUsd(r.sizeUsd)}</dd>
                <dt className="text-muted-foreground">Pool</dt>
                <dd className="text-right">{r.pool.pairLabel}</dd>
                <dt className="text-muted-foreground">Fee</dt>
                <dd className="text-right">{formatBps(r.feeBps)}</dd>
                <dt className="text-muted-foreground">Followers</dt>
                <dd className="text-right">{followers.data ? (followers.data.get(r.id)?.length ?? 0) : "—"}</dd>
              </dl>
              <Button variant="outline" size="sm" className="w-full" render={<Link href={`/syndicate/${r.id}`} />}>
                View and join
              </Button>
            </div>
          ))}
          </Paged>
        </section>
      </div>

      <section className="flex flex-col gap-3" aria-labelledby="past-heading">
        <h2 id="past-heading" className="text-[26px] font-semibold">
          Past Syndicates
        </h2>
        {closed.length === 0 ? (
          <p className="text-muted-foreground">None yet.</p>
        ) : (
          <Paged items={[...closed].reverse()}>
          {(visible) => (
          <div className="overflow-x-auto rounded-2xl border bg-card">
            <Table className="min-w-[860px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Syndicate</TableHead>
                  <TableHead>Range at close</TableHead>
                  <TableHead>Ran for</TableHead>
                  <TableHead>Follower joins</TableHead>
                  <TableHead>Fees earned</TableHead>
                  <TableHead>Net vs holding</TableHead>
                  <TableHead>How it ended</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((r) => (
                  <TableRow key={r.id.toString()}>
                    <TableCell>
                      <div className="flex flex-col gap-0.5">
                        <Link href={`/syndicate/${r.id}`} className="font-medium hover:underline">
                          Syndicate {r.id.toString()}
                        </Link>
                        <span className="text-[13px] text-muted-foreground">{r.pool.pairLabel}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      {formatPrice(r.rangeLowUsd)} to {formatPrice(r.rangeHighUsd)}
                    </TableCell>
                    <TableCell>{duration(r.openedAt, r.closedAt)}</TableCell>
                    <TableCell className="font-heading font-medium">{r.followerJoins}</TableCell>
                    <TableCell className="font-heading font-medium">{formatUsd(r.feesUsd)}</TableCell>
                    <TableCell className={cn("font-heading text-[17px] font-medium", r.netVsHodlUsd > 0 && "text-highlight")}>
                      {formatSignedUsd(r.netVsHodlUsd)}
                    </TableCell>
                    <TableCell>
                      <Badge variant={r.exitReason === 2 ? "warn" : "outline"}>{r.exitReason === 2 ? "Auto-exited" : "Closed by manager"}</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          )}
          </Paged>
        )}
      </section>
    </main>
  );
}
