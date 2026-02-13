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

	// Create Safe transaction object from pending transaction data
	// Safe Transaction Service returns transactions in an array format
	const transactions = pendingTx.transactions ?? [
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
			safeTxGas: pendingTx.safeTxGas,
			baseGas: pendingTx.baseGas,
			gasPrice: pendingTx.gasPrice,
			gasToken: pendingTx.gasToken,
			refundReceiver: pendingTx.refundReceiver,
			nonce: pendingTx.nonce,
		},
	});

	// Get transaction hash and sign
	const txHash = await safeSdk.getTransactionHash(safeTransaction);
	const signature = await safeSdk.signHash(txHash);

	// Submit confirmation to Safe Transaction Service
	await safeService.confirmTransaction(safeTxHash, signature.data);
}
