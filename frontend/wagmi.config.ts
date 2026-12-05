import { defineConfig } from "@wagmi/cli";
import { foundry } from "@wagmi/cli/plugins";

/**
 * Typed contract ABIs generated from the Foundry build in ../contracts.
 * Addresses live in src/config/deployments.ts (per chain), not here.
 * Regenerate after changing the contracts: `forge build` in contracts/, then `pnpm generate`.
 */
export default defineConfig({
  out: "src/generated/contracts.ts",
  plugins: [
    foundry({
      project: "../contracts",
      forge: { build: false },
      include: [
        "SyndicateRouter.sol/**",
        "SyndicateOrderBook.sol/**",
        "SyndicateHook.sol/**",
        "PoolSwapTest.sol/**",
        "SyndicateAgentFactory.sol/**",
        "SyndicateAgentMandate.sol/**",
      ],
    }),
  ],
});
