"use client";

import { BotIcon } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { useAgentMandates } from "@/hooks/use-agents";
import { shortAddress } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Marks a manager that is an agent's mandate (SyndicateAgentMandate) rather than a person. */
export function AgentBadge({ className }: { className?: string }) {
  return (
    <Badge variant="outline" className={className} title="Run by an AI agent within limits fixed on-chain">
      <BotIcon data-icon="inline-start" aria-hidden="true" />
      Agent
    </Badge>
  );
}

/** A manager's address linking to their page, with the Agent badge when the manager is a mandate. */
export function ManagerLink({ address, className }: { address: string; className?: string }) {
  const { isMandate } = useAgentMandates();
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <Link href={`/manager/${address}`} className={cn("hover:underline", className)}>
        {shortAddress(address)}
      </Link>
      {isMandate(address) && <AgentBadge />}
    </span>
  );
}
