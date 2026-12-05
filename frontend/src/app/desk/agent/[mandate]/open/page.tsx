import type { Metadata } from "next";
import { Suspense } from "react";

import { MandateOpenView } from "@/components/agent/mandate-open-view";

export const metadata: Metadata = { title: "Open a Syndicate for your agent" };

export default function MandateOpenPage() {
  return (
    <Suspense>
      <MandateOpenView />
    </Suspense>
  );
}
