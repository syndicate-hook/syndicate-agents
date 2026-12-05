"use client";

import { LayersIcon, SearchIcon, TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { ClickableRow } from "@/components/clickable-row";
import { MarketRing } from "@/components/explore/market-ring";
import { SkinRing, SkinRingLegend } from "@/components/skin-ring";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { ManagerLink } from "@/components/agent/manager-link";
import { Badge } from "@/components/ui/badge";
import { Paged } from "@/components/show-more";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useFollowers } from "@/hooks/use-followers";
import { useMarket, type SyndicateRow } from "@/hooks/use-market";
import { formatBps, formatPrice, formatSignedUsd, formatUsd } from "@/lib/format";
import { cn } from "@/lib/utils";

type Sort = "record" | "fee" | "skin";
type Filter = "in-range" | "no-auto-exits";

const SORTS: { value: Sort; label: string }[] = [
  { value: "record", label: "Best track record" },
  { value: "fee", label: "Lowest fee" },
  { value: "skin", label: "Most skin" },
];

function history(row: SyndicateRow) {
  const { closed, autoExits, opened } = row.leaderStats;
  if (closed === 0) return opened <= 1 ? "New manager" : `${opened} opened, none closed yet`;
  const exits = autoExits === 0 ? "no auto-exits" : `${autoExits} auto-exit${autoExits === 1 ? "" : "s"}`;
  return `${closed} closed, ${exits}`;
}

function NetVsHolding({ row, className }: { row: SyndicateRow; className?: string }) {
  if (row.leaderStats.closed === 0) return <span className="text-sm text-muted-foreground">None yet</span>;
  const value = row.leaderStats.netVsHodlUsd;
  return (
    <span className={cn("font-heading font-medium", value > 0 && "text-highlight", className)}>{formatSignedUsd(value)}</span>
  );
}

function RangeCell({ row }: { row: SyndicateRow }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span>
        {formatPrice(row.rangeLowUsd)} to {formatPrice(row.rangeHighUsd)}
      </span>
      <span className="text-[13px] text-muted-foreground">
        {row.pool.pairLabel} {row.pool.key.fee / 10_000}%,{" "}
        {row.inRange ? "in range" : "out of range"}
      </span>
    </div>
  );
}

function RoomBar({ row }: { row: SyndicateRow }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="h-1.5 overflow-hidden rounded-full bg-track" aria-hidden="true">
        <div className="h-full rounded-full bg-follower" style={{ width: `${Math.min(100, row.roomPct)}%` }} />
      </div>
      <span className="text-[13px] text-muted-foreground">{formatUsd(row.roomUsd)} left</span>
    </div>
  );
}

function SkinCell({ row }: { row: SyndicateRow }) {
  return (
    <div className="flex items-center gap-3">
      <SkinRing managerPct={row.managerPct} floorPct={row.floorPct} size={44} />
      <div className="flex flex-col gap-0.5">
        <span className="font-heading font-medium">{Math.round(row.managerPct)}%</span>
        <span className="text-[13px] text-muted-foreground">floor {Math.round(row.floorPct)}%</span>
      </div>
    </div>
  );
}

function SyndicatesTable({ rows, followers }: { rows: SyndicateRow[]; followers: (id: bigint) => string }) {
  return (
    <div className="hidden overflow-hidden rounded-2xl border bg-card md:block">
      <Table className="min-w-[1000px]">
        <TableHeader>
          <TableRow>
            <TableHead className="text-center">Syndicate</TableHead>
            <TableHead>Manager</TableHead>
            <TableHead>Pool and range</TableHead>
            <TableHead>Fee</TableHead>
            <TableHead>Skin</TableHead>
            <TableHead>Room for followers</TableHead>
            <TableHead className="text-center">Followers</TableHead>
            <TableHead>Net vs holding</TableHead>
            <TableHead>
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <ClickableRow key={row.id.toString()} href={`/syndicate/${row.id}`}>
              <TableCell className="text-center">
                <Link
                  href={`/syndicate/${row.id}`}
                  aria-label={`Syndicate ${row.id}`}
                  className="font-heading text-[17px] font-medium tabular-nums hover:text-highlight"
                >
                  {row.id.toString()}
                </Link>
              </TableCell>
              <TableCell>
                <div className="flex flex-col gap-0.5">
                  <ManagerLink address={row.leader} className="font-medium" />
                  <span className="text-[13px] text-muted-foreground">{history(row)}</span>
                </div>
              </TableCell>
              <TableCell>
                <RangeCell row={row} />
              </TableCell>
              <TableCell className="font-heading text-[17px] font-medium">{formatBps(row.feeBps)}</TableCell>
              <TableCell>
                <SkinCell row={row} />
              </TableCell>
              <TableCell className="min-w-[150px]">
                <RoomBar row={row} />
              </TableCell>
              <TableCell className="text-center font-heading font-medium">{followers(row.id)}</TableCell>
              <TableCell>
                <NetVsHolding row={row} className="text-[17px]" />
              </TableCell>
              <TableCell className="text-right">
                <Button variant="outline" size="sm" render={<Link href={`/syndicate/${row.id}`} />}>
                  View
                </Button>
              </TableCell>
            </ClickableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** Phones: one card per Syndicate instead of an 8-column table. */
function SyndicateCards({ rows, followers }: { rows: SyndicateRow[]; followers: (id: bigint) => string }) {
  return (
    <ul className="flex flex-col gap-3 md:hidden">
      {rows.map((row) => (
        <li key={row.id.toString()} className="flex flex-col gap-4 rounded-2xl border bg-card p-5 transition-colors hover:border-follower">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <Link href={`/syndicate/${row.id}`} className="font-heading text-lg font-medium hover:text-highlight">
                Syndicate {row.id.toString()}
              </Link>
              <ManagerLink address={row.leader} className="text-sm" />
              <span className="text-[13px] text-muted-foreground">{history(row)}</span>
            </div>
            <Badge variant={row.inRange ? "soft" : "warn"}>{row.inRange ? "In range" : "Out of range"}</Badge>
          </div>
          <div className="flex items-center gap-4">
            <SkinRing managerPct={row.managerPct} floorPct={row.floorPct} size={72} thickness={13} label={`${Math.round(row.managerPct)}%`} />
            <dl className="grid flex-1 grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Fee</dt>
              <dd className="text-right font-heading font-medium">{formatBps(row.feeBps)}</dd>
              <dt className="text-muted-foreground">Floor</dt>
              <dd className="text-right font-heading font-medium">{Math.round(row.floorPct)}%</dd>
              <dt className="text-muted-foreground">Followers</dt>
              <dd className="text-right font-heading font-medium">{followers(row.id)}</dd>
              <dt className="text-muted-foreground">Record</dt>
              <dd className="text-right">
                <NetVsHolding row={row} />
              </dd>
            </dl>
          </div>
          <div className="flex flex-col gap-1 text-sm">
            <span>
              {formatPrice(row.rangeLowUsd)} to {formatPrice(row.rangeHighUsd)}
            </span>
            <RoomBar row={row} />
          </div>
          <Button variant="outline" className="w-full" render={<Link href={`/syndicate/${row.id}`} />}>
            View Syndicate
          </Button>
        </li>
      ))}
    </ul>
  );
}

function StatStrip({ items }: { items: { label: string; value: string }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border lg:grid-cols-4">
      {items.map((item) => (
        <div key={item.label} className="flex flex-col gap-1 bg-card px-5 py-4 sm:px-6">
          <dt className="text-[13px] text-muted-foreground">{item.label}</dt>
          <dd className="font-heading text-2xl font-medium sm:text-[28px]">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function sortRows(rows: SyndicateRow[], sort: Sort) {
  const copy = [...rows];
  if (sort === "fee") return copy.sort((a, b) => a.feeBps - b.feeBps);
  if (sort === "skin") return copy.sort((a, b) => b.managerPct - a.managerPct);
  // A record still being worked out (NaN) sorts as zero.
  const record = (r: SyndicateRow) => (Number.isFinite(r.leaderStats.netVsHodlUsd) ? r.leaderStats.netVsHodlUsd : 0);
  return copy.sort((a, b) => record(b) - record(a));
}

/**
 * Search: a Syndicate number ("5" or "#5"), any part of the manager's address, or the pool ("mWBTC", "uni / weth").
 */
function matchesSearch(row: SyndicateRow, raw: string) {
  const q = raw.trim().toLowerCase().replace(/^#/, "").replace(/^syndicate\s*/, "");
  if (!q) return true;
  if (/^\d+$/.test(q)) return row.id.toString() === q;
  const compact = (v: string) => v.toLowerCase().replace(/[\s/,]+/g, " ").trim();
  return row.leader.toLowerCase().includes(q) || compact(row.pool.pairLabel).includes(compact(q));
}

export function ExploreView() {
  const market = useMarket();
  const leaders = useMemo(
    () => new Map(market.status === "ready" ? market.syndicates.map((r) => [r.id, r.leader] as const) : []),
    [market],
  );
  const followerData = useFollowers(leaders);
  const followers = (id: bigint) => (followerData.data ? String(followerData.data.get(id)?.length ?? 0) : "—");
  const [sort, setSort] = useState<Sort>("record");
  const [filters, setFilters] = useState<Filter[]>([]);
  const [query, setQuery] = useState("");

  // Sorting by track record waits for the records, so the list appears once, already in order, instead of
  // re-sorting a moment later.
  const waitingForRecords = market.status === "ready" && market.recordsLoading && sort === "record";
  const rows = useMemo(() => {
    if (market.status !== "ready") return [];
    let open = market.syndicates.filter((r) => r.open);
    if (filters.includes("in-range")) open = open.filter((r) => r.inRange);
    if (filters.includes("no-auto-exits")) open = open.filter((r) => r.leaderStats.autoExits === 0);
    if (query.trim()) open = open.filter((r) => matchesSearch(r, query));
    return sortRows(open, sort);
  }, [market, sort, filters, query]);
  // Searching a closed Syndicate's number: say so and link to it, rather than "nothing found".
  const closedMatch =
    market.status === "ready" && /^#?\d+$/.test(query.trim())
      ? market.syndicates.find((r) => !r.open && r.id.toString() === query.trim().replace(/^#/, ""))
      : undefined;

  const stats =
    market.status === "ready"
      ? [
          { label: "Open Syndicates", value: String(market.totals.openSyndicates) },
          { label: "Capital managed", value: formatUsd(market.totals.capitalUsd, { compactAbove: 1e6 }) },
          // Managers' own capital is in the ring above; this shows how much more followers can still put in.
          {
            label: "Room for followers",
            value: formatUsd(
              market.syndicates.filter((r) => r.open).reduce((sum, r) => sum + r.roomUsd, 0),
              { compactAbove: 1e6 },
            ),
          },
          { label: "Open orders", value: String(market.openOrders) },
        ]
      : null;

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-10 px-4 py-10 sm:px-10 sm:py-12">
      <section className="flex flex-wrap items-center justify-between gap-10">
        <div className="flex max-w-3xl flex-[1_1_480px] flex-col gap-5">
          <h1 className="max-w-[13ch] text-[44px] leading-[1.02] font-semibold sm:text-[68px]">
            Follow a manager with more to lose than you.
          </h1>
          <p className="max-w-[56ch] text-base text-muted-foreground sm:text-[17px]">
            Every Syndicate is one Uniswap v4 position. The manager&apos;s own capital sits in it next to yours, and they
            can never hold less than the floor they promised.
          </p>
          <div className="flex flex-wrap gap-2.5">
            <Button render={<Link href="/orders/new" />}>Post an order</Button>
            <Button render={<Link href="/desk/new" />}>Open a Syndicate</Button>
          </div>
        </div>
        <div className="min-w-0 flex-[1_1_440px] lg:max-w-[520px]">
          {market.status === "ready" ? (
            <MarketRing market={market} />
          ) : (
            market.status !== "no-deployment" && (
              <div className="flex items-center justify-center gap-8">
                <Skeleton className="size-[220px] rounded-full" />
                <Skeleton className="h-48 w-48 rounded-2xl" />
              </div>
            )
          )}
        </div>
      </section>

      {market.status === "no-deployment" && (
        <Alert>
          <TriangleAlertIcon />
          <AlertTitle>Syndicate isn&apos;t on this network yet</AlertTitle>
          <AlertDescription>Switch to Unichain Sepolia or Base Sepolia from the network menu at the top.</AlertDescription>
        </Alert>
      )}
      {market.status === "error" && (
        <Alert>
          <TriangleAlertIcon />
          <AlertTitle>Couldn&apos;t read the contracts</AlertTitle>
          <AlertDescription>Check your connection and the network. Retrying automatically.</AlertDescription>
        </Alert>
      )}

      {stats ? (
        <StatStrip items={stats} />
      ) : (
        <Skeleton className="h-[98px] w-full rounded-2xl" />
      )}

      <section className="flex flex-col gap-4" aria-labelledby="syndicates-heading">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 max-sm:w-full max-sm:min-w-0">
            <h2 id="syndicates-heading" className="text-3xl font-semibold">
              Syndicates
            </h2>
            <div className="-mx-4 flex w-[calc(100%+2rem)] items-center gap-x-5 overflow-x-auto px-4 [scrollbar-width:none] max-sm:min-w-0 sm:mx-0 sm:w-auto sm:flex-wrap sm:gap-y-3 sm:overflow-visible sm:px-0">
            <ToggleGroup
              aria-label="Sort"
              value={[sort]}
              onValueChange={(v) => v[0] && setSort(v[0] as Sort)}
              className="shrink-0 sm:flex-wrap"
            >
              {SORTS.map((s) => (
                <ToggleGroupItem key={s.value} value={s.value} variant="chip" size="sm" className="h-9 px-4">
                  {s.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <ToggleGroup
              aria-label="Filter"
              multiple
              value={filters}
              onValueChange={(v) => setFilters(v as Filter[])}
              className="shrink-0 sm:flex-wrap"
            >
              <ToggleGroupItem value="in-range" variant="chip" size="sm" className="h-9 px-4">
                In range
              </ToggleGroupItem>
              <ToggleGroupItem value="no-auto-exits" variant="chip" size="sm" className="h-9 px-4">
                No auto-exits
              </ToggleGroupItem>
            </ToggleGroup>
            </div>
          </div>
          <SkinRingLegend />
        </div>
        <InputGroup className="h-12 max-w-xl">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            aria-label="Search Syndicates"
            placeholder="Search by Syndicate number, manager address or pool"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </InputGroup>

        {(market.status === "loading" || waitingForRecords) && (
          <div className="flex flex-col gap-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-20 w-full rounded-2xl" />
            ))}
          </div>
        )}

        {market.status === "ready" && rows.length === 0 && (
          <Empty className="rounded-2xl border bg-card">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <LayersIcon />
              </EmptyMedia>
              <EmptyTitle>
                {market.totals.openSyndicates === 0
                  ? "No Syndicates yet"
                  : query.trim()
                    ? `Nothing matches "${query.trim()}"`
                    : "Nothing matches these filters"}
              </EmptyTitle>
              <EmptyDescription>
                {market.totals.openSyndicates === 0
                  ? "Open the first one with your own capital, or post an order and let managers come to you."
                  : closedMatch
                    ? `Syndicate ${closedMatch.id} is closed, so it isn't listed here. Its page and record are still there.`
                    : query.trim()
                      ? "Try a Syndicate number like 4, part of a manager's address, or a pool like mWBTC."
                      : "Clear a filter to see every open Syndicate."}
              </EmptyDescription>
            </EmptyHeader>
            {market.totals.openSyndicates > 0 && (query.trim() || filters.length > 0) && (
              <EmptyContent className="flex-row justify-center">
                {closedMatch && <Button render={<Link href={`/syndicate/${closedMatch.id}`} />}>See Syndicate {closedMatch.id.toString()}</Button>}
                <Button
                  variant="outline"
                  onClick={() => {
                    setQuery("");
                    setFilters([]);
                  }}
                >
                  Clear search and filters
                </Button>
              </EmptyContent>
            )}
            {market.totals.openSyndicates === 0 && (
              <EmptyContent className="flex-row justify-center">
                <Button render={<Link href="/desk/new" />}>Open a Syndicate</Button>
                <Button variant="outline" render={<Link href="/orders/new" />}>
                  Post an order
                </Button>
              </EmptyContent>
            )}
          </Empty>
        )}

        {rows.length > 0 && !waitingForRecords && (
          <>
            <Paged items={rows}>
              {(visible) => (
                <>
                  <SyndicatesTable rows={visible} followers={followers} />
                  <SyndicateCards rows={visible} followers={followers} />
                </>
              )}
            </Paged>
            <p className="text-[13px] text-muted-foreground">
              Net vs holding is each manager&apos;s total result across their closed Syndicates, compared with simply
              keeping the tokens.
            </p>
          </>
        )}
      </section>
    </main>
  );
}
