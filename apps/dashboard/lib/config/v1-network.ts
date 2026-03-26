/**
 * V1 network helpers — resolve the V1 deployment network from SAFE_CONFIG.CHAIN_ID
 * so V1 address/ABI are always consistent with the rest of the app.
 */
import { SAFE_CONFIG } from "@/lib/safe/config";
import type { V1NetworkName } from "@fragmented-art/contracts";

/** Returns "mainnet" when SAFE_CONFIG.CHAIN_ID is 1, "sepolia" otherwise. */
export function getV1Network(): V1NetworkName {
	return SAFE_CONFIG.CHAIN_ID === 1 ? "mainnet" : "sepolia";
}
