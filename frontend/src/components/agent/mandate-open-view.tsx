"use client";

import { TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { isAddress, type Address } from "viem";
import { useAccount, useChainId, useReadContract } from "wagmi";

import { PoolSelect } from "@/components/pool-select";
import { SetupFields } from "@/components/setup/setup-fields";
import { SkinRing } from "@/components/skin-ring";
import { FlowButton, TxFlowDialog } from "@/components/tx-flow";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { FieldError } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { syndicateAgentMandateAbi } from "@/generated/contracts";
import { useMandate, useMandateBalances, type MandateInfo } from "@/hooks/use-agents";
import { useMarket, type PoolPricing } from "@/hooks/use-market";
import { useTxFlow } from "@/hooks/use-tx-flow";
import { useWriteContract } from "@/hooks/use-write-contract";
import { formatBps, formatUsd, shortAddress } from "@/lib/format";
import { deriveSetup, initialSetup, type SetupState } from "@/lib/setup";
import { poolIdOf } from "@/lib/uniswap";

/** The open form, spending the mandate's own tokens. The floor is the mandate's skin, fixed when it was created. */
function OpenWithMandate({ mandate, info, pool }: { mandate: Address; info: MandateInfo; pool: PoolPricing }) {
  const chainId = useChainId();
  const router = useRouter();
  const { writeContractAsync } = useWriteContract();
  const flow = useTxFlow();
  const floorPct = String(info.limits.skinBps / 100);
  const [state, setRaw] = useState<SetupState>(() => ({
    ...initialSetup(),
    floorPct,
    feePct: String(info.limits.publicTerms.cutBps / 100),
  }));
  // The floor can't be edited: the mandate always uses its own skin.
  const setState = (next: SetupState) => setRaw({ ...next, floorPct });
  const derived = deriveSetup(state, pool);
  const held = useMandateBalances(mandate, [pool.token0, pool.token1]);
  const over = derived.a0 > held[0].balance || derived.a1 > held[1].balance;
  const full = info.openSyndicates >= info.limits.maxOpenSyndicates;
  const problem = full
    ? `The mandate already has ${info.openSyndicates} of ${info.limits.maxOpenSyndicates} Syndicates open.`
    : over
      ? "The mandate doesn't hold that much. Fund it from Your agents first."
      : derived.problem;
  const ready = derived.ready && !problem;

  function submit() {
    const p = derived.params;
    void flow.start({
      title: "Open a Syndicate with your mandate",
      done: "Syndicate opened",
      doneDetail: "Your agent manages it from now on, within your limits.",
      steps: [
        {
          label: "Open Syndicate",
          detail: `Puts ${formatUsd(derived.capitalUsd)} of the mandate's capital into one Uniswap v4 position, with its ${formatBps(info.limits.skinBps)} floor.`,
          pending: "Opening the Syndicate…",
          send: () =>
            writeContractAsync({
              address: mandate,
              abi: syndicateAgentMandateAbi,
              functionName: "openSyndicate",
              args: [pool.key, p.amount0, p.amount1, p.tickLower, p.tickUpper, p.minLiquidity, p.publicTerms],
              chainId,
            }),
        },
      ],
      doneAction: { label: "Back to Your agents", onClick: () => router.push("/desk/agent") },
    });
  }

  return (
    <div className="flex flex-wrap items-start gap-7">
      <div className="min-w-0 flex-[999_1_600px]">
        <SetupFields
          pool={pool}
          state={state}
          setState={setState}
          derived={derived}
          balances={[held[0], held[1]]}
          floorHint="Set by your mandate's limits."
        />
      </div>
      <aside className="flex min-w-0 flex-[1_1_340px] flex-col gap-5 rounded-2xl border bg-card p-6 lg:sticky lg:top-6">
        <h2 className="text-[24px] font-semibold">The mandate&apos;s Syndicate</h2>
        <div className="flex justify-center">
          <SkinRing managerPct={100} floorPct={info.limits.skinBps / 100} size={150} thickness={13} label={formatBps(info.limits.skinBps)} sublabel="its floor" />
        </div>
        <p className="text-[13px] text-muted-foreground">
          The balances shown are the mandate&apos;s, not your wallet&apos;s. The router swaps them to the range&apos;s mix. From then on the agent
          {info.limits.canRebalance ? " rebalances and collects" : " collects fees"} within your limits.
        </p>
        {problem && <FieldError>{problem}</FieldError>}
        <FlowButton flow={flow} className="w-full" label="Open Syndicate" disabled={!ready} onClick={submit} />
        <TxFlowDialog flow={flow} />
      </aside>
    </div>
  );
}

/** /desk/agent/[mandate]/open */
export function MandateOpenView() {
  const params = useParams<{ mandate: string }>();
  const raw = params.mandate ?? "";
  const mandate = isAddress(raw) ? (raw as Address) : undefined;
  const chainId = useChainId();
  const { address: me } = useAccount();
  const market = useMarket();
  const info = useMandate(mandate);
  const allowed = useReadContract({ chainId, address: mandate, abi: syndicateAgentMandateAbi, functionName: "getAllowedPools", query: { enabled: Boolean(mandate) } });
  const allowedIds = new Set((allowed.data ?? []).map((id) => id.toLowerCase()));
  const pools = market.status === "ready" ? market.pools.filter((p) => allowedIds.has(poolIdOf(p.key).toLowerCase())) : [];
  const [selected, setSelected] = useState<string | undefined>();
  const pool = pools.find((p) => poolIdOf(p.key) === selected) ?? pools[0];
  const notOwner = info.data && me && info.data.owner.toLowerCase() !== me.toLowerCase();

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-4 py-8 sm:px-10 sm:py-10">
      <div className="flex flex-col gap-3">
        <Link href="/desk/agent" className="text-[13px] text-muted-foreground hover:text-foreground">
          Back to Your agents
        </Link>
        <h1 className="text-[40px] font-semibold sm:text-[54px]">Open a Syndicate for your agent</h1>
        <p className="max-w-[64ch] text-muted-foreground sm:text-[17px]">
          With mandate {mandate ? shortAddress(mandate) : "…"}&apos;s capital. Once it&apos;s open, the agent manages it.
        </p>
      </div>
      {!mandate || (!info.isLoading && !info.isMandate && market.status === "ready") ? (
        <Alert>
          <TriangleAlertIcon />
          <AlertTitle>That isn&apos;t an agent mandate on this network</AlertTitle>
          <AlertDescription>Go back to Your agents and pick one of yours.</AlertDescription>
        </Alert>
      ) : notOwner ? (
        <Alert>
          <TriangleAlertIcon />
          <AlertTitle>Only the mandate&apos;s owner can open a Syndicate with it</AlertTitle>
          <AlertDescription>Connect the wallet that created it.</AlertDescription>
        </Alert>
      ) : info.data && pool ? (
        <>
          <PoolSelect pools={pools} value={poolIdOf(pool.key)} onChange={setSelected} description="Only the pools the mandate allows." />
          <OpenWithMandate key={poolIdOf(pool.key)} mandate={mandate} info={info.data} pool={pool} />
        </>
      ) : (
        <Skeleton className="h-96 w-full rounded-2xl" />
      )}
    </main>
  );
}
