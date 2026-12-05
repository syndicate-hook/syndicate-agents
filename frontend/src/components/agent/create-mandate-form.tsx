"use client";

import { useState } from "react";
import { erc20Abi, formatEther, type Address } from "viem";
import { useAccount, useBalance, useChainId, usePublicClient, useSendTransaction } from "wagmi";

import { FlowButton, FlowPlan, TxFlowDialog } from "@/components/tx-flow";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Switch } from "@/components/ui/switch";
import { Toggle } from "@/components/ui/toggle";
import { getDeployment } from "@/config/deployments";
import { syndicateAgentFactoryAbi } from "@/generated/contracts";
import { useSuggestedGasBudget } from "@/hooks/use-agents";
import type { PoolPricing } from "@/hooks/use-market";
import { useTxFlow, type FlowStep } from "@/hooks/use-tx-flow";
import { useWalletTokens } from "@/hooks/use-wallet-tokens";
import { useWriteContract } from "@/hooks/use-write-contract";
import { formatToken, shortAddress } from "@/lib/format";
import { parseAmount, usdToToken1 } from "@/lib/setup";
import { poolIdOf } from "@/lib/uniswap";

/** A range of ±`pct`% around the price, as a width in ticks (upper − lower). */
export function widthTicks(pct: number) {
  return Math.round((2 * Math.log(1 + pct / 100)) / Math.log(1.0001));
}

type Form = {
  /** What the agent is hired to do. Collecting fees and claiming are always on: they only move money in. */
  rebalance: boolean;
  fill: boolean;
  pools: string[];
  minWidthPct: string;
  maxWidthPct: string;
  intervalMin: string;
  perDay: string;
  maxOpen: string;
  minFeePct: string;
  maxSkinPct: string;
  capUsd: string;
  publicFeePct: string;
  minJoinUsd: string;
  fund0: string;
  fund1: string;
  /** Sent to the mandate: pays the agent back for each of its transactions. */
  gas: string;
};

/** The limits we tested on Anvil (contracts/script/CreateMandate.s.sol): a sensible starting point. */
const DEFAULTS: Omit<Form, "rebalance" | "fill" | "pools" | "fund0" | "fund1" | "gas"> = {
  minWidthPct: "2.5",
  maxWidthPct: "20",
  intervalMin: "5",
  perDay: "6",
  maxOpen: "3",
  minFeePct: "10",
  maxSkinPct: "30",
  capUsd: "100000",
  publicFeePct: "15",
  minJoinUsd: "1000",
};

function NumberField(props: { id: string; label: string; value: string; onChange: (v: string) => void; prefix?: string; suffix?: string; hint?: string }) {
  return (
    <Field>
      <FieldLabel htmlFor={props.id}>{props.label}</FieldLabel>
      <InputGroup>
        {props.prefix && (
          <InputGroupAddon>
            <InputGroupText>{props.prefix}</InputGroupText>
          </InputGroupAddon>
        )}
        <InputGroupInput id={props.id} inputMode="decimal" value={props.value} onChange={(e) => props.onChange(e.target.value)} />
        {props.suffix && (
          <InputGroupAddon align="inline-end">
            <InputGroupText>{props.suffix}</InputGroupText>
          </InputGroupAddon>
        )}
      </InputGroup>
      {props.hint && <FieldDescription>{props.hint}</FieldDescription>}
    </Field>
  );
}

/** One ability the agent can be hired for: a switch, and its limits underneath only while it's on. */
function Ability(props: { id: string; title: string; description: string; on: boolean; onChange: (on: boolean) => void; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-4 rounded-xl border p-4">
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor={props.id}>{props.title}</FieldLabel>
          <FieldDescription>{props.description}</FieldDescription>
        </FieldContent>
        <Switch id={props.id} checked={props.on} onCheckedChange={props.onChange} />
      </Field>
      {props.on && props.children && <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{props.children}</div>}
    </div>
  );
}

/**
 * Creates an agent mandate (SyndicateAgentFactory.createMandate) with limits written in plain units, and funds it
 * from the wallet in the same flow. The limits can never change afterwards: a new mandate is the way to change them.
 */
export function CreateMandateForm({ pools, preferredPoolId }: { pools: PoolPricing[]; preferredPoolId?: string }) {
  const chainId = useChainId();
  const deployment = getDeployment(chainId);
  const client = usePublicClient({ chainId });
  const { address: me } = useAccount();
  const { writeContractAsync } = useWriteContract();
  const { sendTransactionAsync } = useSendTransaction();
  const native = useBalance({ chainId, address: me, query: { enabled: Boolean(me), refetchInterval: 8_000 } });
  const flow = useTxFlow();
  const [form, setForm] = useState<Form>({
    rebalance: true,
    fill: true,
    pools: [preferredPoolId ?? (pools[0] ? poolIdOf(pools[0].key) : "")].filter(Boolean),
    fund0: "",
    fund1: "",
    gas: "",
    ...DEFAULTS,
  });
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));

  const chosen = pools.filter((p) => form.pools.includes(poolIdOf(p.key)));
  // Values (capital per order, minimum join) are in the first allowed pool's second token, like every value in
  // the contracts; the funding inputs are that pool's two tokens.
  const main = chosen[0];
  const wallet = useWalletTokens(main ? [main.token0, main.token1] : [], deployment?.agentFactory);

  const n = (s: string) => Number(s.replaceAll(",", "").trim());
  const minW = widthTicks(n(form.minWidthPct));
  const maxW = widthTicks(n(form.maxWidthPct));
  const fund0 = main ? parseAmount(form.fund0, main.token0.decimals) : 0n;
  const fund1 = main ? parseAmount(form.fund1, main.token1.decimals) : 0n;
  // Every mandate is run by Syndicate's agent service: our agent program with the rules decider. The mandate's
  // limits bind it on-chain whatever it does.
  const service = deployment?.agentService;
  // Empty until the owner types their own: then it follows the live suggestion (100 actions at today's gas price).
  const suggestedGas = useSuggestedGasBudget();
  const gasInput = form.gas || suggestedGas || "";
  const gas = parseAmount(gasInput, 18);
  const gasSymbol = native.data?.symbol ?? "ETH";

  // Range bounds bind every range the agent picks, whether rebalancing or filling an order.
  const picksRanges = form.rebalance || form.fill;

  let problem: string | null = null;
  if (!service) problem = "Syndicate's agent isn't running on this network yet.";
  else if (chosen.length === 0) problem = "Allow at least one pool.";
  else if (picksRanges && (!(n(form.minWidthPct) > 0) || !(n(form.maxWidthPct) >= n(form.minWidthPct)) || minW <= 0))
    problem = "The widest range must be at least the narrowest, and both above 0%.";
  else if (form.rebalance && !(n(form.intervalMin) >= 0)) problem = "Set the minutes between rebalances (0 for none).";
  else if (form.rebalance && !(n(form.perDay) >= 1 && n(form.perDay) <= 255)) problem = "Rebalances a day must be between 1 and 255.";
  else if (form.fill && !(n(form.minFeePct) >= 0 && n(form.minFeePct) <= 100)) problem = "The minimum order fee must be between 0% and 100%.";
  else if (form.fill && !(n(form.capUsd) > 0)) problem = "Set the most capital the agent may put into one order.";
  else if (form.fill && !(n(form.publicFeePct) >= 0 && n(form.publicFeePct) <= 100)) problem = "The public fee must be between 0% and 100%.";
  else if (form.fill && !(n(form.minJoinUsd) >= 0)) problem = "Set a minimum join (0 for none).";
  else if (!(n(form.maxOpen) >= 1 && n(form.maxOpen) <= 255)) problem = "Open Syndicates must be between 1 and 255.";
  else if (!(n(form.maxSkinPct) > 0 && n(form.maxSkinPct) <= 100)) problem = "The skin must be above 0% and at most 100%.";
  else if (fund0 < 0n || fund1 < 0n) problem = "Enter a number to fund it with (or leave it empty).";
  else if (main && (fund0 > (wallet[0]?.balance ?? 0n) || fund1 > (wallet[1]?.balance ?? 0n))) problem = "Not enough tokens in your wallet.";
  else if (gas <= 0n) problem = "Give the agent a gas budget: it only acts for mandates that pay it back.";
  else if (native.data && gas >= native.data.value) problem = `Not enough ${gasSymbol} in your wallet for this and your own gas.`;

  const plan = ["create the mandate", fund0 > 0n && main && `send ${main.token0.symbol}`, fund1 > 0n && main && `send ${main.token1.symbol}`, gas > 0n && "fill its gas budget"].filter(
    (s): s is string => Boolean(s),
  );

  function submit() {
    if (!deployment?.agentFactory || !main || !me || !client || !service) return;
    const agent = service;
    const factory = deployment.agentFactory;
    // A switched-off ability's limits are sent as zero: the contract ignores them and refuses the action itself.
    const { rebalance, fill } = form;
    const limits = {
      canRebalance: rebalance,
      canFillOrders: fill,
      minWidthTicks: picksRanges ? minW : 0,
      maxWidthTicks: picksRanges ? maxW : 0,
      minRebalanceInterval: rebalance ? Math.round(n(form.intervalMin) * 60) : 0,
      maxRebalancesPerDay: rebalance ? Math.round(n(form.perDay)) : 0,
      maxOpenSyndicates: Math.round(n(form.maxOpen)),
      minOrderCutBps: fill ? Math.round(n(form.minFeePct) * 100) : 0,
      skinBps: Math.round(n(form.maxSkinPct) * 100),
      maxCapitalPerFill: fill ? usdToToken1(n(form.capUsd), main) : 0n,
      publicTerms: fill
        ? { cutBps: Math.round(n(form.publicFeePct) * 100), minJoinValue: usdToToken1(n(form.minJoinUsd), main) }
        : { cutBps: 0, minJoinValue: 0n },
    };
    // The new mandate's address is known once the first step is mined: the last one the factory lists for us.
    const newest = async (): Promise<Address> => {
      const list = await client.readContract({ address: factory, abi: syndicateAgentFactoryAbi, functionName: "getMandatesOf", args: [me] });
      const last = list[list.length - 1];
      if (!last) throw new Error("The new mandate isn't visible yet. Try again in a moment.");
      return last;
    };
    const steps: FlowStep[] = [
      {
        label: "Create the mandate",
        detail: "Deploys your mandate with these limits. They can never change; you'd create a new mandate instead.",
        pending: "Creating your mandate…",
        send: () =>
          writeContractAsync({
            address: factory,
            abi: syndicateAgentFactoryAbi,
            functionName: "createMandate",
            args: [agent, limits, chosen.map((p) => p.key)],
            chainId,
          }),
      },
    ];
    for (const [token, amount] of [
      [main.token0, fund0],
      [main.token1, fund1],
    ] as const) {
      if (amount <= 0n) continue;
      steps.push({
        label: `Send ${token.symbol}`,
        detail: `Moves ${formatToken(amount, token.decimals, token.symbol)} into the mandate. Only you can take it out again.`,
        pending: `Sending ${token.symbol}…`,
        send: async () =>
          writeContractAsync({ address: token.address, abi: erc20Abi, functionName: "transfer", args: [await newest(), amount], chainId }),
      });
    }
    if (gas > 0n) {
      steps.push({
        label: "Fill its gas budget",
        detail: `Sends ${formatEther(gas)} ${gasSymbol} to the mandate. After each action it pays the agent back what the gas cost, so you only pay for your own agent's work. You can withdraw what's left.`,
        pending: "Filling the gas budget…",
        send: async () => sendTransactionAsync({ to: await newest(), value: gas, chainId }),
      });
    }
    void flow.start({
      title: "Create your agent's mandate",
      done: "Mandate created",
      doneDetail: "Syndicate's agent picks it up on its next cycle, within a minute.",
      steps,
      onDone: () => set({ fund0: "", fund1: "", gas: "" }),
    });
  }

  const togglePool = (id: string) => set({ pools: form.pools.includes(id) ? form.pools.filter((p) => p !== id) : [...form.pools, id] });

  return (
    <section className="flex flex-col gap-6 rounded-2xl border bg-card p-6" aria-labelledby="create-heading">
      <div className="flex flex-col gap-1">
        <h2 id="create-heading" className="text-[22px] font-semibold">
          Create an agent mandate
        </h2>
        <p className="text-muted-foreground">
          A contract that manages Syndicates for you. Switch on what the agent may do; it can never do anything else, and only within the
          limits you set. Only you can take money out. Everything here is fixed for good: to change it, create a new mandate.
        </p>
      </div>

      {service && (
        <p className="text-sm text-muted-foreground">
          Run by Syndicate&apos;s agent ({shortAddress(service)}): nothing to install. It pays gas up front and the mandate pays it back from the
          gas budget below, so you pay only for your own Syndicates. It never holds your tokens, and you can pause it at any time.
        </p>
      )}

      <Field>
        <FieldLabel>Pools it may work in</FieldLabel>
        <div className="flex flex-wrap gap-2">
          {pools.map((p) => {
            const id = poolIdOf(p.key);
            return (
              <Toggle key={id} variant="chip" size="sm" className="h-9 px-4" pressed={form.pools.includes(id)} onPressedChange={() => togglePool(id)}>
                {p.pairLabel} {p.key.fee / 10_000}%
              </Toggle>
            );
          })}
        </div>
        <FieldDescription>Where it may fill orders, and where you may open Syndicates with the mandate&apos;s capital.</FieldDescription>
      </Field>

      <div className="flex flex-col gap-3">
        <Ability
          id="can-rebalance"
          title="Rebalance"
          description="Move a Syndicate's range back around the price when it drifts out and stops earning fees."
          on={form.rebalance}
          onChange={(on) => set({ rebalance: on })}
        >
          <NumberField id="min-width" label="Narrowest range" prefix="±" suffix="%" value={form.minWidthPct} onChange={(v) => set({ minWidthPct: v })} hint="Around the price." />
          <NumberField id="max-width" label="Widest range" prefix="±" suffix="%" value={form.maxWidthPct} onChange={(v) => set({ maxWidthPct: v })} hint="The agent picks a width between the two." />
          <NumberField id="interval" label="Minutes between rebalances" suffix="min" value={form.intervalMin} onChange={(v) => set({ intervalMin: v })} hint="Per Syndicate, on top of the hook's own cooldown." />
          <NumberField id="per-day" label="Rebalances a day" value={form.perDay} onChange={(v) => set({ perDay: v })} hint="Across all its Syndicates." />
        </Ability>
        <Ability
          id="can-fill"
          title="Fill orders"
          description="Open a new Syndicate by matching a passive LP's order, putting in the mandate's own capital as skin."
          on={form.fill}
          onChange={(on) => set({ fill: on })}
        >
          {!form.rebalance && (
            <>
              <NumberField id="min-width" label="Narrowest range" prefix="±" suffix="%" value={form.minWidthPct} onChange={(v) => set({ minWidthPct: v })} hint="Around the price." />
              <NumberField id="max-width" label="Widest range" prefix="±" suffix="%" value={form.maxWidthPct} onChange={(v) => set({ maxWidthPct: v })} hint="The agent picks a width between the two." />
            </>
          )}
          <NumberField id="min-fee" label="Orders must pay at least" suffix="%" value={form.minFeePct} onChange={(v) => set({ minFeePct: v })} hint="The order's fee is the mandate's pay." />
          <NumberField id="cap" label="Capital per order" prefix="$" value={form.capUsd} onChange={(v) => set({ capUsd: v })} hint={main ? `Of the mandate's own, valued in ${main.token1.symbol}.` : undefined} />
          <NumberField id="public-fee" label="Fee for new followers" suffix="%" value={form.publicFeePct} onChange={(v) => set({ publicFeePct: v })} hint="Of the Syndicates it opens." />
          <NumberField id="min-join" label="Minimum join" prefix="$" value={form.minJoinUsd} onChange={(v) => set({ minJoinUsd: v })} />
        </Ability>
        <div className="flex flex-col gap-1 rounded-xl border border-dashed p-4">
          <span className="text-sm font-medium">Collect fees and claim: always on</span>
          <span className="text-sm text-muted-foreground">
            They only move money into your Syndicates and the mandate, never out, so they need no switch.
          </span>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <NumberField id="max-open" label="Open Syndicates at once" value={form.maxOpen} onChange={(v) => set({ maxOpen: v })} hint="Yours and the agent's." />
        <NumberField id="max-skin" label="Skin it keeps" suffix="%" value={form.maxSkinPct} onChange={(v) => set({ maxSkinPct: v })} hint="Its floor in every Syndicate; orders asking for more are skipped." />
      </div>

      {main && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <NumberField
            id="fund0"
            label={`Fund it with ${main.token0.symbol} (optional)`}
            suffix={main.token0.symbol}
            value={form.fund0}
            onChange={(v) => set({ fund0: v })}
            hint={wallet[0] ? `You have ${formatToken(wallet[0].balance, main.token0.decimals, main.token0.symbol)}.` : undefined}
          />
          <NumberField
            id="fund1"
            label={`Fund it with ${main.token1.symbol} (optional)`}
            suffix={main.token1.symbol}
            value={form.fund1}
            onChange={(v) => set({ fund1: v })}
            hint={wallet[1] ? `You have ${formatToken(wallet[1].balance, main.token1.decimals, main.token1.symbol)}.` : undefined}
          />
          <NumberField
            id="agent-gas"
            label="Gas budget"
            suffix={gasSymbol}
            value={gasInput}
            onChange={(v) => set({ gas: v })}
            hint="About 100 agent actions at today's gas price. Held by the mandate, it pays the agent back for each one; top it up or withdraw it later."
          />
        </div>
      )}

      {problem && <FieldError>{problem}</FieldError>}
      <div className="flex flex-col gap-2">
        <FlowButton flow={flow} className="w-full sm:w-auto sm:self-start" label="Create mandate" disabled={Boolean(problem)} onClick={submit} />
        {!problem && <FlowPlan steps={plan} />}
      </div>
      <TxFlowDialog flow={flow} />
    </section>
  );
}
