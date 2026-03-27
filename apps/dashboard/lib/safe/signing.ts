/**
 * Safe Transaction Signing
 *
 * Signs Safe multisig transactions and submits confirmations to the Safe Transaction Service.
 */

import { ethers } from "ethers";
import { getSafeAddress } from "./config";
import { getSafeSDK } from "./client";
import { getSafeService } from "./service";
import { getBrowserEthereumProvider, getChainIdFromWallet } from "./browser-signer";
import { SAFE_CONFIG } from "./config";
import type { Wallet } from "thirdweb/wallets";

/**
 * Sign a Safe transaction
 *
 * 1. Fetches pending transaction from Safe Transaction Service
 * 2. Creates Safe transaction object
 * 3. Signs the transaction hash
 * 4. Submits confirmation to Safe Transaction Service
 *
 * @param signerAddress - Address of the signer (must be a Safe owner)
 * @param safeTxHash - Safe transaction hash to sign
 * @param wallet - Optional Thirdweb wallet instance. If provided, uses its provider and chain.
 * @param chainId - Optional chain ID. If provided, uses this instead of detecting from wallet.
 * @throws Error if transaction not found, signer is invalid, or signing fails
 */
export async function signSafeTransaction(
	signerAddress: string,
	safeTxHash: string,
	wallet?: Wallet,
	chainId?: number
): Promise<void> {
	const safeAddress = getSafeAddress();
	if (!safeAddress) {
		throw new Error("Safe address not configured. Set NEXT_PUBLIC_SAFE_ADDRESS");
	}

	// Validate signer
	const isValidSigner = SAFE_CONFIG.SIGNERS.some(
		(signer) => signer.toLowerCase() === signerAddress.toLowerCase()
	);
	if (!isValidSigner) {
		throw new Error(
			`Address ${signerAddress} is not a valid Safe signer. Must be one of: ${SAFE_CONFIG.SIGNERS.join(", ")}`
		);
	}

	// Get chain ID from wallet or use provided chainId
	const actualChainId = await getChainIdFromWallet(wallet, chainId);

	const provider = getBrowserEthereumProvider(wallet);
	const safeSdk = await getSafeSDK(provider, signerAddress, actualChainId);
	const safeService = getSafeService();

	// Fetch pending transaction from Safe Transaction Service
	const pendingTx = await safeService.getTransaction(safeTxHash);

	if (!pendingTx) {
		throw new Error(`Transaction not found: ${safeTxHash}`);
	}

	// Check if already signed by this signer
	const confirmations = pendingTx.confirmations ?? [];
	const hasSigned = confirmations.some(
		(c) => c.owner.toLowerCase() === signerAddress.toLowerCase()
	);
	if (hasSigned) {
		throw new Error("Transaction already signed by this signer");
	}

	// Create Safe transaction object from pending transaction data.
	//
	// The Safe Transaction Service returns a `transactions` array for MultiSend batch
	// transactions; the standard `SafeMultisigTransactionResponse` type does not include
	// this field. We extend the type explicitly instead of casting to `any`.
	type SafeTxWithBatch = typeof pendingTx & {
		transactions?: Array<{ to: string; value: string; data: string; operation: number }>;
	};
	const txData = pendingTx as SafeTxWithBatch;
	const transactions = txData.transactions ?? [
		{
			to: pendingTx.to ?? "",
			value: pendingTx.value ?? "0",
			data: pendingTx.data ?? "0x",
			operation: pendingTx.operation ?? 0,
		},
	];

	const safeTransaction = await safeSdk.createTransaction({
		transactions,
		options: {
			safeTxGas: typeof pendingTx.safeTxGas === "string" ? pendingTx.safeTxGas : String(pendingTx.safeTxGas ?? 0),
			baseGas: typeof pendingTx.baseGas === "string" ? pendingTx.baseGas : String(pendingTx.baseGas ?? 0),
			gasPrice: typeof pendingTx.gasPrice === "string" ? pendingTx.gasPrice : String(pendingTx.gasPrice ?? 0),
			gasToken: pendingTx.gasToken ?? "0x0000000000000000000000000000000000000000",
			refundReceiver: pendingTx.refundReceiver ?? "0x0000000000000000000000000000000000000000",
			nonce: typeof pendingTx.nonce === "string" ? parseInt(pendingTx.nonce, 10) : (pendingTx.nonce ?? 0),
		},
	});

	// Verify transaction hash matches
	const txHash = await safeSdk.getTransactionHash(safeTransaction);
	if (txHash !== safeTxHash) {
		throw new Error(
			`Transaction hash mismatch. Expected ${safeTxHash}, got ${txHash}. This usually means transaction parameters don't match.`
		);
	}

	// ethers/MetaMask error objects have a dynamic, non-standard shape — document the
	// expected structure explicitly so we can narrow safely without `error: any`.
	type WalletError = {
		message?: string;
		reason?: string;
		code?: string | number;
		error?: { code?: string | number; data?: { message?: string } };
		data?: { message?: string };
	};

	// Sign transaction using EIP-712 typed data signature
	// signTransaction returns the signed Safe transaction (with signatures attached), not a { data } object
	let signedSafeTransaction;
	try {
		signedSafeTransaction = await safeSdk.signTransaction(safeTransaction);
	} catch (error: unknown) {
		// Check if user rejected the transaction in MetaMask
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
		console.error("[signSafeTransaction] Signing error:", {
			error,
			message: errorMessage,
			code: errorCode,
			data: errorData,
		});
		throw error;
	}

	// Get this signer's signature as hex (API expects hex string, not the full signed tx)
	const signatureObj = signedSafeTransaction.getSignature(signerAddress);
	if (!signatureObj?.data || typeof signatureObj.data !== "string") {
		throw new Error("Could not get signature hex from signed transaction");
	}

	// Submit confirmation to Safe Transaction Service
	await safeService.confirmTransaction(safeTxHash, signatureObj.data);
}
