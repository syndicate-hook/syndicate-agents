"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";
import { BriefcaseIcon, TriangleAlertIcon, WalletIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useAccount } from "wagmi";

import { hydratedAddress, useHydrated } from "@/hooks/use-hydrated";
import { AddCapitalDialog } from "@/components/desk/add-capital-dialog";
import { CloseCard, FeesCard, RebalanceCard, TermsCard } from "@/components/desk/desk-cards";
import { maxWithdrawShares, WithdrawDialog } from "@/components/desk/withdraw-dialog";
import { ClaimAll } from "@/components/portfolio/portfolio-view";
import { SkinRing } from "@/components/skin-ring";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useFollowers } from "@/hooks/use-followers";
import { usePortfolio } from "@/hooks/use-portfolio";
import { formatPrice, formatUsd } from "@/lib/format";

/** The Desk's heading over an empty or connect state. */
function Centered({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-7 px-4 py-8 sm:px-10 sm:py-10">
      <div className="flex flex-col gap-3">
        <h1 className="text-[40px] font-semibold sm:text-[54px]">Desk</h1>
        <p className="max-w-[60ch] text-muted-foreground">Where managers run their Syndicate.</p>
      </div>
      {children}
    </main>
  );
}

export function DeskView() {
  const { address: connected } = useAccount();
  const address = hydratedAddress(useHydrated(), connected);
  // usePortfolio wraps the market data and adds the wallet's claimable balances.
  const { market, claimables } = usePortfolio();
  const mine = useMemo(
    () =>
      market.status === "ready" && address
        ? market.syndicates.filter((r) => r.open && r.leader.toLowerCase() === address.toLowerCase())
        : [],
    [market, address],
  );
  const [selected, setSelected] = useState<string | undefined>();
  const row = mine.find((r) => r.id.toString() === selected) ?? mine[0];
  const leaders = useMemo(() => new Map(row ? [[row.id, row.leader] as const] : []), [row]);
  const followers = useFollowers(leaders);
  const followerList = row ? (followers.data?.get(row.id) ?? []) : [];

  if (!address) {
    return (
      <Centered>
        <Empty className="rounded-2xl border bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <WalletIcon />
            </EmptyMedia>
            <EmptyTitle>Connect a wallet to manage your Syndicates</EmptyTitle>
            <EmptyDescription>Rebalance, set your terms, collect your fees and withdraw, all from here.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <ConnectButton.Custom>{({ openConnectModal }) => <Button onClick={openConnectModal}>Connect wallet</Button>}</ConnectButton.Custom>
          </EmptyContent>
        </Empty>
      </Centered>
    );
  }
  if (market.status === "no-deployment") {
    return (
      <Centered>
        <Alert>
          <TriangleAlertIcon />
          <AlertTitle>Syndicate isn&apos;t on this network yet</AlertTitle>
          <AlertDescription>Switch to Unichain Sepolia or Base Sepolia from the network menu at the top.</AlertDescription>
        </Alert>
      </Centered>
    );
  }
  if (market.status !== "ready") {
    return (
      <Centered>
        <Skeleton className="h-96 w-full rounded-2xl" />
      </Centered>
    );
  }
  if (!row) {
    return (
      <Centered>
        <Empty className="rounded-2xl border bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <BriefcaseIcon />
            </EmptyMedia>
            <EmptyTitle>You don&apos;t manage a Syndicate yet</EmptyTitle>
            <EmptyDescription>Open one with your own capital, or fill a passive LP&apos;s order and start with a follower.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="flex-row justify-center">
            <Button render={<Link href="/desk/new" />}>Open a Syndicate</Button>
            <Button variant="outline" render={<Link href="/orders" />}>
              Browse orders
            </Button>
            <Button variant="outline" render={<Link href="/desk/agent" />}>
              Let an agent run one
            </Button>
          </EmptyContent>
        </Empty>
      </Centered>
    );
  }

  const perShareUsd = row.totalShares > 0n ? row.sizeUsd / Number(row.totalShares) : 0;
  const maxUsd = Number(maxWithdrawShares(row)) * perShareUsd;

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-7 px-4 py-8 sm:px-10 sm:py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-3">
          <h1 className="text-[40px] font-semibold sm:text-[54px]">Desk</h1>
          <p className="text-muted-foreground">
            Syndicate {row.id.toString()} in the {row.pool.pairLabel} pool, {row.pool.key.fee / 10_000}% fee.
          </p>
          {mine.length > 1 && (
            <ToggleGroup aria-label="Your Syndicates" value={[row.id.toString()]} onValueChange={(v) => v[0] && setSelected(v[0])} className="flex-wrap">
              {mine.map((r) => (
                <ToggleGroupItem key={r.id.toString()} value={r.id.toString()} variant="chip" size="sm" className="h-9 px-4">
                  Syndicate {r.id.toString()}, {r.pool.pairLabel}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          )}
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="outline" render={<Link href={`/syndicate/${row.id}`} />}>
            Public page
          </Button>
          <Button variant="outline" render={<Link href="/desk/agent" />}>
            Your agents
          </Button>
          <Button render={<Link href="/desk/new" />}>Open a Syndicate</Button>
        </div>
      </div>

      {!row.inRange && (
        <Alert className="border-warn bg-warn-surface">
          <TriangleAlertIcon />
          <AlertTitle>Your range missed the price</AlertTitle>
          <AlertDescription>
            {row.pool.baseToken.symbol} is at {formatPrice(row.pool.basePriceUsd)}, outside your {formatPrice(row.rangeLowUsd)} to{" "}
            {formatPrice(row.rangeHighUsd)} range, so the position earns nothing.{" "}
            <a href="#rebalance" className="text-foreground underline underline-offset-2">
              Rebalance now
            </a>
            .
          </AlertDescription>
        </Alert>
      )}

      <div className="flex flex-col gap-4">
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border lg:grid-cols-4">
          {[
            ["You manage", formatUsd(row.sizeUsd)],
            ["Followers", followers.data ? String(followerList.length) : "—"],
            ["Fees earned", formatUsd(row.feesUsd)],
            ["Room for followers", formatUsd(row.roomUsd)],
          ].map(([label, value]) => (
            <div key={label} className="flex flex-col justify-center gap-1 bg-card px-5 py-4">
              <dt className="text-[13px] text-muted-foreground">{label}</dt>
              <dd className="font-heading text-2xl font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        <ClaimAll claimables={claimables} variant="line" />
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <section className="flex flex-wrap items-center gap-6 rounded-2xl border bg-card p-6">
          <SkinRing
            managerPct={row.managerPct}
            floorPct={row.floorPct}
            size={150}
            thickness={13}
            label={`${Math.round(row.managerPct)}%`}
            sublabel="yours"
            className="mx-auto sm:mx-0"
          />
          <div className="flex min-w-0 flex-[1_1_220px] flex-col gap-3">
            <h2 className="text-[22px] font-semibold">Your skin</h2>
            <div className="flex flex-col gap-0.5">
              <span className="font-heading text-[28px] font-medium">{formatUsd(maxUsd)}</span>
              <span className="text-[13px] text-muted-foreground">
                {row.totalShares > row.leaderShares
                  ? `you can withdraw and stay above your ${Math.round(row.floorPct)}% floor`
                  : "you can withdraw: no followers yet"}
              </span>
            </div>
            <p className="text-[13px] text-muted-foreground">
              You hold {formatUsd(row.managerUsd)}. Taking out more than the limit closes the Syndicate, pays every follower out and records an
              auto-exit on your profile.
            </p>
            <div className="flex gap-2">
              <AddCapitalDialog row={row} />
              <WithdrawDialog row={row} />
            </div>
          </div>
        </section>
        <RebalanceCard key={`rb-${row.id}`} row={row} />
        <TermsCard key={`terms-${row.id}`} row={row} />
        <FeesCard row={row} followers={followerList} />
      </div>

      <CloseCard row={row} />
    </main>
  );
}
