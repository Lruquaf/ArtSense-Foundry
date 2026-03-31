/**
 * Safe Transaction Service Wrapper
 *
 * Wrapper for Safe Transaction Service API interactions.
 * Safe API Kit v4 uses chainId + txServiceUrl (no EthersAdapter).
 *
 * Delete (off-chain): only the proposer can delete. Requires EIP-712 signature
 * of DeleteRequest(safeTxHash, totp) with domain "Safe Transaction Service" 1.0.
 */

import { ethers } from "ethers";
import SafeApiKit from "@safe-global/api-kit";
import { getSafeAddress, SAFE_CONFIG } from "./config";
import { getBrowserEthereumProvider } from "./browser-signer";
import type { Wallet } from "thirdweb/wallets";
import { assertSafeOwnerOrThrow } from "./owner-guard";

let _safeService: SafeApiKit | null = null;

function resolveTxServiceUrl(url: string): string {
	// SafeApiKit internally constructs URL objects and expects absolute URLs.
	if (/^https?:\/\//i.test(url)) {
		return url;
	}
	if (url.startsWith("/") && typeof window !== "undefined") {
		return `${window.location.origin}${url}`;
	}
	return url;
}

/**
 * Get Safe Transaction Service instance
 *
 * Safe API Kit v4 constructor: { chainId, txServiceUrl }
 */
export function getSafeService(): SafeApiKit {
	if (!_safeService) {
		const cfg = {
			chainId: BigInt(SAFE_CONFIG.CHAIN_ID),
			txServiceUrl: resolveTxServiceUrl(SAFE_CONFIG.TX_SERVICE_URL),
		};

		_safeService = new SafeApiKit(cfg);
	}
	return _safeService;
}

/**
 * Get Safe Transaction Service instance (read-only)
 *
 * Same as getSafeService - API Kit v4 does not require signer for reads.
 */
export function getSafeServiceReadOnly(): SafeApiKit {
	return getSafeService();
}

/**
 * TOTP for Safe Transaction Service delete (T0=0, Tx=3600).
 * totp = floor(unixtime_seconds / 3600).
 */
function getDeleteTotp(): number {
	return Math.floor(Date.now() / 1000 / 3600);
}

/**
 * Sign the EIP-712 DeleteRequest used by Safe Transaction Service to allow
 * the proposer to delete a queued transaction.
 *
 * Domain: name "Safe Transaction Service", version "1.0", chainId, verifyingContract = safe.
 * Message: safeTxHash (bytes32), totp (uint256).
 *
 * @returns Signature hex (0x-prefixed) for the DELETE request body.
 */
export async function signDeleteRequest(
	safeAddress: string,
	safeTxHash: string,
	chainId: number,
	signerAddress: string,
	wallet?: Wallet
): Promise<string> {
	const provider = getBrowserEthereumProvider(wallet);
	const ethersProvider = new ethers.BrowserProvider(provider);
	const signer = await ethersProvider.getSigner();

	const totp = getDeleteTotp();
	const safeTxHashBytes32 = safeTxHash.startsWith("0x") ? safeTxHash : `0x${safeTxHash}`;

	const domain = {
		name: "Safe Transaction Service",
		version: "1.0",
		chainId,
		verifyingContract: safeAddress as `0x${string}`,
	};
	const types = {
		DeleteRequest: [
			{ name: "safeTxHash", type: "bytes32" as const },
			{ name: "totp", type: "uint256" as const },
		],
	};
	const value = {
		safeTxHash: safeTxHashBytes32 as `0x${string}`,
		totp: BigInt(totp),
	};

	try {
		const signature = await signer.signTypedData(domain, types, value);
		return signature;
	} catch (error: unknown) {
		const err = error as { code?: number; message?: string };
		if (err?.code === 4001 || err?.message?.toLowerCase().includes("rejected") || err?.message?.toLowerCase().includes("denied")) {
			throw new Error("Transaction rejected by user in MetaMask");
		}
		throw error;
	}
}

/**
 * Delete a queued multisig transaction (off-chain).
 * Only the proposer of the transaction can delete it.
 * The API requires an EIP-712 signature of DeleteRequest(safeTxHash, totp).
 *
 * @param safeTxHash - Safe transaction hash of the proposal to delete
 * @param signerAddress - Proposer (EOA) address that will sign the delete request
 * @param wallet - Optional Thirdweb wallet (for signing)
 * @param chainId - Optional chain ID (defaults to SAFE_CONFIG.CHAIN_ID)
 * @throws Error if not the proposer or API error
 */
export async function deleteProposalTransaction(
	safeTxHash: string,
	signerAddress: string,
	wallet?: Wallet,
	chainId?: number
): Promise<void> {
	const safeAddress = getSafeAddress();
	if (!safeAddress) {
		throw new Error("Safe address not configured. Set NEXT_PUBLIC_SAFE_ADDRESS");
	}

	const actualChainId = chainId ?? SAFE_CONFIG.CHAIN_ID;
	await assertSafeOwnerOrThrow({
		signerAddress,
		safeAddress,
		chainId: actualChainId,
	});
	const signature = await signDeleteRequest(
		safeAddress,
		safeTxHash,
		actualChainId,
		signerAddress,
		wallet
	);

	const txServiceBaseUrl = SAFE_CONFIG.TX_SERVICE_URL.replace(/\/$/, "");
	const url = `${txServiceBaseUrl}/v2/multisig-transactions/${safeTxHash}/`;

	const headers: Record<string, string> = {
		Accept: "application/json",
		"Content-Type": "application/json",
	};

	const response = await fetch(url, {
		method: "DELETE",
		headers,
		body: JSON.stringify({ signature }),
	});

	if (response.ok) {
		return;
	}

	let json: Record<string, unknown> | null = null;
	try {
		json = await response.json();
	} catch {
		// ignore
	}

	const detail = json?.detail ?? json?.message ?? response.statusText;
	const message = typeof detail === "string" ? detail : JSON.stringify(detail);
	throw new Error(`Failed to delete proposal (${response.status}): ${message}`);
}
