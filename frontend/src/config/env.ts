/**
 * App settings from environment variables (see .env.example).
 *
 * Development (`pnpm dev`) offers the local Anvil chain alongside the testnets; a production build
 * (`pnpm build` / `pnpm start`) offers only Unichain Sepolia and Base Sepolia. Set
 * NEXT_PUBLIC_ENABLE_LOCAL_CHAIN to override either way.
 */
const isProductionBuild = process.env.NODE_ENV === "production";

export const env = {
  /** Offer the local Anvil chain (31337). */
  localChainEnabled: process.env.NEXT_PUBLIC_ENABLE_LOCAL_CHAIN
    ? process.env.NEXT_PUBLIC_ENABLE_LOCAL_CHAIN === "true"
    : !isProductionBuild,
  anvilRpcUrl: process.env.NEXT_PUBLIC_ANVIL_RPC_URL || "http://127.0.0.1:8545",
  /**
   * Optional RPC overrides for contract reads and transactions. With an indexer (below) the app no longer scans
   * event logs through these, so any RPC works. Without one, it scans in chunks (lib/logs.ts), which needs full
   * history: Unichain's public RPC and PublicNode for Base, the defaults, both have it.
   */
  unichainSepoliaRpcUrl: process.env.NEXT_PUBLIC_UNICHAIN_SEPOLIA_RPC_URL || "https://sepolia.unichain.org",
  baseSepoliaRpcUrl: process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL || "https://base-sepolia-rpc.publicnode.com",
  /**
   * The Syndicate indexer (indexer/, a Ponder app), e.g. http://localhost:42069 locally or its Railway URL.
   * Testnet event history (followers, activity, pools) comes from it. Empty scans the RPC instead.
   */
  indexerUrl: process.env.NEXT_PUBLIC_INDEXER_URL || undefined,
  /**
   * An indexer running in local mode against Anvil (indexer/: PONDER_RPC_URL_31337), e.g. http://localhost:42069.
   * Empty: on Anvil the app scans the RPC instead, which works without an indexer.
   */
  anvilIndexerUrl: process.env.NEXT_PUBLIC_ANVIL_INDEXER_URL || undefined,
  /** Optional: enables phone and QR-code wallets (free at cloud.reown.com). Extension wallets work without it. */
  walletConnectProjectId: process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID || "",
} as const;
