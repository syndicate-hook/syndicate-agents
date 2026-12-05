"use client";

import { ArrowRightIcon, ArrowUpRightIcon, CheckIcon, PlusIcon, XIcon } from "lucide-react";
import { animate, motion, useInView, useReducedMotion } from "motion/react";
import Image from "next/image";
import Link from "next/link";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useChainId } from "wagmi";

import { Logo } from "@/components/site-header";
import { SkinRing } from "@/components/skin-ring";
import { Button } from "@/components/ui/button";
import { getDeployment } from "@/config/deployments";
import { useMarket } from "@/hooks/use-market";
import { formatUsd, shortAddress } from "@/lib/format";
import { cn } from "@/lib/utils";
import { explorerAddressUrl } from "@/lib/wagmi";
import { LITEPAPER_URL } from "@/config/links";

const REPO = "https://github.com/0xEunum/syndicate";
// Every glowing panel uses the same light: a soft magenta fading down from the top.

/** Fades a section up the first time it scrolls into view (just appears with reduced motion). */
function Reveal({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.6, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

/** A number that counts up once it's on screen. */
function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const reduceMotion = useReducedMotion();
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!inView || reduceMotion) return;
    const controls = animate(0, value, { duration: 1.3, ease: [0.22, 1, 0.36, 1], onUpdate: setShown });
    return () => controls.stop();
  }, [inView, reduceMotion, value]);
  return <span ref={ref}>{format(reduceMotion ? value : shown)}</span>;
}

function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="font-heading text-[13px] font-medium tracking-[0.2em] text-highlight uppercase">{children}</p>;
}

function SectionTitle({ eyebrow, children, className }: { eyebrow: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex max-w-3xl flex-col gap-3.5", className)}>
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2 className="text-[36px] leading-[1.06] font-semibold tracking-[-0.01em] sm:text-[52px]">{children}</h2>
    </div>
  );
}

function FloatCard({ swatch, label, value, note, className }: { swatch: ReactNode; label: string; value: string; note?: string; className?: string }) {
  return (
    <div className={cn("rounded-2xl border bg-card px-4 py-3 shadow-[0_20px_40px_-12px_rgb(0_0_0/0.45)]", className)}>
      <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
        {swatch}
        {label}
      </div>
      <div className="font-heading text-[24px] font-semibold">
        {value} {note && <span className="text-[14px] font-medium text-muted-foreground">{note}</span>}
      </div>
    </div>
  );
}

/** The hero picture: one Syndicate's skin ring, with who owns what around it. Illustrative numbers. */
function HeroVisual() {
  return (
    <div className="relative mx-auto flex w-full max-w-[520px] flex-col items-center gap-4 md:block md:h-[540px]">
      <div className="pointer-events-none absolute inset-6 rounded-full bg-[radial-gradient(circle,rgb(202_64_127/0.28),transparent_62%)]" aria-hidden="true" />
      <div className="relative md:absolute md:top-[70px] md:left-[60px]">
        <SkinRing managerPct={72} floorPct={30} size={400} thickness={11} label="72%" sublabel="the manager's own" className="hidden md:block" />
        <SkinRing managerPct={72} floorPct={30} size={280} thickness={12} label="72%" sublabel="manager's own" className="md:hidden" />
      </div>
      <div className="relative grid w-full grid-cols-1 gap-2.5 sm:grid-cols-3 md:contents">
        <FloatCard
          className="md:absolute md:top-[26px] md:right-0"
          swatch={<span className="size-2.5 rounded-[3px] bg-manager" />}
          label="Manager's own"
          value="$124,602"
        />
        <FloatCard
          className="md:absolute md:bottom-[96px] md:-left-6"
          swatch={<span className="size-2.5 rounded-[3px] bg-follower" />}
          label="5 followers, fee locked"
          value="$48,456"
          note="at 15%"
        />
        <FloatCard
          className="md:absolute md:right-2 md:bottom-[34px]"
          swatch={<span className="h-3.5 w-[3px] rounded-[1px] bg-foreground" />}
          label="The floor"
          value="30%"
          note="can't go below"
        />
      </div>
    </div>
  );
}

/** Where the live numbers come from: the hook's address, linked to the explorer when there is one. */
function LiveSource({ ready }: { ready: boolean }) {
  const chainId = useChainId();
  const deployment = getDeployment(chainId);
  if (!ready || !deployment) {
    return <p className="text-[12.5px] text-muted-foreground/80">Connect to Unichain Sepolia or Base Sepolia to see live numbers.</p>;
  }
  const url = explorerAddressUrl(chainId, deployment.hook);
  const hook = <span className="font-mono text-foreground/80">{shortAddress(deployment.hook)}</span>;
  return (
    <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
      <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
      Live from the hook{" "}
      {url ? (
        <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 hover:text-foreground">
          {hook}
          <ArrowUpRightIcon className="size-3" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      ) : (
        hook
      )}
    </p>
  );
}

/** Live numbers from the contracts on the connected network. */
function LiveStrip() {
  const market = useMarket();
  const ready = market.status === "ready" ? market : null;
  const capital = ready?.totals.capitalUsd ?? 0;
  const own = ready && capital > 0 ? (ready.totals.managersUsd / capital) * 100 : 0;
  const floorsBroken = ready ? ready.syndicates.filter((r) => !r.open && r.exitReason === 2).length : 0;
  const items = [
    { label: "Capital in Syndicates", value: capital, format: (n: number) => formatUsd(n, { compactAbove: 1e6 }), note: "read live from the contracts" },
    { label: "Managers' own money", value: own, format: (n: number) => `${Math.round(n)}%`, note: "of every dollar managed" },
    { label: "Open Syndicates", value: ready?.totals.openSyndicates ?? 0, format: (n: number) => String(Math.round(n)), note: `plus ${ready?.openOrders ?? 0} orders waiting` },
    { label: "Floors broken", value: floorsBroken, format: (n: number) => String(Math.round(n)), note: "auto-exits, recorded on-chain" },
  ];
  return (
    <div className="flex flex-col gap-2.5">
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border lg:grid-cols-4">
        {items.map((it) => (
          <div key={it.label} className="flex flex-col gap-1 bg-card px-5 py-5 sm:px-6">
            <dt className="text-[13.5px] text-muted-foreground">{it.label}</dt>
            <dd className="font-heading text-[30px] font-semibold sm:text-[34px]">{ready ? <CountUp value={it.value} format={it.format} /> : "—"}</dd>
            <dd className="text-[12.5px] text-muted-foreground">{it.note}</dd>
          </div>
        ))}
      </dl>
      <LiveSource ready={Boolean(ready)} />
    </div>
  );
}

/** A screenshot of the app in a browser window, matching the current theme. */
function BrowserFrame({ src, url, alt, small }: { src: string; url: string; alt: string; small?: boolean }) {
  return (
    <figure
      className={cn(
        "overflow-hidden rounded-2xl border bg-card shadow-[0_40px_80px_-30px_rgb(0_0_0/0.55)]",
        small ? "w-full" : "w-full lg:w-[82%]",
      )}
    >
      <div className="flex items-center gap-2 border-b px-4 py-2.5">
        <span className="size-2.5 rounded-full bg-track" />
        <span className="size-2.5 rounded-full bg-track" />
        <span className="size-2.5 rounded-full bg-track" />
        <span className="ml-3 truncate rounded-md bg-muted px-3 py-0.5 text-[12px] text-muted-foreground">syndicate / {url}</span>
      </div>
      {/* Phones: the left part of the screen at a readable size, cropped by the frame. */}
      <div className="max-sm:aspect-[5/4] max-sm:overflow-hidden">
        <Image
          src={`/landing/${src}-dark.png`}
          alt={alt}
          width={2160}
          height={1350}
          className="hidden w-full max-sm:w-[170%] max-sm:max-w-none dark:block"
          sizes="(min-width: 1024px) 900px, 170vw"
        />
        <Image
          src={`/landing/${src}-light.png`}
          alt={alt}
          width={2160}
          height={1350}
          className="w-full max-sm:w-[170%] max-sm:max-w-none dark:hidden"
          sizes="(min-width: 1024px) 900px, 170vw"
        />
      </div>
    </figure>
  );
}

function Problem({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border bg-card p-6 sm:p-7">
      <span className="grid size-9 place-items-center rounded-xl bg-warn/30 text-highlight">
        <XIcon className="size-4" />
      </span>
      <h3 className="text-[22px] font-semibold">{title}</h3>
      <p className="leading-relaxed text-muted-foreground">{children}</p>
    </div>
  );
}

function Bars({ lo, hi, price, n = 28 }: { lo: number; hi: number; price: number; n?: number }) {
  return (
    <div className="flex h-[110px] w-full items-end gap-1" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => {
        const v = 0.16 + 0.84 * Math.exp(-((i - n / 2 + 0.5) ** 2) / 30);
        return (
          <div
            key={i}
            className={cn("flex-1 rounded-t-[3px]", i === price ? "bg-foreground" : i >= lo && i <= hi ? "bg-manager" : "bg-track")}
            style={{ height: `${Math.round(v * 100)}%` }}
          />
        );
      })}
    </div>
  );
}

function Step({ n, title, visual, children }: { n: number; title: string; visual: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-5">
      <div className="grid h-[190px] place-items-center overflow-hidden rounded-2xl border bg-card p-6 max-sm:h-auto max-sm:min-h-[190px] max-sm:p-5">{visual}</div>
      <div className="flex gap-3.5">
        <span className="pt-1 font-heading text-[15px] font-semibold text-highlight">0{n}</span>
        <div className="flex flex-col gap-1.5">
          <h3 className="text-[22px] font-semibold">{title}</h3>
          <p className="leading-relaxed text-muted-foreground">{children}</p>
        </div>
      </div>
    </div>
  );
}

function Guarantee({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex gap-4 border-t py-5">
      <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
        <CheckIcon className="size-3.5" />
      </span>
      <div className="flex flex-col gap-1">
        <h3 className="text-[19px] font-semibold">{title}</h3>
        <p className="leading-relaxed text-muted-foreground">{children}</p>
      </div>
    </div>
  );
}

function Side({ eyebrow, title, items, cta }: { eyebrow: string; title: string; items: string[]; cta: ReactNode }) {
  return (
    <div className="flex flex-col gap-5 rounded-3xl border bg-card p-6 sm:p-9">
      <Eyebrow>{eyebrow}</Eyebrow>
      <h3 className="text-[28px] leading-tight font-semibold sm:text-[32px]">{title}</h3>
      <ul className="flex flex-col gap-3 text-[16px] leading-normal">
        {items.map((it) => (
          <li key={it} className="flex gap-2.5">
            <span className="text-highlight" aria-hidden="true">
              ◆
            </span>
            {it}
          </li>
        ))}
      </ul>
      <div className="mt-auto pt-2">{cta}</div>
    </div>
  );
}

const QUESTIONS = [
  {
    q: "What happens if a manager withdraws below their floor?",
    a: "The hook closes the Syndicate in that same transaction. Everyone's share of the position is paid out to their claimable balance, and an auto-exit is recorded on the manager's public profile for good.",
  },
  {
    q: "Can the manager change my fee after I join?",
    a: "No. Your fee is locked when you join. Managers can change their public terms, but those only apply to people who join later.",
  },
  {
    q: "Can I leave any time?",
    a: "Yes, fully or partly, from your Portfolio. You get your share of the position as it is then, in both tokens, plus your fees.",
  },
  {
    q: "Where is my money held?",
    a: "In one Uniswap v4 position held by the Syndicate contracts, with the manager's money and every other follower's. The manager can rebalance it, but never withdraw your share.",
  },
  {
    q: "How is this different from a vault?",
    a: "A vault manager may have nothing in it. Here the manager's own capital sits in the same position, the floor is enforced on-chain, the record is written by the hook, and you can post your own terms as an order.",
  },
  {
    q: "Is it audited? Is it live?",
    a: "It's a testnet demo, live on Unichain Sepolia and Base Sepolia. It has 109 tests, including fuzz and invariant tests, but no audit yet, so don't use real funds.",
  },
] as const;

/** Questions people ask before they connect a wallet. */
function Faq() {
  return (
    <section className="grid gap-10 pt-28 sm:pt-32 lg:grid-cols-[400px_1fr] lg:gap-16">
      <Reveal>
        <SectionTitle eyebrow="Questions">Before you join.</SectionTitle>
        <p className="mt-4 text-[16.5px] leading-relaxed text-muted-foreground">
          The rest is in the{" "}
          <a href={`${REPO}#readme`} target="_blank" rel="noreferrer" className="text-foreground underline underline-offset-4 hover:text-highlight">
            README
          </a>
          , with every rule traced to the contract that enforces it.
        </p>
      </Reveal>
      <Reveal delay={0.1} className="flex flex-col">
        {QUESTIONS.map(({ q, a }) => (
          <details key={q} className="group border-b first:border-t">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-[17px] font-medium transition-colors hover:text-highlight [&::-webkit-details-marker]:hidden">
              {q}
              <PlusIcon className="size-5 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-45" aria-hidden="true" />
            </summary>
            <p className="max-w-[64ch] pb-6 leading-relaxed text-muted-foreground">{a}</p>
          </details>
        ))}
      </Reveal>
    </section>
  );
}

export function LandingView() {
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col px-4 sm:px-10">
      {/* Hero */}
      <section className="flex flex-col items-center gap-12 pt-14 pb-14 lg:flex-row lg:justify-between lg:gap-10 lg:pt-20">
        <Reveal className="flex max-w-[640px] flex-col gap-6">
          <span className="w-fit rounded-full border border-primary/45 bg-primary/12 px-3.5 py-1.5 text-[13.5px] text-highlight">
            A Uniswap v4 hook
          </span>
          <h1 className="text-[40px] leading-[1.02] font-semibold tracking-[-0.02em] sm:text-[66px]">
            Copy the best LPs.
            <br />
            <span className="text-highlight">Only if their money</span>
            <br />
            is in it too.
          </h1>
          <p className="max-w-[52ch] text-[17px] leading-relaxed text-muted-foreground sm:text-[19px]">
            Syndicate puts a manager&apos;s own capital and yours in the same Uniswap v4 position, and a hook makes sure they
            never hold less than the floor they promised. Same range, same risk, rules they can&apos;t break.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button size="lg" className="h-13 px-7 text-base" render={<Link href="/app" />}>
              Launch app
              <ArrowRightIcon data-icon="inline-end" />
            </Button>
            <Button size="lg" variant="outline" className="h-13 px-7 text-base" render={<a href="#how-it-works" />}>
              See how it works
            </Button>
          </div>
        </Reveal>
        <Reveal delay={0.15} className="w-full lg:w-[520px] lg:shrink-0">
          <HeroVisual />
        </Reveal>
      </section>

      <LiveStrip />

      {/* The problem */}
      <section className="flex flex-col gap-10 pt-28 sm:pt-32">
        <Reveal>
          <SectionTitle eyebrow="The problem">
            Managed liquidity pays people to take <span className="text-highlight">your</span> risk.
          </SectionTitle>
        </Reveal>
        <Reveal className="grid gap-5 md:grid-cols-3">
          <Problem title="No skin in the game">
            Vault managers earn on your money. Whether any of their own is in it, you rarely know, and nothing makes them keep it
            there.
          </Problem>
          <Problem title="They can leave first">
            When a range goes wrong, whoever exits first loses least. A manager in a different position from yours always has a
            reason to.
          </Problem>
          <Problem title="Track records are claims">
            Returns live on websites and screenshots, written by the person asking for your money.
          </Problem>
        </Reveal>
      </section>

      {/* How it works */}
      <section
        id="how-it-works"
        className="mt-28 flex scroll-mt-24 flex-col gap-11 rounded-[28px] border bg-card bg-[image:linear-gradient(180deg,rgb(202_64_127/0.12),transparent_60%)] p-5 sm:mt-32 sm:p-12"
      >
        <Reveal>
          <SectionTitle eyebrow="How it works">One position. Everyone in it together.</SectionTitle>
        </Reveal>
        <Reveal className="grid gap-8 max-sm:[&>*]:min-w-0 md:grid-cols-3 md:gap-6">
          <Step
            n={1}
            title="A manager opens a Syndicate"
            visual={
              <div className="flex items-center gap-6 max-sm:flex-wrap max-sm:justify-center max-sm:gap-4">
                <SkinRing managerPct={100} floorPct={30} size={120} thickness={14} />
                <dl className="flex flex-col gap-1 text-sm">
                  <dt className="text-muted-foreground">Own capital</dt>
                  <dd className="font-heading text-2xl font-semibold">$124,602</dd>
                  <dt className="text-muted-foreground">Floor</dt>
                  <dd className="font-heading text-2xl font-semibold">30%</dd>
                </dl>
              </div>
            }
          >
            With their own capital, a price range, and a floor: the smallest share of the position they&apos;ll ever hold.
          </Step>
          <Step
            n={2}
            title="Followers join, or post orders"
            visual={
              <div className="flex w-full flex-col gap-2.5 text-[15px]">
                <div className="flex items-center justify-between rounded-xl border px-4 py-2.5">
                  <span>Join on public terms</span>
                  <b className="text-highlight">15% fee</b>
                </div>
                <span className="text-center text-[13px] text-muted-foreground">or</span>
                <div className="flex items-center justify-between rounded-xl border border-follower/55 px-4 py-2.5">
                  <span>Post an order, name your terms</span>
                  <b className="text-highlight">12%</b>
                </div>
              </div>
            }
          >
            Join on the public terms, or post your own as an order and let a manager come to you. Your fee is locked when you join.
          </Step>
          <Step
            n={3}
            title="The hook keeps everyone honest"
            visual={
              <div className="flex w-full flex-col gap-2">
                <Bars lo={9} hi={18} price={14} />
                <div className="flex justify-between text-[12.5px] text-muted-foreground">
                  <span>One position</span>
                  <span>One range</span>
                  <span>Same risk</span>
                </div>
              </div>
            }
          >
            Same range, same rebalances, same price risk. A withdrawal below the floor closes the Syndicate and pays everyone out.
          </Step>
        </Reveal>
      </section>

      {/* The product, as it really looks */}
      <section className="flex flex-col gap-10 pt-28 sm:pt-32">
        <Reveal>
          <SectionTitle eyebrow="The app">Everything a follower needs, on one screen.</SectionTitle>
          <p className="mt-4 max-w-[60ch] text-[17px] leading-relaxed text-muted-foreground">
            Whose money is in it, the floor, the range and the manager&apos;s record, next to the way in. Managers get a desk to
            rebalance everyone, set terms and collect their fees.
          </p>
        </Reveal>
        <Reveal className="relative lg:pb-24">
          <BrowserFrame src="syndicate" url="syndicate/4" alt="A Syndicate's page: the skin ring, stats, the position's range and the Join panel" />
          <div className="absolute right-0 -bottom-2 hidden w-[46%] lg:block">
            <BrowserFrame src="desk" url="desk" alt="A manager's desk: stats, withdraw, rebalance and fees" small />
          </div>
        </Reveal>
      </section>

      {/* The floor */}
      <Reveal className="mt-28 sm:mt-32">
        <section className="flex flex-col items-center gap-10 rounded-[28px] border bg-card bg-[image:linear-gradient(180deg,rgb(202_64_127/0.12),transparent_60%)] p-6 sm:p-14 md:flex-row md:gap-14">
          <SkinRing managerPct={30} floorPct={30} size={280} thickness={11} label="30%" sublabel="at the floor" className="shrink-0" />
          <div className="flex max-w-[560px] flex-col gap-4">
            <Eyebrow>The floor</Eyebrow>
            <h2 className="text-[32px] leading-[1.08] font-semibold sm:text-[44px]">A promise written into the pool, not a pitch deck.</h2>
            <p className="text-[17px] leading-relaxed text-muted-foreground">
              Every Syndicate shows how much of the money is the manager&apos;s own. They can withdraw down to the floor and no
              further: one step past it and the hook closes the Syndicate, pays every follower out, and records an auto-exit on the
              manager&apos;s public profile. Forever.
            </p>
          </div>
        </section>
      </Reveal>

      {/* Two sides */}
      <section id="two-sides" className="flex scroll-mt-24 flex-col gap-10 pt-28 sm:pt-32">
        <Reveal>
          <SectionTitle eyebrow="A market, not a vault">Two sides, one deal.</SectionTitle>
        </Reveal>
        <Reveal className="grid gap-5 md:grid-cols-2">
          <Side
            eyebrow="For liquidity providers"
            title="Earn like a pro LP, without managing a range."
            items={[
              "Pick managers by skin, floor and an on-chain record",
              "Your fee is locked for as long as you stay",
              "Leave any time, fully or partly",
              "Or post an order with your own terms and wait for a manager",
            ]}
            cta={
              <Button render={<Link href="/app" />}>
                Browse Syndicates
                <ArrowRightIcon data-icon="inline-end" />
              </Button>
            }
          />
          <Side
            eyebrow="For managers"
            title="Get paid for your edge, with followers' capital."
            items={[
              "Earn a cut of your followers' fees",
              "Fill orders to start with capital already waiting",
              "Rebalance everyone in one transaction",
              "Build a track record nobody can fake",
            ]}
            cta={
              <Button variant="outline" render={<Link href="/desk/new" />}>
                Open a Syndicate
                <ArrowRightIcon data-icon="inline-end" />
              </Button>
            }
          />
        </Reveal>
      </section>

      {/* Why a hook */}
      <section
        id="why-a-hook"
        className="mt-28 grid scroll-mt-24 gap-10 rounded-[28px] border bg-card bg-[image:linear-gradient(180deg,rgb(202_64_127/0.12),transparent_60%)] p-5 sm:mt-32 sm:p-12 lg:grid-cols-[400px_1fr] lg:gap-16"
      >
        <Reveal className="flex flex-col gap-4">
          <Eyebrow>Why a hook</Eyebrow>
          <h2 className="text-[36px] leading-[1.08] font-semibold sm:text-[46px]">Rules the manager can&apos;t break.</h2>
          <p className="text-[16.5px] leading-relaxed text-muted-foreground">
            Every rule lives in the Uniswap v4 hook and runs on every action. No owner, no upgrade key, no off-chain promise: the
            deployer&apos;s only power was wiring the contracts together, once.
          </p>
          <div className="mt-3 flex gap-8">
            <div>
              <div className="font-heading text-[36px] font-semibold">80</div>
              <div className="text-[13.5px] text-muted-foreground">tests, incl. fuzz and invariants</div>
            </div>
            <div>
              <div className="font-heading text-[36px] font-semibold">0</div>
              <div className="text-[13.5px] text-muted-foreground">owner or upgrade keys</div>
            </div>
          </div>
        </Reveal>
        <Reveal delay={0.1}>
          <Guarantee title="The floor is checked on every withdrawal">
            Go below it and the Syndicate closes and pays everyone, in the same transaction.
          </Guarantee>
          <Guarantee title="Rebalances can't be sandwiched">
            Prices are checked against where the block began, the new range must include today&apos;s price, and there&apos;s a
            cooldown.
          </Guarantee>
          <Guarantee title="Your fee is locked when you join">Managers can change terms for new followers. Yours never moves.</Guarantee>
          <Guarantee title="The record is written by the hook">
            Results, fees and auto-exits are recorded as they happen, not reported by the manager.
          </Guarantee>
        </Reveal>
      </section>

      <Faq />

      {/* Closing call to action */}
      <Reveal className="mt-28 sm:mt-36">
        <section className="flex flex-col items-center gap-6 rounded-[28px] border bg-card bg-[image:linear-gradient(180deg,rgb(202_64_127/0.12),transparent_60%)] px-6 py-16 text-center sm:py-20">
          <Logo size={64} />
          <h2 className="max-w-[16ch] text-[36px] leading-[1.05] font-semibold tracking-[-0.01em] sm:text-[56px]">
            Follow a manager with more to lose than you.
          </h2>
          <p className="text-[17px] text-muted-foreground sm:text-[18px]">
            Live on Unichain Sepolia and Base Sepolia. Test tokens are one click away.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button size="lg" className="h-13 px-7 text-base" render={<Link href="/app" />}>
              Launch app
              <ArrowRightIcon data-icon="inline-end" />
            </Button>
            <Button size="lg" variant="outline" className="h-13 px-7 text-base" render={<a href={LITEPAPER_URL} target="_blank" rel="noreferrer" />}>
              Read the litepaper
            </Button>
          </div>
        </section>
      </Reveal>
    </main>
  );
}
