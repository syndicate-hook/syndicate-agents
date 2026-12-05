import {
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
  http,
  keccak256,
  webSocket,
  type Address,
  type Chain,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { anvil, baseSepolia, unichainSepolia } from "viem/chains";

import type { Config } from "./config.js";

const CHAINS: Chain[] = [anvil, unichainSepolia, baseSepolia];

/** A v4 PoolKey as the contracts return it. */
export type PoolKey = {
  currency0: Address;
  currency1: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
};

/** keccak256(abi.encode(PoolKey)), as v4's PoolIdLibrary computes it. */
export function poolIdOf(key: PoolKey): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
      [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks],
    ),
  );
}

export async function connect(config: Config) {
  const transport = config.rpcUrl.startsWith("ws") ? webSocket(config.rpcUrl) : http(config.rpcUrl);
  const probe = createPublicClient({ transport });
  const chainId = await probe.getChainId();
  const chain = CHAINS.find((c) => c.id === chainId);
  if (!chain) throw new Error(`Unsupported chain ${chainId}: use Anvil, Unichain Sepolia or Base Sepolia`);

  const account = privateKeyToAccount(config.agentKey);
  const publicClient = createPublicClient({ chain, transport });
  const walletClient = createWalletClient({ account, chain, transport });
  return { chain, account, publicClient, walletClient };
}

export type Clients = Awaited<ReturnType<typeof connect>>;
