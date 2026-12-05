"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";
import { TriangleAlertIcon, WalletIcon } from "lucide-react";
import Link from "next/link";
import { useAccount } from "wagmi";

import { CreateMandateForm } from "@/components/agent/create-mandate-form";
import { MandateOwnerCard } from "@/components/agent/mandate-owner-card";
import { sortPools } from "@/components/pool-select";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { demoPoolKey } from "@/config/deployments";
import { useMyMandates } from "@/hooks/use-agents";
import { useMarket } from "@/hooks/use-market";
import { poolIdOf } from "@/lib/uniswap";

/** /desk/agent: create agent mandates and run the ones you own. */
export function AgentDeskView() {
  const { isConnected } = useAccount();
  const market = useMarket();
  const mandates = useMyMandates();

  const header = (
    <div className="flex flex-col gap-3">
      <Link href="/desk" className="text-[13px] text-muted-foreground hover:text-foreground">
        Back to your desk
      </Link>
      <h1 className="text-[40px] font-semibold sm:text-[54px]">Your agents</h1>
      <p className="max-w-[68ch] text-muted-foreground sm:text-[17px]">
        Let an AI agent manage Syndicates with your capital. It works through a mandate: a contract you own, with limits the agent can never
        break. You choose what it may do: rebalance, fill passive LPs&apos; orders, or both. It always collects fees, and only you can take money out.
      </p>
    </div>
  );

  if (!isConnected) {
    return (
      <main className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-4 py-8 sm:px-10 sm:py-10">
        {header}
        <Empty className="rounded-2xl border bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <WalletIcon />
            </EmptyMedia>
            <EmptyTitle>Connect a wallet to create or run an agent</EmptyTitle>
            <EmptyDescription>Your wallet becomes the mandate&apos;s owner: the only one who can take money out.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <ConnectButton.Custom>{({ openConnectModal }) => <Button onClick={openConnectModal}>Connect wallet</Button>}</ConnectButton.Custom>
          </EmptyContent>
        </Empty>
      </main>
    );
  }

  if (market.status === "no-deployment" || (market.status === "ready" && !market.deployment.agentFactory)) {
    return (
      <main className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-4 py-8 sm:px-10 sm:py-10">
        {header}
        <Alert>
          <TriangleAlertIcon />
          <AlertTitle>Agents aren&apos;t on this network yet</AlertTitle>
          <AlertDescription>Switch networks from the menu at the top.</AlertDescription>
        </Alert>
      </main>
    );
  }

  if (market.status !== "ready") {
    return (
      <main className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-4 py-8 sm:px-10 sm:py-10">
        {header}
        <Skeleton className="h-96 w-full rounded-2xl" />
      </main>
    );
  }

  const demoId = poolIdOf(demoPoolKey(market.deployment));
  const pools = sortPools(market.pools, demoId);
  const mine = [...(mandates.data ?? [])].reverse();

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-4 py-8 sm:px-10 sm:py-10">
      {header}
      {mine.length > 0 && (
        <div className="flex flex-col gap-5">
          {mine.map((m) => (
            <MandateOwnerCard key={m} mandate={m} pools={pools} rows={market.syndicates} />
          ))}
        </div>
      )}
      <CreateMandateForm pools={pools} preferredPoolId={demoId} />
    </main>
  );
}
