"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ChevronDownIcon, TriangleAlertIcon } from "lucide-react";
import { erc20Abi, formatEther, parseEther, zeroAddress, type Address } from "viem";
import { useChainId, useReadContract, useSendTransaction } from "wagmi";

import { AgentBadge } from "@/components/agent/manager-link";
import { FeesCard, RebalanceCard, TermsCard } from "@/components/desk/desk-cards";
import { WithdrawDialog } from "@/components/desk/withdraw-dialog";
import { CopyAddress } from "@/components/manager/manager-view";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { syndicateAgentMandateAbi } from "@/generated/contracts";
import { useGasBalance, useSuggestedGasBudget, useMandate, useMandateBalances } from "@/hooks/use-agents";
import { getDeployment } from "@/config/deployments";
import type { PoolPricing, SyndicateRow, TokenInfo } from "@/hooks/use-market";
import { useFollowers } from "@/hooks/use-followers";
import { useTx } from "@/hooks/use-tx";
import { useWalletTokens } from "@/hooks/use-wallet-tokens";
import { useWriteContract } from "@/hooks/use-write-contract";
import { formatToken, formatUsd, shortAddress } from "@/lib/format";
import { parseAmount } from "@/lib/setup";
import { poolIdOf } from "@/lib/uniswap";
import { cn } from "@/lib/utils";

function TxButton({ tx, label, ...props }: { tx: ReturnType<typeof useTx>; label: string } & React.ComponentProps<typeof Button>) {
  return (
    <Button {...props} disabled={props.disabled || tx.busy}>
      {tx.busy && <Spinner data-icon="inline-start" />}
      {tx.status === "wallet" ? "Confirm in your wallet" : tx.status === "pending" ? "Waiting for the network…" : label}
    </Button>
  );
}

/** The tokens of every pool the mandate may work in, once each. */
function tokensOf(pools: PoolPricing[]): TokenInfo[] {
  const seen = new Map<string, TokenInfo>();
  for (const p of pools) for (const t of [p.token0, p.token1]) seen.set(t.address.toLowerCase(), t);
  return [...seen.values()];
}

/** Move tokens between the wallet and the mandate: in by a plain transfer, out only through `withdraw` (to the owner). */
function MoveTokens({ mandate, tokens, held }: { mandate: Address; tokens: TokenInfo[]; held: { token: TokenInfo; balance: bigint }[] }) {
  const chainId = useChainId();
  const { writeContractAsync } = useWriteContract();
  const tx = useTx();
  const [dir, setDir] = useState<"in" | "out">("in");
  const [tokenAddr, setTokenAddr] = useState<string>(tokens[0]?.address ?? "");
  const [value, setValue] = useState("");
  const token = tokens.find((t) => t.address === tokenAddr) ?? tokens[0];
  const wallet = useWalletTokens(token ? [token] : [], mandate);
  if (!token) return null;
  const amount = parseAmount(value, token.decimals);
  const max = dir === "in" ? (wallet[0]?.balance ?? 0n) : (held.find((h) => h.token.address === token.address)?.balance ?? 0n);
  const problem = amount < 0n ? "Enter a number." : amount > max ? (dir === "in" ? "More than your wallet holds." : "More than the mandate holds.") : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup aria-label="Direction" value={[dir]} onValueChange={(v) => v[0] && setDir(v[0] as "in" | "out")}>
          <ToggleGroupItem value="in" variant="chip" size="sm" className="h-8 px-3">
            Fund
          </ToggleGroupItem>
          <ToggleGroupItem value="out" variant="chip" size="sm" className="h-8 px-3">
            Withdraw
          </ToggleGroupItem>
        </ToggleGroup>
        <ToggleGroup aria-label="Token" value={[token.address]} onValueChange={(v) => v[0] && setTokenAddr(v[0])} className="flex-wrap">
          {tokens.map((t) => (
            <ToggleGroupItem key={t.address} value={t.address} variant="chip" size="sm" className="h-8 px-3">
              {t.symbol}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <div className="flex flex-wrap gap-2">
        <InputGroup className="min-w-0 flex-[1_1_180px]">
          <InputGroupInput aria-label={`${dir === "in" ? "Fund" : "Withdraw"} amount`} inputMode="decimal" placeholder="0" value={value} onChange={(e) => setValue(e.target.value)} />
          <InputGroupAddon align="inline-end">
            <InputGroupText>{token.symbol}</InputGroupText>
          </InputGroupAddon>
        </InputGroup>
        <TxButton
          tx={tx}
          variant="outline"
          label={dir === "in" ? "Send to the mandate" : "Withdraw to you"}
          disabled={amount <= 0n || Boolean(problem)}
          onClick={async () => {
            const ok = await tx.run(
              dir === "in"
                ? { pending: `Sending ${token.symbol}…`, done: "Mandate funded" }
                : { pending: `Withdrawing ${token.symbol}…`, done: "Withdrawn to your wallet" },
              () =>
                dir === "in"
                  ? writeContractAsync({ address: token.address, abi: erc20Abi, functionName: "transfer", args: [mandate, amount], chainId })
                  : writeContractAsync({ address: mandate, abi: syndicateAgentMandateAbi, functionName: "withdraw", args: [token.address, amount], chainId }),
            );
            if (ok) setValue("");
          }}
        />
      </div>
      <p className="text-[13px] text-muted-foreground">
        {dir === "in" ? "You have" : "The mandate holds"} {formatToken(max, token.decimals, token.symbol)}.
        {dir === "out" && " Withdrawals always go to you, the owner."}
      </p>
      {problem && <FieldError>{problem}</FieldError>}
    </div>
  );
}

/** Everything the owner of one mandate can do: see its money and Syndicates, fund, withdraw, pause, close. Folds to one line. */
/** The owner's own controls for one of the mandate's Syndicates: the desk's cards, acting through the mandate. */
function ManageSyndicate({ mandate, row }: { mandate: Address; row: SyndicateRow }) {
  const leaders = useMemo(() => new Map([[row.id, row.leader] as const]), [row]);
  const followers = useFollowers(leaders);
  return (
    <div className="flex w-full flex-col gap-4 pt-2">
      <RebalanceCard row={row} via={mandate} />
      <TermsCard row={row} via={mandate} />
      <FeesCard row={row} followers={followers.data?.get(row.id) ?? []} via={mandate} />
    </div>
  );
}

export function MandateOwnerCard({ mandate, pools, rows }: { mandate: Address; pools: PoolPricing[]; rows: SyndicateRow[] }) {
  const chainId = useChainId();
  const { writeContractAsync } = useWriteContract();
  const info = useMandate(mandate);
  const pauseTx = useTx();
  const claimTx = useTx();
  const closeTx = useTx();
  // Folded or not: the owner's choice, else folded when paused or empty (nothing open, nothing held).
  const [expandedChoice, setExpanded] = useState<boolean | undefined>();
  const [managing, setManaging] = useState<string | undefined>();
  const allowed = useReadContract({ chainId, address: mandate, abi: syndicateAgentMandateAbi, functionName: "getAllowedPools" });
  const allowedIds = new Set((allowed.data ?? []).map((id) => id.toLowerCase()));
  const myPools = pools.filter((p) => allowedIds.has(poolIdOf(p.key).toLowerCase()));
  const tokens = tokensOf(myPools);
  const held = useMandateBalances(mandate, tokens);
  const mine = rows.filter((r) => r.leader.toLowerCase() === mandate.toLowerCase());
  const open = mine.filter((r) => r.open);
  const owed = held.filter((h) => h.claimable > 0n);
  const d = info.data;
  const service = getDeployment(chainId)?.agentService;
  const hosted = Boolean(d && service && d.agent.toLowerCase() === service.toLowerCase());
  const budget = useGasBalance(mandate);
  const gasTx = useTx();
  const budgetOutTx = useTx();
  const hireTx = useTx();
  const { sendTransactionAsync } = useSendTransaction();
  const topUp = useSuggestedGasBudget() ?? "0.001";
  const gasSymbol = budget.balance?.symbol ?? "ETH";
  const eth = (wei: bigint) => `${Number(formatEther(wei)).toLocaleString("en-US", { maximumFractionDigits: 4 })} ${gasSymbol}`;
  const empty = open.length === 0 && held.every((h) => h.balance === 0n && h.claimable === 0n);
  const expanded = expandedChoice ?? !(d?.paused || (d && empty));

  return (
    <section className={cn("flex flex-col gap-5 rounded-2xl border bg-card p-6", !expanded && "py-4")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-expanded={expanded}
            aria-label={expanded ? `Fold mandate ${shortAddress(mandate)}` : `Unfold mandate ${shortAddress(mandate)}`}
            onClick={() => setExpanded(!expanded)}
            className="mt-1"
          >
            <ChevronDownIcon className={cn("transition-transform", !expanded && "-rotate-90")} />
          </Button>
        <div className="flex flex-col gap-1">
          <h3 className="flex flex-wrap items-center gap-2 text-[22px] font-semibold">
            <Link href={`/manager/${mandate}`} className="hover:underline">
              Mandate {shortAddress(mandate)}
            </Link>
            <AgentBadge />
            {d?.paused && <Badge variant="warn">Paused</Badge>}
          </h3>
          <span className="text-[13px] text-muted-foreground">
            {!d ? "…" : hosted ? "Run by Syndicate's agent" : "Not run by Syndicate's agent"} · {open.length} open Syndicate{open.length === 1 ? "" : "s"}
            {d ? ` of ${d.limits.maxOpenSyndicates}` : ""} · {d
              ? [
                  d.limits.canRebalance ? `${d.rebalancesUsed} of ${d.rebalanceCap} rebalances used today` : "doesn't rebalance",
                  d.limits.canFillOrders ? "fills orders" : "doesn't fill orders",
                ].join(" · ")
              : ""}
            {budget.balance ? ` · gas budget ${eth(budget.balance.value)}` : ""}
          </span>
        </div>
        </div>
        {expanded && (
        <div className="flex flex-wrap gap-2">
          <CopyAddress address={mandate} size="sm" />
          <Button variant="outline" size="sm" render={<Link href={`/manager/${mandate}`} />}>
            What it did, and why
          </Button>
          <Button size="sm" render={<Link href={`/desk/agent/${mandate}/open`} />} disabled={Boolean(d && open.length >= d.limits.maxOpenSyndicates)}>
            Open a Syndicate with its capital
          </Button>
        </div>
        )}
      </div>

      {expanded && (
        <>

      {budget.isLow && d && (
        <Alert className="border-warn bg-warn-surface">
          <TriangleAlertIcon />
          <AlertTitle>The gas budget is almost empty</AlertTitle>
          <AlertDescription className="flex flex-col gap-2">
            <span>
              The mandate has {eth(budget.balance?.value ?? 0n)} left to pay its agent back for gas: about{" "}
              {(budget.actionsLeft ?? 0n).toString()} more actions at today&apos;s gas price.{" "}
              Syndicate&apos;s agent waits until you top it up: Syndicates that leave their range stay out until then.
            </span>
            <TxButton
              tx={gasTx}
              size="sm"
              variant="outline"
              className="self-start"
              label={`Add ${topUp} ${gasSymbol}`}
              onClick={() =>
                gasTx.run({ pending: "Topping up the gas budget…", done: "Gas budget topped up" }, () =>
                  sendTransactionAsync({ to: mandate, value: parseEther(topUp), chainId }),
                )
              }
            />
          </AlertDescription>
        </Alert>
      )}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="flex flex-col gap-3">
          <h4 className="font-medium">Its money</h4>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border">
            {held.map((h) => (
              <div key={h.token.address} className="flex flex-col gap-0.5 bg-card px-4 py-3">
                <dt className="text-[13px] text-muted-foreground">{h.token.symbol}, idle in the mandate</dt>
                <dd className="font-heading text-lg font-medium">{formatToken(h.balance, h.token.decimals, h.token.symbol)}</dd>
              </div>
            ))}
            <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 bg-card px-4 py-3">
              <div className="flex flex-col gap-0.5">
                <dt className="text-[13px] text-muted-foreground">Gas budget: pays the agent back for each action</dt>
                <dd className="font-heading text-lg font-medium">
                  {budget.balance ? eth(budget.balance.value) : "…"}
                  {budget.actionsLeft !== undefined && (
                    <span className="ml-2 text-[13px] font-normal text-muted-foreground">
                      about {budget.actionsLeft > 10_000n ? "10,000+" : Number(budget.actionsLeft).toLocaleString("en-US")} actions at today&apos;s gas price
                    </span>
                  )}
                </dd>
              </div>
              <div className="flex gap-2">
                <TxButton
                  tx={gasTx}
                  size="sm"
                  variant="outline"
                  label={`Add ${topUp} ${gasSymbol}`}
                  onClick={() =>
                    gasTx.run({ pending: "Topping up the gas budget…", done: "Gas budget topped up" }, () =>
                      sendTransactionAsync({ to: mandate, value: parseEther(topUp), chainId }),
                    )
                  }
                />
                <TxButton
                  tx={budgetOutTx}
                  size="sm"
                  variant="outline"
                  label="Withdraw it"
                  disabled={!budget.balance || budget.balance.value === 0n}
                  onClick={() =>
                    budget.balance &&
                    budgetOutTx.run({ pending: "Withdrawing the gas budget…", done: "Gas budget withdrawn to you" }, () =>
                      writeContractAsync({
                        address: mandate,
                        abi: syndicateAgentMandateAbi,
                        functionName: "withdraw",
                        args: [zeroAddress, budget.balance!.value],
                        chainId,
                      }),
                    )
                  }
                />
              </div>
            </div>
          </dl>
          {owed.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-muted-foreground">
                The router owes it {owed.map((h) => formatToken(h.claimable, h.token.decimals, h.token.symbol)).join(" and ")} (fees and payouts).
              </span>
              <TxButton
                tx={claimTx}
                variant="outline"
                size="sm"
                label="Claim into the mandate"
                onClick={() =>
                  claimTx.run({ pending: "Claiming…", done: "Claimed into the mandate" }, () =>
                    writeContractAsync({
                      address: mandate,
                      abi: syndicateAgentMandateAbi,
                      functionName: "claim",
                      args: [owed.map((h) => h.token.address), "Claimed by the owner."],
                      chainId,
                    }),
                  )
                }
              />
            </div>
          )}
          <MoveTokens mandate={mandate} tokens={tokens} held={held} />
        </div>

        <div className="flex flex-col gap-3">
          <h4 className="font-medium">Its Syndicates</h4>
          {open.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              None open. The agent opens one when it fills an order that fits its limits, or you can open one with its capital.
            </p>
          ) : (
            <ul className="flex flex-col">
              {open.map((r) => (
                <li key={r.id.toString()} className="flex flex-wrap items-center justify-between gap-2 border-b py-2.5 last:border-b-0">
                  <span className="text-sm">
                    <Link href={`/syndicate/${r.id}`} className="font-medium hover:underline">
                      Syndicate {r.id.toString()}
                    </Link>{" "}
                    <span className="text-muted-foreground">
                      {r.pool.pairLabel}, {formatUsd(r.sizeUsd)}, {r.inRange ? "in range" : "out of range"}
                    </span>
                  </span>
                  <div className="flex gap-2">
                  <Button
                    variant={managing === r.id.toString() ? "secondary" : "outline"}
                    size="sm"
                    aria-expanded={managing === r.id.toString()}
                    onClick={() => setManaging(managing === r.id.toString() ? undefined : r.id.toString())}
                  >
                    Manage
                  </Button>
                  <WithdrawDialog row={r} via={mandate} />
                  <TxButton
                    tx={closeTx}
                    variant="outline"
                    size="sm"
                    label="Close"
                    onClick={() =>
                      closeTx.run(
                        { pending: `Closing Syndicate ${r.id}…`, done: `Syndicate ${r.id} closed`, doneDetail: "The mandate's share is now claimable; followers collect theirs." },
                        () => writeContractAsync({ address: mandate, abi: syndicateAgentMandateAbi, functionName: "leaderClose", args: [r.id], chainId }),
                      )
                    }
                  />
                  </div>
                  {managing === r.id.toString() && <ManageSyndicate mandate={mandate} row={r} />}
                </li>
              ))}
            </ul>
          )}

          <h4 className="mt-2 font-medium">The agent</h4>
          <div className="flex flex-wrap gap-2">
            <TxButton
              tx={pauseTx}
              variant={d?.paused ? "default" : "outline"}
              label={d?.paused ? "Resume the agent" : "Pause the agent"}
              disabled={!d}
              onClick={() =>
                d &&
                pauseTx.run(
                  d.paused ? { pending: "Resuming…", done: "Agent resumed" } : { pending: "Pausing…", done: "Agent paused", doneDetail: "It holds until you resume it. You can still act." },
                  () => writeContractAsync({ address: mandate, abi: syndicateAgentMandateAbi, functionName: "setPaused", args: [!d.paused], chainId }),
                )
              }
            />
            {service && d && !hosted && (
              <TxButton
                tx={hireTx}
                variant="outline"
                label="Hire Syndicate's agent"
                onClick={() =>
                  hireTx.run(
                    { pending: "Hiring Syndicate's agent…", done: "Syndicate's agent hired", doneDetail: "It picks the mandate up on its next cycle." },
                    () => writeContractAsync({ address: mandate, abi: syndicateAgentMandateAbi, functionName: "setAgent", args: [service], chainId }),
                  )
                }
              />
            )}
          </div>
          <p className="text-[13px] text-muted-foreground">
            {hosted
              ? "Syndicate's agent runs this mandate within your limits and is paid back for gas from the gas budget. The limits were fixed when you created the mandate; to change them, pause it, withdraw and create a new one."
              : "This mandate's agent isn't Syndicate's agent, so our service doesn't run it. Hire Syndicate's agent to have it managed."}
          </p>
        </div>
      </div>
        </>
      )}
    </section>
  );
}
