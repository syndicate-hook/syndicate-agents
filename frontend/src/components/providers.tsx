"use client";

import { cssStringFromTheme, darkTheme, lightTheme, RainbowKitProvider } from "@rainbow-me/rainbowkit";
import "@rainbow-me/rainbowkit/styles.css";
import { unichainSepolia } from "wagmi/chains";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { ThemeProvider } from "next-themes";
import { useState, type ReactNode } from "react";
import { WagmiProvider } from "wagmi";

import { Toaster } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { wagmiConfig } from "@/lib/wagmi";

const rainbowTheme = {
  accentColor: "#CA407F",
  accentColorForeground: "#FFFFFF",
  borderRadius: "large" as const,
  fontStack: "system" as const,
};

/**
 * RainbowKit's colours as CSS, switched by the same `.dark` class as the rest of the site (RainbowKit's documented
 * approach for class-based themes). Picking a theme in JavaScript instead would render dark for the first instant
 * after a reload, before the saved theme is known, and could stay out of sync.
 */
const rainbowCss = `
:root { ${cssStringFromTheme(lightTheme(rainbowTheme))} }
.dark { ${cssStringFromTheme(darkTheme(rainbowTheme), { extends: lightTheme(rainbowTheme) })} }
`;

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} disableTransitionOnChange>
      <WagmiProvider config={wagmiConfig}>
        <QueryClientProvider client={queryClient}>
          {/* Connecting starts on Unichain Sepolia (the wallet is asked to switch to it); Base Sepolia is one click away
              in the network menu. Without this, the app follows whatever network the wallet happens to be on. */}
          <RainbowKitProvider theme={null} initialChain={unichainSepolia}>
            <style dangerouslySetInnerHTML={{ __html: rainbowCss }} />
            {/* Respect the system's "reduce motion" setting for every animation in the app. */}
            <MotionConfig reducedMotion="user">
              <TooltipProvider>
                <Toaster>{children}</Toaster>
              </TooltipProvider>
            </MotionConfig>
          </RainbowKitProvider>
        </QueryClientProvider>
      </WagmiProvider>
    </ThemeProvider>
  );
}
