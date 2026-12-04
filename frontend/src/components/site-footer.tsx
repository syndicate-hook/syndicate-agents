"use client";

import { ArrowUpRightIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { useChainId, useChains } from "wagmi";

import { Logo, NAV } from "@/components/site-header";
import { getDeployment } from "@/config/deployments";
import { shortAddress } from "@/lib/format";
import { explorerAddressUrl } from "@/lib/wagmi";
import { LITEPAPER_URL } from "@/config/links";

const REPO = "https://github.com/0xEunum/syndicate";

const PROJECT = [
  { href: LITEPAPER_URL, label: "Litepaper" },
  { href: `${REPO}#readme`, label: "How it works" },
  { href: `${REPO}/blob/main/docs/DESIGN_PROBLEMS.md`, label: "Design notes" },
  { href: REPO, label: "Source code" },
] as const;

function Column({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4">
      <h2 className="font-heading text-[15px] font-medium">{title}</h2>
      <ul className="flex flex-col gap-2.5 text-[15px] text-muted-foreground">{children}</ul>
    </div>
  );
}

function ExternalLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={`group inline-flex items-center gap-1 transition-colors hover:text-foreground ${className ?? ""}`}>
      {children}
      <ArrowUpRightIcon className="size-3.5 opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

/** The deployed contracts on the connected network, linked to its explorer. */
function Contracts() {
  const chainId = useChainId();
  const chain = useChains().find((c) => c.id === chainId);
  const deployment = getDeployment(chainId);
  const contracts = deployment
    ? [
        { label: "Hook", address: deployment.hook },
        { label: "Router", address: deployment.router },
        { label: "Order book", address: deployment.orderBook },
      ]
    : [];

  return (
    <Column title={chain ? `Contracts on ${chain.name}` : "Contracts"}>
      {contracts.length === 0 && <li>Not deployed on this network yet.</li>}
      {contracts.map(({ label, address }) => {
        const url = explorerAddressUrl(chainId, address);
        const body = (
          <>
            <span className="w-[5.5rem] shrink-0 text-muted-foreground/80">{label}</span>
            <span className="font-mono text-[13.5px] text-foreground/85">{shortAddress(address)}</span>
          </>
        );
        return (
          <li key={label}>
            {url ? <ExternalLink href={url}>{body}</ExternalLink> : <span className="inline-flex items-center">{body}</span>}
          </li>
        );
      })}
    </Column>
  );
}

export function SiteFooter() {
  return (
    <footer className="mt-20 border-t bg-card/40 bg-[image:linear-gradient(0deg,rgb(202_64_127/0.07),transparent_45%)]">
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-10">
        <div className="grid gap-12 py-14 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1.4fr]">
          <div className="flex flex-col gap-4">
            <Link href="/" className="flex w-fit items-center gap-2.5 font-heading text-[22px] font-semibold">
              <Logo size={32} />
              Syndicate
            </Link>
            <p className="max-w-[34ch] text-[15px] leading-relaxed text-muted-foreground">
              Copy-LP on Uniswap v4. Follow a manager whose own money is in the same position as yours, and never below
              the floor they promised.
            </p>
          </div>

          <Column title="App">
            {NAV.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className="transition-colors hover:text-foreground">
                  {item.label}
                </Link>
              </li>
            ))}
          </Column>

          <Column title="Project">
            {PROJECT.map((item) => (
              <li key={item.href}>
                <ExternalLink href={item.href}>{item.label}</ExternalLink>
              </li>
            ))}
          </Column>

          <Contracts />
        </div>

        {/* The wordmark, oversized and fading out: decoration only. */}
        <div aria-hidden="true" className="pointer-events-none text-[clamp(56px,calc((100vw-2rem)/4.4),270px)] select-none">
          {/* Whole letters that dissolve into the bottom bar, rather than a hard crop. */}
          <p className="text-center font-heading leading-[1.05] font-semibold tracking-[-0.03em] text-foreground/[0.13] [mask-image:linear-gradient(to_bottom,black_15%,transparent_92%)]">
            Syndicate
          </p>
        </div>
      </div>

      <div className="border-t">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-2 px-4 py-5 text-[13px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-10">
          <p>© 2026 Syndicate. A testnet demo: the contracts are not audited.</p>
          <p>Built on Uniswap v4 hooks</p>
        </div>
      </div>
    </footer>
  );
}
