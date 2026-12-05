"use client";

import { TriangleAlertIcon } from "lucide-react";
import { useState } from "react";
import type { Address } from "viem";
import { useChainId } from "wagmi";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { getDeployment } from "@/config/deployments";
import { syndicateAgentMandateAbi, syndicateRouterAbi } from "@/generated/contracts";
import type { SyndicateRow } from "@/hooks/use-market";
import { useTx } from "@/hooks/use-tx";
import { useWriteContract } from "@/hooks/use-write-contract";
import { formatUsd } from "@/lib/format";

const BPS = 10_000n;

/**
 * The most shares the manager can withdraw and keep the Syndicate open, matching the router's check
 * `leaderAfter × 10000 ≥ totalAfter × minSkinBps`. With no followers, everything (withdrawing all closes normally).
 */
export function maxWithdrawShares(row: SyndicateRow): bigint {
  const k = BigInt(Math.round(row.floorPct * 100));
  const followers = row.totalShares - row.leaderShares;
  if (followers === 0n) return row.leaderShares;
  if (k >= BPS) return 0n;
  const numerator = row.leaderShares * BPS - k * row.totalShares;
  return numerator > 0n ? numerator / (BPS - k) : 0n;
}

/** `via`: a mandate the connected wallet owns; the withdrawal then goes through it and lands in the mandate. */
export function WithdrawDialog({ row, via }: { row: SyndicateRow; via?: Address }) {
  const yourBalance = via ? "the mandate's claimable balance" : "your balance";
  const claimWith = via ? "Claim it into the mandate on Your agents" : "Withdraw it to your wallet with Claim all";
  const chainId = useChainId();
  const deployment = getDeployment(chainId);
  const { writeContractAsync } = useWriteContract();
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");

  const perShareUsd = row.totalShares > 0n ? row.sizeUsd / Number(row.totalShares) : 0;
  const maxShares = maxWithdrawShares(row);
  const maxUsd = Number(maxShares) * perShareUsd;
  const usd = Number(input.replaceAll(",", ""));
  const valid = usd > 0 && Number.isFinite(usd);
  const requestedShares = valid && perShareUsd > 0 ? BigInt(Math.floor(usd / perShareUsd)) : 0n;
  const shares = requestedShares > row.leaderShares ? row.leaderShares : requestedShares;
  const hasFollowers = row.totalShares > row.leaderShares;
  const closes = hasFollowers && shares > maxShares;

  async function withdraw(s: bigint, closing: boolean) {
    if (!deployment || s === 0n) return;
    const ok = await tx.run(
      closing
        ? { pending: "Closing the Syndicate…", done: `Syndicate ${row.id} closed`, doneDetail: "Everyone was paid out. It's recorded as an auto-exit." }
        : { pending: "Withdrawing…", done: "Withdrawn", doneDetail: `It's in ${yourBalance}. ${claimWith}.` },
      () =>
        via
          ? writeContractAsync({ address: via, abi: syndicateAgentMandateAbi, functionName: "leaderWithdraw", args: [row.id, s], chainId })
          : writeContractAsync({ address: deployment.router, abi: syndicateRouterAbi, functionName: "leaderWithdraw", args: [row.id, s], chainId }),
    );
    if (ok) {
      setOpen(false);
      setInput("");
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>Withdraw</DialogTrigger>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle className="text-2xl">Withdraw capital</DialogTitle>
          <DialogDescription>
            {via ? "The mandate holds" : "You hold"} {formatUsd(row.managerUsd)}, {Math.round(row.managerPct)}% of Syndicate {row.id.toString()}. {via ? "Its" : "Your"} floor is{" "}
            {Math.round(row.floorPct)}%.
          </DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="withdraw-amount">Amount</FieldLabel>
          <InputGroup className="h-14">
            <InputGroupAddon>
              <InputGroupText>$</InputGroupText>
            </InputGroupAddon>
            <InputGroupInput
              id="withdraw-amount"
              inputMode="decimal"
              placeholder="0"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              className="font-heading text-2xl"
            />
          </InputGroup>
          <FieldDescription>
            {hasFollowers ? `Up to ${formatUsd(maxUsd)} keeps it open.` : "No followers yet: you can take any amount. Taking everything closes it."}{" "}
            <button type="button" className="text-foreground underline underline-offset-2" onClick={() => setInput(String(Math.floor(maxUsd)))}>
              Use the limit
            </button>
          </FieldDescription>
        </Field>

        {closes && (
          <Alert className="border-warn bg-warn-surface">
            <TriangleAlertIcon />
            <AlertTitle>This closes Syndicate {row.id.toString()}</AlertTitle>
            <AlertDescription>
              {formatUsd(Math.min(usd, row.managerUsd))} is more than the {formatUsd(maxUsd)} you can take while staying above {Math.round(row.floorPct)}%.
              Instead of a partial withdrawal, the whole Syndicate closes: you and every follower are paid out, and your profile records an
              auto-exit.
            </AlertDescription>
          </Alert>
        )}

        <DialogFooter className="flex-col gap-2 sm:flex-row">
          {closes ? (
            <>
              <Button variant="outline" className="flex-1" disabled={tx.busy || maxShares === 0n} onClick={() => withdraw(maxShares, false)}>
                Withdraw {formatUsd(maxUsd)} instead
              </Button>
              <Button variant="destructive" className="flex-1" disabled={tx.busy} onClick={() => withdraw(shares, true)}>
                {tx.busy && <Spinner data-icon="inline-start" />}
                Withdraw and close
              </Button>
            </>
          ) : (
            <Button className="w-full" size="lg" disabled={tx.busy || shares === 0n} onClick={() => withdraw(shares, false)}>
              {tx.busy && <Spinner data-icon="inline-start" />}
              {tx.status === "wallet" ? "Confirm in your wallet" : tx.status === "pending" ? "Waiting for the network…" : "Withdraw"}
            </Button>
          )}
        </DialogFooter>
        <p className="text-[13px] text-muted-foreground">
          What you take out goes to {yourBalance} on Syndicate first, in both tokens. {claimWith}.
        </p>
      </DialogContent>
    </Dialog>
  );
}
