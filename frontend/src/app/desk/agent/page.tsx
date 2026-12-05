import type { Metadata } from "next";

import { AgentDeskView } from "@/components/agent/agent-desk-view";

export const metadata: Metadata = { title: "Your agents" };

export default function AgentDeskPage() {
  return <AgentDeskView />;
}
