/**
 * Safe Transaction Service – worker tarafı yardımcı modülü.
 *
 * On-chain execute txHash → safeTxHash çözümlemesi için kullanılır.
 * ArtSenseCreated webhook'u yalnızca on-chain tx hash'ini içerir;
 * DeployIntent ve AuditLog'u eşleştirmek için safeTxHash gerekir.
 *
 * Hata durumunda null döner – çağıran taraf graceful fallback uygular.
 */

import { getWorkerNetwork } from "./config.js";

function getSafeTxServiceBaseUrl(): string {
	const network = getWorkerNetwork();
	return network === "mainnet"
		? "https://safe-transaction-mainnet.safe.global/api"
		: "https://safe-transaction-sepolia.safe.global/api";
}

interface SafeMultisigTxResult {
	safeTxHash: string;
	transactionHash: string | null;
}

interface SafeMultisigTxResponse {
	count?: number;
	results?: SafeMultisigTxResult[];
}

/**
 * On-chain execute txHash'inden Safe proposal hash'ini alır.
 *
 * Safe Transaction Service API:
 *   GET /v1/multisig-transactions/?transaction_hash={onChainTxHash}
 *
 * Timeout: 5 saniye. Herhangi bir hata durumunda null döner.
 * Çağıran taraf null dönüşünü RPC fallback olarak ele almalıdır.
 */
export async function getSafeTxHashFromOnChainTx(
	onChainTxHash: string,
): Promise<string | null> {
	const baseUrl = getSafeTxServiceBaseUrl();
	const url = `${baseUrl}/v1/multisig-transactions/?transaction_hash=${onChainTxHash.toLowerCase()}`;

	try {
		const res = await fetch(url, {
			signal: AbortSignal.timeout(5_000),
			headers: { Accept: "application/json" },
		});

		if (!res.ok) {
			console.warn(`[safe-tx-service] GET returned ${res.status} for txHash: ${onChainTxHash}`);
			return null;
		}

		const json = (await res.json()) as SafeMultisigTxResponse;
		const safeTxHash = json.results?.[0]?.safeTxHash;

		if (!safeTxHash) {
			console.warn(`[safe-tx-service] No safeTxHash found for on-chain txHash: ${onChainTxHash}`);
			return null;
		}

		return safeTxHash.toLowerCase();
	} catch (err) {
		console.warn(
			"[safe-tx-service] getSafeTxHashFromOnChainTx failed:",
			err instanceof Error ? err.message : err,
		);
		return null;
	}
}
