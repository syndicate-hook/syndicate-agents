"use client";

import { SearchXIcon, TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo } from "react";
import { formatUnits } from "viem";
import { useAccount } from "wagmi";

import { AgentBadge } from "@/components/agent/manager-link";
import { AgentNote, MandateLimits } from "@/components/agent/mandate-panel";
import { LiquidityChart } from "@/components/liquidity-chart";
import { SkinRing } from "@/components/skin-ring";
import { JoinPanel } from "@/components/syndicate/join-panel";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Paged } from "@/components/show-more";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useMandate, useMandateNotes, type MandateInfo } from "@/hooks/use-agents";
import { useFollowers } from "@/hooks/use-followers";
import { useSyndicate, type SyndicateRow } from "@/hooks/use-market";
import { usePoolFees } from "@/hooks/use-pool-fees";
import { useSyndicateActivity, type ActivityItem } from "@/hooks/use-syndicate-activity";
import { formatBps, formatPrice, formatSignedUsd, formatUsd, shortAddress, DUST_USD } from "@/lib/format";
import { formatDate, timeAgo } from "@/lib/time";
import { sqrtPriceAtTick, token0PriceInToken1 } from "@/lib/uniswap";

function parseId(raw: string | string[] | undefined): bigint | undefined {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value && /^\d+$/.test(value) ? BigInt(value) : undefined;
}

function statusBadge(row: SyndicateRow) {
  if (!row.open) return <Badge variant={row.exitReason === 2 ? "warn" : "outline"}>{row.exitReason === 2 ? "Auto-exited" : "Closed"}</Badge>;
  return <Badge variant={row.inRange ? "soft" : "warn"}>{row.inRange ? "In range" : "Out of range"}</Badge>;
}

/** Converts a range tick to the volatile token's USD price, matching the Explore list. */
function tickToBasePrice(row: SyndicateRow, tick: number) {
  const { pool } = row;
  const p = token0PriceInToken1(sqrtPriceAtTick(tick), pool.token0.decimals, pool.token1.decimals);
  const baseIs0 = pool.baseToken.address.toLowerCase() === pool.key.currency0.toLowerCase();
  return baseIs0 ? p * pool.usdPerToken1 : p > 0 ? pool.usdPerToken0 / p : 0;
}

function feesUsd(f: { fees0: bigint; fees1: bigint }, row: SyndicateRow) {
  return (
    Number(formatUnits(f.fees0, row.pool.token0.decimals)) * row.pool.usdPerToken0 +
    Number(formatUnits(f.fees1, row.pool.token1.decimals)) * row.pool.usdPerToken1
  );
}

function describeAction(item: ActivityItem, row: SyndicateRow): { text: string; amount?: string } {
  const perShareUsd = row.totalShares > 0n ? row.sizeUsd / Number(row.totalShares) : 0;
  // Shares priced at today's value per share; a closed Syndicate has no shares left to price them, so no amount.
  const worth = (shares: bigint) => (perShareUsd > 0 ? formatUsd(Number(shares) * perShareUsd) : undefined);
  switch (item.kind) {
    case "opened":
      return {
        text: item.viaOrder ? `Opened by filling order ${item.viaOrder}, first follower at their own fee` : "Opened by the manager",
      };
    case "joined":
      return { text: `${shortAddress(item.user)} joined at a ${formatBps(item.cutBps)} fee`, amount: worth(item.shares) };
    case "left":
      return { text: `${shortAddress(item.user)} took money out`, amount: worth(item.shares) };
    case "manager-added":
      return { text: "Manager added more of their own capital", amount: worth(item.shares) };
    case "manager-withdrew":
      return { text: "Manager took some of their own capital out", amount: worth(item.shares) };
    case "rebalanced": {
      const lo = tickToBasePrice(row, item.tickLower);
      const hi = tickToBasePrice(row, item.tickUpper);
      return { text: `Manager moved the range to ${formatPrice(Math.min(lo, hi))} to ${formatPrice(Math.max(lo, hi))}` };
    }
    case "terms":
      return {
        text: `Manager set the fee for new followers to ${formatBps(item.cutBps)}, ${
          item.minJoinValue > 0n
            ? `minimum join ${formatUsd(Number(formatUnits(item.minJoinValue, row.pool.token1.decimals)) * row.pool.usdPerToken1)}`
            : "no minimum to join"
        }. Followers already in keep theirs`,
      };
    case "fees":
      return { text: "Fees collected from the pool and split", amount: formatUsd(feesUsd(item, row)) };
    case "closed":
      return { text: item.autoExit ? "Auto-exited: the manager went below their floor and everyone was paid out" : "Closed by the manager" };
  }
}

/** A row's text, with the fees its transaction collected from the pool (when worth a cent). */
function describe(item: ActivityItem, row: SyndicateRow): { text: string; amount?: string } {
  const d = describeAction(item, row);
  const collected = item.fees ? feesUsd(item.fees, row) : 0;
  if (item.kind === "fees" || collected < DUST_USD) return d;
  return { ...d, text: `${d.text}, collecting ${formatUsd(collected)} in fees first` };
}

function SidePanel({ row, mandate }: { row: SyndicateRow; mandate?: MandateInfo }) {
  const { address } = useAccount();
  const isManager = address?.toLowerCase() === row.leader.toLowerCase();
  const ownsAgent = Boolean(mandate && address?.toLowerCase() === mandate.owner.toLowerCase());

  if (!row.open) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-[28px] font-semibold">{row.exitReason === 2 ? "This Syndicate auto-exited" : "This Syndicate is closed"}</h2>
        <p className="text-muted-foreground">
          {row.exitReason === 2
            ? "The manager withdrew below their floor, so the Syndicate closed and every follower was paid out."
            : "The manager closed it. Every follower's share is waiting for them."}{" "}
          {row.closedAt > 0 && `Closed ${formatDate(row.closedAt)}.`}
        </p>
        <Button size="lg" render={<Link href="/portfolio" />}>
          Collect your payout in Portfolio
        </Button>
      </div>
    );
  }
  if (ownsAgent) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-[28px] font-semibold">Your agent runs this Syndicate</h2>
        <p className="text-muted-foreground">
          Your mandate is its manager. The agent rebalances, collects fees and fills orders within your limits; withdrawing,
          closing and pausing the agent stay with you, from the mandate contract.
        </p>
        <Button size="lg" variant="outline" render={<Link href={`/manager/${row.leader}`} />}>
          See everything your agent did
        </Button>
      </div>
    );
  }
  if (isManager) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-[28px] font-semibold">This is your Syndicate</h2>
        <p className="text-muted-foreground">Rebalance, change your public terms, collect your fees or withdraw from your desk.</p>
        <Button size="lg" render={<Link href="/desk" />}>
          Go to your desk
        </Button>
      </div>
    );
  }
  return <JoinPanel row={row} />;
}

export function SyndicateView() {
  const params = useParams<{ id: string }>();
  const id = parseId(params.id);
  const { market, row } = useSyndicate(id);
  const activity = useSyndicateActivity(row?.id, row?.leader);
  const poolFees = usePoolFees(row ? [row] : []);
  const waiting = (row && poolFees.data?.get(row.id)?.usd) || 0;
  const leaders = useMemo(() => new Map(row ? [[row.id, row.leader] as const] : []), [row]);
  const followerData = useFollowers(leaders);
  const mandate = useMandate(row?.leader);
  const mandateNotes = useMandateNotes(row?.leader);
  // The agent's note for each of this Syndicate's actions, by transaction.
  const noteByTx = useMemo(
    () => new Map((mandateNotes.data ?? []).filter((n) => n.syndicateId === row?.id).map((n) => [n.tx, n] as const)),
    [mandateNotes.data, row?.id],
  );

  if (market.status === "no-deployment") {
    return (
      <main className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-10">
        <Alert>
          <TriangleAlertIcon />
          <AlertTitle>Syndicate isn&apos;t on this network yet</AlertTitle>
          <AlertDescription>Switch to Unichain Sepolia or Base Sepolia from the network menu at the top.</AlertDescription>
        </Alert>
      </main>
    );
  }

  if (market.status === "ready" && !row) {
    return (
      <main className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-10">
        <Empty className="rounded-2xl border bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <SearchXIcon />
            </EmptyMedia>
            <EmptyTitle>There&apos;s no Syndicate {params.id}</EmptyTitle>
            <EmptyDescription>It may be on another network. Browse the open ones instead.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button render={<Link href="/app" />}>See all Syndicates</Button>
          </EmptyContent>
        </Empty>
      </main>
    );
  }

  if (!row) {
    return (
      <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-10 sm:px-10">
        <Skeleton className="h-14 w-72 rounded-xl" />
        <div className="flex flex-wrap gap-6">
          <Skeleton className="h-80 flex-[999_1_600px] rounded-2xl" />
          <Skeleton className="h-[520px] flex-[1_1_360px] rounded-2xl" />
        </div>
      </main>
    );
  }

  const followersUsd = row.sizeUsd - row.managerUsd;
  const followerCount = row ? followerData.data?.get(row.id)?.length ?? (followerData.data ? 0 : undefined) : undefined;
  const { closed, autoExits, netVsHodlUsd } = row.leaderStats;
  const record =
    closed === 0 ? "No closed Syndicates yet" : `${closed} closed, ${autoExits === 0 ? "never auto-exited" : `${autoExits} auto-exit${autoExits === 1 ? "" : "s"}`}`;

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-4 py-8 sm:px-10 sm:py-10">
      <div className="flex flex-col gap-3">
        <Link href="/app" className="text-[13px] text-muted-foreground hover:text-foreground">
          Back to Syndicates
        </Link>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="text-[40px] font-semibold sm:text-[54px]">Syndicate {row.id.toString()}</h1>
          {statusBadge(row)}
          {mandate.isMandate && <AgentBadge />}
        </div>
        <p className="text-muted-foreground">
          {row.pool.pairLabel}, {row.pool.key.fee / 10_000}% pool. Managed by{" "}
          {mandate.isMandate ? "an agent, " : ""}
          <Link href={`/manager/${row.leader}`} className="text-highlight hover:underline">
            {shortAddress(row.leader)}
          </Link>
          , {record.charAt(0).toLowerCase() + record.slice(1)}.
        </p>
      </div>

      {/* Wide screens: two columns. Narrower: one column, with the Join panel right after the stats, before the chart and activity. */}
      <div className="flex flex-col gap-6 xl:flex-row xl:items-start xl:gap-7">
        <div className="contents xl:flex xl:min-w-0 xl:flex-[999_1_600px] xl:flex-col xl:gap-6">
          <section className="flex flex-wrap items-center gap-8 rounded-2xl border bg-card p-6 sm:p-7" aria-labelledby="money-heading">
            <SkinRing
              managerPct={row.managerPct}
              floorPct={row.floorPct}
              size={180}
              thickness={13}
              label={`${Math.round(row.managerPct)}%`}
              sublabel="manager"
              className="mx-auto sm:mx-0"
            />
            <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-4">
              <h2 id="money-heading" className="text-[26px] font-semibold">
                Whose money is in it
              </h2>
              <div className="flex flex-wrap gap-8">
                <div className="flex flex-col gap-0.5">
                  <span className="flex items-center gap-2 font-heading text-[28px] font-medium">
                    <span className="size-2.5 rounded-[3px] bg-manager" aria-hidden="true" />
                    {formatUsd(row.managerUsd)}
                  </span>
                  <span className="text-[13px] text-muted-foreground">the manager&apos;s own, {Math.round(row.managerPct)}%</span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="flex items-center gap-2 font-heading text-[28px] font-medium">
                    <span className="size-2.5 rounded-[3px] bg-follower" aria-hidden="true" />
                    {formatUsd(followersUsd)}
                  </span>
                  <span className="text-[13px] text-muted-foreground">
                    {followerCount === undefined ? "followers" : `${followerCount} follower${followerCount === 1 ? "" : "s"}`},{" "}
                    {Math.round(100 - row.managerPct)}%
                  </span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="flex items-center gap-2 font-heading text-[28px] font-medium">
                    <span className="h-5 w-[3px] rounded-[1px] bg-foreground" aria-hidden="true" />
                    {Math.round(row.floorPct)}%
                  </span>
                  <span className="text-[13px] text-muted-foreground">the floor, the least they can hold</span>
                </div>
              </div>
              <p className="text-sm text-muted-foreground">
                The tick marks the {Math.round(row.floorPct)}% floor. If the manager tries to go below it, the Syndicate closes and
                everyone is paid out.
              </p>
            </div>
          </section>

          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border lg:grid-cols-4">
            {[
              ["Size", formatUsd(row.sizeUsd)],
              ["Fees earned", formatUsd(row.feesUsd)],
              [row.open ? "Room left" : "Opened", row.open ? formatUsd(row.roomUsd) : formatDate(row.openedAt)],
              ["Manager's record", closed === 0 ? "None yet" : formatSignedUsd(netVsHodlUsd)],
            ].map(([label, value], i) => (
              <div key={label} className="flex flex-col gap-1 bg-card px-5 py-4">
                <dt className="text-[13px] text-muted-foreground">{label}</dt>
                <dd className={`font-heading text-2xl font-medium ${i === 3 && closed > 0 && netVsHodlUsd > 0 ? "text-highlight" : ""}`}>
                  {value}
                </dd>
              </div>
            ))}
          </dl>

          {mandate.data && (
            <div className="max-xl:order-3">
              <MandateLimits info={mandate.data} pool={row.pool} />
            </div>
          )}

          <section className="flex flex-col gap-4 rounded-2xl border bg-card p-6 max-xl:order-3" aria-labelledby="position-heading">
            <div className="flex flex-wrap justify-between gap-2">
              <h2 id="position-heading" className="text-[22px] font-semibold">
                Position
              </h2>
              <span className="text-[13px] text-muted-foreground">Everyone in this Syndicate is in this one range</span>
            </div>
            <LiquidityChart pool={row.pool} tickLower={row.tickLower} tickUpper={row.tickUpper} rangeLabel="This Syndicate's range" />
            <p className="text-[13px] text-muted-foreground">
              {waiting >= DUST_USD
                ? `Fees shown up to the last collection; about ${formatUsd(waiting)} more is waiting in the pool until anyone collects it. `
                : "Fees shown up to the last collection; new fees wait in the pool until anyone collects them. "}
              Rebalanced{" "}
              {row.rebalanceCount} time{row.rebalanceCount === 1 ? "" : "s"}.
            </p>
          </section>

          <section className="flex flex-col gap-1 max-xl:order-3" aria-labelledby="activity-heading">
            <h2 id="activity-heading" className="mb-2 text-[22px] font-semibold">
              Activity
            </h2>
            {activity.isLoading && <Skeleton className="h-40 w-full rounded-2xl" />}
            {activity.data && (
              <Paged items={activity.data.items} step={15}>
                {(visible) => (
              <ol className="flex flex-col">
                {visible.map((item, i) => {
                  const { text, amount } = describe(item, row);
                  const agentNote = noteByTx.get(item.tx);
                  return (
                    <li key={`${item.block}-${i}`} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b py-3 last:border-b-0">
                      <span className="w-[72px] shrink-0 text-[13px] text-muted-foreground">{timeAgo(item.time)}</span>
                      <span className="flex min-w-0 flex-[1_1_220px] flex-col gap-1.5">
                        <span>{text}</span>
                        {agentNote && (
                          <AgentNote
                            note={agentNote.note}
                            byOwner={Boolean(mandate.data && agentNote.caller.toLowerCase() === mandate.data.owner.toLowerCase())}
                          />
                        )}
                      </span>
                      {amount && <span className="font-heading font-medium max-sm:pl-[88px]">{amount}</span>}
                    </li>
                  );
                })}
              </ol>
                )}
              </Paged>
            )}
            {activity.isError && <p className="text-sm text-muted-foreground">Couldn&apos;t load the activity. Retrying.</p>}
          </section>
        </div>

        <aside className="flex min-w-0 flex-col rounded-2xl border bg-card p-6 max-xl:order-2 xl:sticky xl:top-6 xl:flex-[1_1_360px]">
          <SidePanel row={row} mandate={mandate.data} />
        </aside>
      </div>
    </main>
  );
}
