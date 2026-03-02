/**
 * Safe Transaction Proposal
 *
 * Creates and proposes Safe multisig transactions to the Safe Transaction Service.
 */

import { getAddress, isAddress } from "viem";
import { encodeTransaction, prepareTransactionParams } from "../tx-builder/encoding";
import { getSafeAddress, SAFE_CONFIG } from "./config";
import { getSafeSDK } from "./client";
import { getBrowserEthereumProvider } from "./browser-signer";
import type { OwnerFunction } from "../tx-builder/types";
import type { Wallet } from "thirdweb/wallets";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

const ADDRESS_KEYS = ["to", "gasToken", "refundReceiver"] as const;

/**
 * Ensure address fields in Safe transaction data are EIP-55 checksummed.
 * Safe Transaction Service returns 422 if addresses are not checksummed.
 */
function checksumTransactionData(data: Record<string, string>): Record<string, string> {
	const out = { ...data };
	for (const key of ADDRESS_KEYS) {
		const val = out[key];
		if (typeof val === "string" && val && isAddress(val)) {
			out[key] = getAddress(val);
		}
	}
	return out;
}

/**
 * Normalize Safe transaction data for the Transaction Service API.
 * API expects string values for numeric fields (nonce, safeTxGas, baseGas, gasPrice, operation).
 * Protocol Kit may return numbers or bigints; we ensure JSON-safe strings.
 */
export function normalizeSafeTransactionDataForApi(data: Record<string, unknown>): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [key, value] of Object.entries(data)) {
		if (value === undefined || value === null) continue;
		if (typeof value === "bigint") {
			out[key] = value.toString();
		} else if (typeof value === "number") {
			out[key] = String(value);
		} else if (typeof value === "string") {
			out[key] = value;
		} else {
			out[key] = String(value);
		}
	}
	// Ensure required fields exist with defaults
	if (out.operation === undefined) out.operation = "0";
	if (out.baseGas === undefined) out.baseGas = "0";
	if (out.gasPrice === undefined) out.gasPrice = "0";
	if (out.gasToken === undefined) out.gasToken = ZERO_ADDRESS;
	if (out.refundReceiver === undefined) out.refundReceiver = ZERO_ADDRESS;
	return out;
}

/**
 * Propose transaction by calling Safe Transaction Service API directly.
 * This gives us access to the actual 422 response body for better error messages.
 */
export async function proposeTransactionDirect(
	safeAddress: string,
	safeTransactionData: Record<string, string>,
	safeTxHash: string,
	senderAddress: string,
	senderSignature: string,
	origin: string
): Promise<void> {
	const txServiceBaseUrl = SAFE_CONFIG.TX_SERVICE_URL;
	// API Kit uses path: /v2/safes/{address}/multisig-transactions/
	// address is EIP-3770 validated; for Sepolia custom URL we use plain address
	const safe = safeAddress.replace(/^[a-z]+:/i, ""); // strip chain prefix if present
	const url = `${txServiceBaseUrl.replace(/\/$/, "")}/v2/safes/${safe}/multisig-transactions/`;

	const normalizedData = checksumTransactionData(safeTransactionData);
	const senderChecksummed = isAddress(senderAddress) ? getAddress(senderAddress.replace(/^[a-z]+:/i, "")) : senderAddress.replace(/^[a-z]+:/i, "");

	const body = {
		...normalizedData,
		contractTransactionHash: safeTxHash,
		sender: senderChecksummed,
		signature: senderSignature,
		origin,
	};

	const headers: Record<string, string> = {
		Accept: "application/json",
		"Content-Type": "application/json",
	};
	if (SAFE_CONFIG.API_KEY) {
		headers["Authorization"] = `Bearer ${SAFE_CONFIG.API_KEY}`;
	}

	const response = await fetch(url, {
		method: "POST",
		headers,
		body: JSON.stringify(body),
	});

	let json: Record<string, unknown> | null = null;
	try {
		json = await response.json();
	} catch {
		// ignore
	}

	if (response.ok) {
		return;
	}

	// Build a clear error message from the API response
	const status = response.status;
	const detail = json?.detail;
	const data = json?.data;
	const message = json?.message;
	const nonFieldErrors = json?.nonFieldErrors;
	const signatureErrors = json?.signature;
	const parts: string[] = [];
	if (typeof detail === "string") parts.push(detail);
	else if (Array.isArray(detail)) parts.push(detail.join("; "));
	else if (typeof data === "string") parts.push(data);
	else if (typeof message === "string") parts.push(message);
	else if (Array.isArray(nonFieldErrors)) parts.push(nonFieldErrors.join("; "));
	else if (Array.isArray(signatureErrors) && signatureErrors.length > 0) parts.push(signatureErrors.join("; "));
	else if (typeof detail === "object" && detail !== null) parts.push(JSON.stringify(detail));
	// Fallback: collect field-level validation errors e.g. { to: ["Address ... is not checksumed"] }
	if (parts.length === 0 && json !== null) {
		const fieldErrors: string[] = [];
		for (const [field, val] of Object.entries(json)) {
			if (Array.isArray(val) && val.length > 0) {
				fieldErrors.push(`${field}: ${val.join(", ")}`);
			} else if (typeof val === "string") {
				fieldErrors.push(`${field}: ${val}`);
			}
		}
		if (fieldErrors.length > 0) parts.push(fieldErrors.join("; "));
	}

	if (parts.length === 0) parts.push(response.statusText || `HTTP ${status}`);

	const errorText = parts.join(" ");
	console.error("[proposeSafeTransaction] API error response:", { status, url, body: json, requestBody: body });
	throw new Error(`Safe API (${status}): ${errorText}`);
}

/**
 * Propose a Safe transaction
 *
 * 1. Creates Safe transaction with calldata
 * 2. Signs with current signer (proposer)
 * 3. Submits to Safe Transaction Service
 *
 * @param contractAddress - ArtSenseV3 contract address (from SelectedContractContext)
 * @param signerAddress - Address of the proposer (must be a Safe owner)
 * @param functionName - Owner function name
 * @param paramValues - Parameter values
 * @param wallet - Optional Thirdweb wallet instance. If provided, uses its provider and chain.
 * @param chainId - Optional chain ID. If provided, uses this instead of detecting from wallet.
 * @returns Safe transaction hash (safeTxHash)
 */
export async function proposeSafeTransaction(
	contractAddress: `0x${string}`,
	signerAddress: string,
	functionName: OwnerFunction,
	paramValues: Record<string, unknown>,
	wallet?: Wallet,
	chainId?: number
): Promise<string> {
	if (!contractAddress) {
		throw new Error("Lütfen navbar'dan kontrat seçin");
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

	// Create Safe transaction (use checksummed address; Safe API requires EIP-55)
	const toChecksummed = getAddress(contractAddress);
	const safeTransactionData = {
		to: toChecksummed,
		value: "0",
		data,
		operation: 0, // OperationType.Call
	};

	const safeTransaction = await safeSdk.createTransaction({
		transactions: [safeTransactionData],
	});

	// Get transaction hash
	const safeTxHash = await safeSdk.getTransactionHash(safeTransaction);
	
	// safeTransaction.data is a single object with to, value, data, operation, safeTxGas, baseGas, gasPrice, gasToken, refundReceiver, nonce
	// Normalize so all numeric fields are strings (API requirement) and we have a plain object for JSON
	const rawData = safeTransaction.data as unknown as Record<string, unknown>;
	const transactionDataForService = normalizeSafeTransactionDataForApi(rawData);
	
	// Sign transaction using EIP-712 typed data signature
	// This will show detailed transaction info in MetaMask (To, Value, Data, Operation, Nonce, etc.)
	// signTransaction returns the signed Safe transaction (not a signature object); we need the hex signature for the API
	let signedSafeTransaction;
	try {
		signedSafeTransaction = await safeSdk.signTransaction(safeTransaction);
	} catch (error: any) {
		// Check if user rejected the transaction in MetaMask
		// MetaMask errors can come in various formats
		const errorMessage = error?.message || error?.reason || String(error);
		const errorCode = error?.code || error?.error?.code;
		const errorData = error?.data || error?.error?.data;
		
		// Check for user rejection indicators
		const isUserRejection = 
			errorCode === 4001 ||
			errorCode === "4001" ||
			errorMessage?.toLowerCase().includes("user rejected") ||
			errorMessage?.toLowerCase().includes("user denied") ||
			errorMessage?.toLowerCase().includes("rejected") ||
			errorMessage?.toLowerCase().includes("denied") ||
			errorMessage?.toLowerCase().includes("user cancelled") ||
			errorMessage?.toLowerCase().includes("user canceled") ||
			errorData?.message?.toLowerCase().includes("rejected") ||
			errorData?.message?.toLowerCase().includes("denied");
		
		if (isUserRejection) {
			throw new Error("Transaction rejected by user in MetaMask");
		}
		
		// Log full error for debugging
		console.error("[proposeSafeTransaction] Signing error:", {
			error,
			message: errorMessage,
			code: errorCode,
			data: errorData,
		});
		
		// Re-throw other errors
		throw error;
	}

	// Get the signer's signature as hex string (API expects hex, not the transaction object)
	const signatureObj = signedSafeTransaction.getSignature(signerAddress);
	if (!signatureObj?.data || typeof signatureObj.data !== "string") {
		throw new Error("Could not get signature hex from signed transaction");
	}
	const signatureHex = signatureObj.data;

	// Propose to Safe Transaction Service via direct API call
	// so we get the actual 422 response body and can show a clear error message
	try {
		await proposeTransactionDirect(
			safeAddress,
			transactionDataForService,
			safeTxHash,
			signerAddress,
			signatureHex,
			"ArtSenseV3 Admin Dashboard"
		);
	} catch (error) {
		// proposeTransactionDirect throws with message like "Safe API (422): ..."
		throw error;
	}

	return safeTxHash;
}

/**
 * Propose a rejection (cancellation) transaction for a given nonce.
 *
 * Safe reject: creates a transaction that sends 0 value to the Safe itself with empty data,
 * using the same nonce as the proposal to cancel. When this rejection is signed by threshold
 * and executed, it consumes the nonce and invalidates the original pending proposal.
 * Any signer can propose a rejection (not only the original proposer).
 *
 * @param signerAddress - Address of the signer proposing the rejection
 * @param nonce - Nonce of the pending transaction to reject/cancel
 * @param wallet - Optional Thirdweb wallet
 * @param chainId - Optional chain ID
 * @returns Safe transaction hash of the rejection proposal
 */
export async function proposeRejectionTransaction(
	signerAddress: string,
	nonce: number,
	wallet?: Wallet,
	chainId?: number
): Promise<string> {
	const safeAddress = getSafeAddress();
	if (!safeAddress) {
		throw new Error("Safe address not configured. Set NEXT_PUBLIC_SAFE_ADDRESS");
	}

	const provider = getBrowserEthereumProvider(wallet);
	const safeSdk = await getSafeSDK(provider, signerAddress, chainId);

	const safeChecksummed = getAddress(safeAddress.replace(/^[a-z]+:/i, ""));
	// Rejection = empty tx (to Safe, value 0, data 0x) with the same nonce.
	// When this is signed by threshold and executed, it consumes the nonce and cancels the original proposal.
	const rejectionTransaction = await safeSdk.createTransaction({
		transactions: [
			{
				to: safeChecksummed,
				value: "0",
				data: "0x",
				operation: 0,
			},
		],
		options: { nonce },
	});
	const safeTxHash = await safeSdk.getTransactionHash(rejectionTransaction);

	const rawData = rejectionTransaction.data as unknown as Record<string, unknown>;
	const transactionDataForService = normalizeSafeTransactionDataForApi(rawData);

	let signedRejectionTx;
	try {
		signedRejectionTx = await safeSdk.signTransaction(rejectionTransaction);
	} catch (error: unknown) {
		const err = error as { message?: string; code?: number };
		const msg = err?.message ?? String(error);
		const code = err?.code;
		if (
			code === 4001 ||
			msg?.toLowerCase().includes("rejected") ||
			msg?.toLowerCase().includes("denied")
		) {
			throw new Error("Transaction rejected by user in MetaMask");
		}
		throw error;
	}

	const signatureObj = signedRejectionTx.getSignature(signerAddress);
	if (!signatureObj?.data || typeof signatureObj.data !== "string") {
		throw new Error("Could not get signature hex from signed rejection transaction");
	}

	await proposeTransactionDirect(
		safeAddress,
		transactionDataForService,
		safeTxHash,
		signerAddress,
		signatureObj.data,
		"ArtSenseV3 Admin Dashboard (Reject)"
	);

	return safeTxHash;
}
