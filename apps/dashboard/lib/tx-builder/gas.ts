import { estimateGas as thirdwebEstimateGas, prepareTransaction } from "thirdweb";
import type { Chain } from "thirdweb/chains";
import { encodeTransaction, prepareTransactionParams } from "./encoding";
import type { FunctionDefinition } from "./types";
import { getClient } from "../web3";
import type { HexAddress } from "@fragmented-art/contracts";

/**
 * Conservative gas estimates for each function (used as fallback)
 */
const CONSERVATIVE_GAS_ESTIMATES: Record<string, bigint> = {
	pause: 30000n,
	unpause: 30000n,
	setSaleEnabled: 45000n,
	setMaxPerWallet: 45000n,
	setPaymentToken: 50000n,
	setSaleQuantities: 50000n,
	setSalePrices: 50000n,
	setRefundParams: 45000n,
	setDueDate: 45000n,
	setAuctionProceeds: 45000n,
	setBaseContractURI: 60000n,
	setTokenURIs: 70000n,
	ownerMint: 120000n,
	purchaseForWeb2User: 180000n,
	refundForWeb2User: 95000n,
	payProceeds: 85000n,
	withdraw: 65000n,
	deposit: 60000n,
	setWalletLimitExcludedWallet: 50000n,
};

/**
 * Check if error is a contract revert (expected error)
 */
function isContractRevertError(errorMessage: string): boolean {
	return (
		errorMessage.includes("0x118cdaa7") || // Encoded error signature not found
		errorMessage.includes("revert") ||
		errorMessage.includes("execution reverted") ||
		errorMessage.includes("Ownable: caller is not the owner") ||
		errorMessage.includes("caller is not the owner") ||
		errorMessage.includes("AccessControl") ||
		errorMessage.includes("Unauthorized")
	);
}

/**
 * Estimate gas for a transaction
 * @param functionDef Function definition
 * @param paramValues Parameter values
 * @param account Account address (optional, for more accurate estimation)
 * @param chain Chain object
 * @param contractAddress Contract address (from SelectedContractContext)
 * @returns Gas estimate in wei, or null if estimation fails
 */
export async function estimateGasForTransaction(
	functionDef: FunctionDefinition,
	paramValues: Record<string, any>,
	account: `0x${string}` | undefined,
	chain: Chain | undefined,
	contractAddress: HexAddress | undefined
): Promise<bigint | null> {
	try {
		if (!chain) {
			// Return fallback estimate if chain not available
			return CONSERVATIVE_GAS_ESTIMATES[functionDef.name] || null;
		}

		const client = getClient();

		if (!contractAddress) {
			return CONSERVATIVE_GAS_ESTIMATES[functionDef.name] || null;
		}

		// Prepare transaction parameters
		const params = prepareTransactionParams(functionDef.name, paramValues);

		// Encode transaction data
		const data = encodeTransaction(functionDef.name, params);

		// Prepare transaction object
		const preparedTx = prepareTransaction({
			client,
			chain,
			to: contractAddress as `0x${string}`,
			data: data as `0x${string}`,
			value: 0n,
		});

		// Estimate gas
		// account can be undefined, but thirdwebEstimateGas requires Account type
		if (!account) {
			return CONSERVATIVE_GAS_ESTIMATES[functionDef.name] || null;
		}
		
		const gasEstimate = await thirdwebEstimateGas({
			transaction: preparedTx,
			account: account as any, // thirdweb Account type - account is already validated as non-undefined
		});

		return gasEstimate;
	} catch (error) {
		const errorMessage = error instanceof Error ? error.message : String(error);
		
		// Check if error is due to contract revert (e.g., not owner, invalid params)
		const isContractRevert = isContractRevertError(errorMessage);
		
		// For contract reverts, use conservative estimates
		// This is expected when user is not the owner or params are invalid
		if (isContractRevert) {
			const fallback = CONSERVATIVE_GAS_ESTIMATES[functionDef.name];
			if (fallback) {
				return fallback;
			}
		}
		
		// Log unexpected errors for debugging
		if (!isContractRevert) {
			console.warn("[gas] Gas estimation failed:", {
				functionName: functionDef.name,
				error: errorMessage,
			});
		}
		
		// Return fallback estimate if available, otherwise null
		return CONSERVATIVE_GAS_ESTIMATES[functionDef.name] || null;
	}
}
