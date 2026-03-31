/**
 * Safe Transaction Proposal
 *
 * Creates and proposes Safe multisig transactions to the Safe Transaction Service.
 */

import { getAddress, isAddress, encodeFunctionData, encodePacked } from "viem";
import { encodeTransaction, prepareTransactionParams } from "../tx-builder/encoding";
import { getSafeAddress, SAFE_CONFIG } from "./config";
import { getSafeSDK } from "./client";
import { getSafeService } from "./service";
import { getBrowserEthereumProvider, getChainIdFromWallet } from "./browser-signer";
import type { OwnerFunction } from "../tx-builder/types";
import type { Wallet } from "thirdweb/wallets";
import { assertSafeOwnerOrThrow } from "./owner-guard";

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
 * Propose transaction to Safe Transaction Service.
 * Uses SafeApiKit for correct API format; falls back to direct fetch for detailed error messages.
 */
export async function proposeTransactionDirect(
	safeAddress: string,
	safeTransactionData: Record<string, string>,
	safeTxHash: string,
	senderAddress: string,
	senderSignature: string,
	origin: string
): Promise<void> {
	const safe = safeAddress.replace(/^[a-z]+:/i, ""); // strip chain prefix
	const safeChecksummed = isAddress(safe) ? getAddress(safe) : safe;
	const senderNormalized = senderAddress.replace(/^[a-z]+:/i, "");
	const senderChecksummed = isAddress(senderNormalized) ? getAddress(senderNormalized) : senderNormalized;

	const normalizedData = checksumTransactionData(safeTransactionData);

	try {
		await getSafeService().proposeTransaction({
			safeAddress: safeChecksummed,
			// eslint-disable-next-line @typescript-eslint/no-explicit-any -- SafeApiKit expects SafeTransactionData; our normalized data matches API format
			safeTransactionData: normalizedData as any,
			safeTxHash,
			senderAddress: senderChecksummed,
			senderSignature,
			origin,
		});
		return;
	} catch (error) {
		const err = error as { response?: { status?: number }; message?: string };
		const status = err?.response?.status;
		const message = err?.message ?? String(error);
		console.error("[proposeTransactionDirect] Safe API error:", { status, message, error });
		throw new Error(`Safe API (${status ?? "error"}): ${message}`);
	}
}

/** Encode Safe MultiSend inner bytes: op(1) + to(20) + value(32) + dataLen(32) + data */
function encodeMultiSendInner(to: `0x${string}`, value: bigint, data: `0x${string}`): `0x${string}` {
	const op = 0; // Call
	const dataHex = data === "0x" ? "0x" : data;
	const dataLen = (dataHex.length - 2) / 2;
	return encodePacked(
		["uint8", "address", "uint256", "uint256", "bytes"],
		[op, to as `0x${string}`, value, BigInt(dataLen), dataHex as `0x${string}`]
	) as `0x${string}`;
}

/**
 * Build Safe transaction data for deposit: approve(contract, amount) + deposit(amount) via MultiSendCallOnly.
 * Safe executes this with operation = DELEGATECALL so that msg.sender = Safe in both inner calls:
 * 1) Token.approve(contract, amount) → allowance[Safe][contract] = amount
 * 2) Contract.deposit(amount) → transferFrom(Safe, contract, amount)
 * Exported for use in the propose modal to display batch details and decoded data.
 */
export function buildDepositBatchData(
	contractAddress: `0x${string}`,
	paymentTokenAddress: `0x${string}`,
	amount: bigint
): { to: string; data: string } {
	const approveData = encodeFunctionData({
		abi: [
			{
				type: "function",
				name: "approve",
				inputs: [
					{ name: "spender", type: "address" },
					{ name: "amount", type: "uint256" },
				],
				outputs: [{ type: "bool" }],
			},
		],
		functionName: "approve",
		args: [contractAddress, amount],
	});
	const depositData = encodeTransaction("deposit", [amount]);

	const inner1 = encodeMultiSendInner(paymentTokenAddress, 0n, approveData as `0x${string}`);
	const inner2 = encodeMultiSendInner(contractAddress, 0n, depositData as `0x${string}`);
	const innerBytes = (inner1 + inner2.slice(2)) as `0x${string}`;

	const multiSendCalldata = encodeFunctionData({
		abi: [{ type: "function", name: "multiSend", inputs: [{ name: "transactions", type: "bytes" }], outputs: [] }],
		functionName: "multiSend",
		args: [innerBytes],
	});

	const multiSendCallOnlyAddress = getAddress(SAFE_CONFIG.CONTRACT_ADDRESSES.multiSendCallOnlyAddress);
	return {
		to: multiSendCallOnlyAddress,
		data: multiSendCalldata,
	};
}

/**
 * Propose a Safe transaction
 *
 * 1. Creates Safe transaction with calldata
 * 2. Signs with current signer (proposer)
 * 3. Submits to Safe Transaction Service
 *
 * For deposit: pass paymentTokenForDeposit to propose approve+deposit as a single batch (MultiSend).
 *
 * @param contractAddress - ArtSenseV3 contract address (from SelectedContractContext)
 * @param signerAddress - Address of the proposer (must be a Safe owner)
 * @param functionName - Owner function name
 * @param paramValues - Parameter values
 * @param wallet - Optional Thirdweb wallet instance. If provided, uses its provider and chain.
 * @param chainId - Optional chain ID. If provided, uses this instead of detecting from wallet.
 * @param options - Optional. For deposit: { paymentTokenForDeposit } to propose approve+deposit batch.
 * @returns Safe transaction hash (safeTxHash)
 */
export async function proposeSafeTransaction(
	contractAddress: `0x${string}`,
	signerAddress: string,
	functionName: OwnerFunction,
	paramValues: Record<string, unknown>,
	wallet?: Wallet,
	chainId?: number,
	options?: { paymentTokenForDeposit?: `0x${string}` }
): Promise<string> {
	if (!contractAddress) {
		throw new Error("Please select a contract from the navbar");
	}

	const safeAddress = getSafeAddress();
	if (!safeAddress) {
		throw new Error("Safe address not configured. Set NEXT_PUBLIC_SAFE_ADDRESS");
	}

	const provider = getBrowserEthereumProvider(wallet);
	const actualChainId = await getChainIdFromWallet(wallet, chainId);
	await assertSafeOwnerOrThrow({
		signerAddress,
		safeAddress,
		chainId: actualChainId,
	});

	let safeTransactionData: { to: string; value: string; data: string; operation: number };

	if (functionName === "deposit") {
		if (!options?.paymentTokenForDeposit) {
			throw new Error("Contract payment token must be loaded first. Refresh the page and try again.");
		}
		const amount = BigInt((paramValues.amount as string) ?? "0");
		if (amount <= 0n) {
			throw new Error("Deposit amount must be greater than 0");
		}
		const batch = buildDepositBatchData(
			contractAddress,
			options.paymentTokenForDeposit,
			amount
		);
		safeTransactionData = {
			to: batch.to,
			value: "0",
			data: batch.data,
			operation: 1, // DELEGATECALL so inner calls see msg.sender = Safe (approve + deposit)
		};
	} else {
		const params = prepareTransactionParams(functionName, paramValues);
		const data = encodeTransaction(functionName, params);
		const toChecksummed = getAddress(contractAddress);
		safeTransactionData = {
			to: toChecksummed,
			value: "0",
			data,
			operation: 0,
		};
	}

	const safeSdk = await getSafeSDK(provider, signerAddress, actualChainId);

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
	// ethers/MetaMask hata nesneleri dinamik yapıya sahip — tipi belgeliyoruz
	type WalletError = {
		message?: string;
		reason?: string;
		code?: string | number;
		error?: { code?: string | number; data?: { message?: string } };
		data?: { message?: string };
	};

	let signedSafeTransaction;
	try {
		signedSafeTransaction = await safeSdk.signTransaction(safeTransaction);
	} catch (error: unknown) {
		const err = error as WalletError;
		const errorMessage = err?.message || err?.reason || String(error);
		const errorCode = err?.code || err?.error?.code;
		const errorData = err?.data || err?.error?.data;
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
		console.error("[proposeSafeTransaction] Signing error:", {
			error,
			message: errorMessage,
			code: errorCode,
			data: errorData,
		});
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
 * Propose a Safe batch transaction (multi-contract).
 * Same function call is sent to each contract address.
 * Uses Safe MultiSend for atomic execution.
 *
 * @param contractAddresses - ArtSenseV3 contract addresses (from known contracts list)
 * @param signerAddress - Address of the proposer (must be a Safe owner)
 * @param functionName - Owner function name (e.g. grantRole, revokeRole)
 * @param paramValues - Parameter values (same for all contracts)
 * @param wallet - Optional Thirdweb wallet instance
 * @param chainId - Optional chain ID
 * @returns Safe transaction hash (safeTxHash)
 */
export async function proposeSafeBatchTransaction(
	contractAddresses: readonly `0x${string}`[],
	signerAddress: string,
	functionName: OwnerFunction,
	paramValues: Record<string, unknown>,
	wallet?: Wallet,
	chainId?: number
): Promise<string> {
	if (!contractAddresses?.length) {
		throw new Error("At least one contract address is required");
	}

	const safeAddress = getSafeAddress();
	if (!safeAddress) {
		throw new Error("Safe address not configured. Set NEXT_PUBLIC_SAFE_ADDRESS");
	}

	const provider = getBrowserEthereumProvider(wallet);
	const actualChainId = await getChainIdFromWallet(wallet, chainId);
	await assertSafeOwnerOrThrow({
		signerAddress,
		safeAddress,
		chainId: actualChainId,
	});

	// Prepare and encode transaction (same data for all contracts)
	const params = prepareTransactionParams(functionName, paramValues);
	const data = encodeTransaction(functionName, params);

	const safeSdk = await getSafeSDK(provider, signerAddress, actualChainId);

	// Create batch transaction - one call per contract
	const transactions = contractAddresses.map((addr) => ({
		to: getAddress(addr),
		value: "0",
		data,
		operation: 0 as const,
	}));

	const safeTransaction = await safeSdk.createTransaction({
		transactions,
	});

	const safeTxHash = await safeSdk.getTransactionHash(safeTransaction);

	const rawData = safeTransaction.data as unknown as Record<string, unknown>;
	const transactionDataForService = normalizeSafeTransactionDataForApi(rawData);

	let signedSafeTransaction;
	try {
		signedSafeTransaction = await safeSdk.signTransaction(safeTransaction);
	} catch (error: unknown) {
		const err = error as { message?: string; code?: number };
		const errorMessage = err?.message ?? String(error);
		const errorCode = err?.code;
		const isUserRejection =
			errorCode === 4001 ||
			errorMessage?.toLowerCase().includes("user rejected") ||
			errorMessage?.toLowerCase().includes("user denied") ||
			errorMessage?.toLowerCase().includes("rejected") ||
			errorMessage?.toLowerCase().includes("denied");
		if (isUserRejection) {
			throw new Error("Transaction rejected by user in MetaMask");
		}
		console.error("[proposeSafeBatchTransaction] Signing error:", error);
		throw error;
	}

	const signatureObj = signedSafeTransaction.getSignature(signerAddress);
	if (!signatureObj?.data || typeof signatureObj.data !== "string") {
		throw new Error("Could not get signature hex from signed transaction");
	}

	await proposeTransactionDirect(
		safeAddress,
		transactionDataForService,
		safeTxHash,
		signerAddress,
		signatureObj.data,
		"ArtSenseV3 Admin Dashboard (Role Batch)"
	);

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
	const actualChainId = await getChainIdFromWallet(wallet, chainId);
	await assertSafeOwnerOrThrow({
		signerAddress,
		safeAddress,
		chainId: actualChainId,
	});
	const safeSdk = await getSafeSDK(provider, signerAddress, actualChainId);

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
