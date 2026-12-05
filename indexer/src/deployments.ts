/**
 * The Syndicate deployments this indexer follows. Addresses and start blocks come from
 * contracts/broadcast/DeploySyndicate.s.sol/<chainId>/run-latest.json. Keep in sync with
 * frontend/src/config/deployments.ts.
 *
 * `agentFactory` and `agentStartBlock` come from contracts/broadcast/DeployAgents.s.sol/<chainId>/run-latest.json.
 * The zero address means the factory isn't deployed on that chain yet: nothing emits its events, so no mandates
 * are indexed there.
 */

export const DEPLOYMENTS = {
  unichainSepolia: {
    chainId: 1301,
    poolManager: "0x00B036B58a818B1BC34d502D3fE730Db729e62AC",
    hook: "0xbd1849333006a7c45315C181A8e0935fCA674f80",
    router: "0xc97FE5b087f87f861C1c4406BE3BDEdB3A253084",
    orderBook: "0x452A5709ed3dDDABfE0e0393f0ab5476e5f3105D",
    startBlock: 69243405,
    agentFactory: "0x1d530e0EF3c2847C03a4219cfa84307eC772F73B",
    agentStartBlock: 69644234,
  },
  baseSepolia: {
    chainId: 84532,
    poolManager: "0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408",
    hook: "0xFD2C0cD443A4B2cA2A2f9bB29f5f7939DD61Cf80",
    router: "0x69e3432F8B68D60126584DBf3a3B8e7b717cc32e",
    orderBook: "0xc7fa076d744D3C98B27c0Ca0998dD506Db0B3d61",
    startBlock: 65870639,
    agentFactory: "0xc7c44e3Fe8f739a70CccAF79F36b07522fc63CE6",
    agentStartBlock: 67874441,
  },
} as const;

/**
 * A fresh local Anvil, for local mode (PONDER_RPC_URL_31337, see ponder.config.ts). The scripts deploy to the same
 * addresses on every fresh Anvil (contracts/README.md, Scripts); DeployAgents uses CREATE2, so the agent factory's
 * address doesn't depend on which scripts ran before it. PONDER_ANVIL_AGENT_FACTORY overrides it if needed.
 */
export const ANVIL = {
  chainId: 31337,
  poolManager: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
  hook: "0x39Ee1EeaA3Bb4B25A4251929EACb2382298f4f80",
  router: "0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9",
  orderBook: "0x5FC8d32690cc91D4c39d9d3abcBD16989F875707",
  startBlock: 0,
  agentFactory: "0xB234c0583a71A59275b28DDd23B90375b4Ca3866",
  agentStartBlock: 0,
} as const;

/** The Syndicate hook on each chain, to keep only pools that use it. */
export const HOOK_BY_CHAIN: Record<number, string> = Object.fromEntries(
  [...Object.values(DEPLOYMENTS), ANVIL].map((d) => [d.chainId, d.hook.toLowerCase()]),
);
