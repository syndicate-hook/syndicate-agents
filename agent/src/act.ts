import { BaseError, ContractFunctionRevertedError, decodeErrorResult, parseAbi, type Abi, type Address, type Hash, type Hex } from "viem";

import { hookAbi, mandateAbi, orderBookAbi, routerAbi } from "./abis.js";
import type { Clients } from "./chain.js";
import type { Candidate } from "./propose.js";

export type ActResult = { ok: true; hash?: Hash; block?: bigint } | { ok: false; error: string };

/**
 * Sends the chosen action through the mandate (A2): simulate first, so a transaction that would revert is never
 * sent, then write and wait for the receipt. With `dryRun`, stops after the simulation.
 */
export async function act(
  { publicClient, walletClient, account }: Clients,
  mandate: Address,
  candidate: Candidate,
  note: string,
  dryRun: boolean,
): Promise<ActResult> {
  const send = async (write: () => Promise<Hash>): Promise<ActResult> => {
    if (dryRun) return { ok: true };
    const hash = await write();
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") return { ok: false, error: `transaction ${hash} reverted` };
    return { ok: true, hash, block: receipt.blockNumber };
  };
  try {
    // Simulate as the next block: the hook compares every Syndicate action with the block-start price (P13), and a
    // simulation on "latest" runs inside the last mined block, whose snapshot may predate a big trade in it.
    const base = { address: mandate, abi: mandateAbi, account, blockTag: "pending" } as const;
    switch (candidate.kind) {
      case "rebalance": {
        const { request } = await publicClient.simulateContract({
          ...base,
          functionName: "rebalance",
          args: [candidate.syndicateId, candidate.lower, candidate.upper, candidate.minLiquidity, note],
        });
        return await send(() => walletClient.writeContract(request));
      }
      case "fill": {
        const { request } = await publicClient.simulateContract({
          ...base,
          functionName: "fillOrder",
          args: [
            candidate.orderId,
            candidate.version,
            candidate.amount0,
            candidate.amount1,
            candidate.lower,
            candidate.upper,
            candidate.minLiquidity,
            note,
          ],
        });
        return await send(() => walletClient.writeContract(request));
      }
      case "collect": {
        const { request } = await publicClient.simulateContract({
          ...base,
          functionName: "collectFees",
          args: [candidate.syndicateId, note],
        });
        return await send(() => walletClient.writeContract(request));
      }
      case "claim": {
        const { request } = await publicClient.simulateContract({
          ...base,
          functionName: "claim",
          args: [candidate.currencies, note],
        });
        return await send(() => walletClient.writeContract(request));
      }
    }
  } catch (error) {
    return { ok: false, error: explain(error) };
  }
}

/** Every custom error a mandate call can surface, plus Uniswap v4's wrapper for reverts inside a hook. */
const ERRORS: Abi = [
  ...mandateAbi,
  ...routerAbi,
  ...orderBookAbi,
  ...hookAbi,
  ...parseAbi(["error WrappedError(address target, bytes4 selector, bytes reason, bytes details)"]),
].filter((item) => item.type === "error");

/** Decodes revert data by name, unwrapping v4's WrappedError to the hook's own error. */
function decodeRevert(data: Hex): string {
  try {
    const { errorName, args } = decodeErrorResult({ abi: ERRORS, data });
    if (errorName === "WrappedError" && args) return decodeRevert(args[2] as Hex);
    return `${errorName}(${(args ?? []).map(String).join(", ")})`;
  } catch {
    return `unknown error ${data.slice(0, 10)}`;
  }
}

/** The revert's custom error name and arguments when there is one, otherwise viem's short message. */
function explain(error: unknown): string {
  if (error instanceof BaseError) {
    const revert = error.walk((e) => e instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      if (revert.raw) return decodeRevert(revert.raw);
      if (revert.data?.errorName) return `${revert.data.errorName}(${revert.data.args?.map(String).join(", ") ?? ""})`;
    }
    return error.shortMessage;
  }
  return error instanceof Error ? error.message : String(error);
}
