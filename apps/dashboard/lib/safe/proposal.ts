/**
 * Safe Transaction Proposal
 *
 * Creates and proposes Safe multisig transactions to the Safe Transaction Service.
 */

import { encodeTransaction, prepareTransactionParams } from "../tx-builder/encoding";
import { getContractAddress } from "../web3";
import { getSafeAddress } from "./config";
import { getSafeSDK } from "./client";
import { getSafeService } from "./service";
import { getBrowserEthereumProvider } from "./browser-signer";
import type { OwnerFunction } from "../tx-builder/types";
import type { Wallet } from "thirdweb/wallets";

/**
 * Propose a Safe transaction
 *
 * 1. Creates Safe transaction with calldata
 * 2. Signs with current signer (proposer)
 * 3. Submits to Safe Transaction Service
 *
 * @param signerAddress - Address of the proposer (must be a Safe owner)
 * @param functionName - Owner function name
 * @param paramValues - Parameter values
 * @param wallet - Optional Thirdweb wallet instance. If provided, uses its provider and chain.
 * @param chainId - Optional chain ID. If provided, uses this instead of detecting from wallet.
 * @returns Safe transaction hash (safeTxHash)
 */
export async function proposeSafeTransaction(
	signerAddress: string,
	functionName: OwnerFunction,
	paramValues: Record<string, unknown>,
	wallet?: Wallet,
	chainId?: number
): Promise<string> {
	const contractAddress = getContractAddress();
	if (!contractAddress) {
		throw new Error("Contract address not configured");
	}

	const safeAddress = getSafeAddress();
	if (!safeAddress) {
		throw new Error("Safe address not configured. Set NEXT_PUBLIC_SAFE_ADDRESS");
	}

	const provider = getBrowserEthereumProvider(wallet);

	// Prepare and encode transaction
	const params = prepareTransactionParams(functionName, paramValues);
	const data = encodeTransaction(functionName, params);

	const safeSdk = await getSafeSDK(provider, signerAddress, chainId);
	const safeService = getSafeService();

	// Create Safe transaction
	const safeTransactionData = {
		to: contractAddress,
		value: "0",
		data,
		operation: 0, // OperationType.Call
	};

	const safeTransaction = await safeSdk.createTransaction({
		transactions: [safeTransactionData],
	});

	// Get transaction hash and sign
	const safeTxHash = await safeSdk.getTransactionHash(safeTransaction);
	const senderSignature = await safeSdk.signHash(safeTxHash);

	// Propose to Safe Transaction Service
	await safeService.proposeTransaction({
		safeAddress,
		safeTransactionData: safeTransaction.data,
		safeTxHash,
		senderAddress: signerAddress,
		senderSignature: senderSignature.data,
		origin: "ArtSenseV2 Admin Dashboard",
	});

	return safeTxHash;
}
