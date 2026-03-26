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
 * 429 veya 5xx durumunda 2 kez retry (1s, 2s backoff).
 * Timeout: istek başına 5 saniye. Herhangi bir hata durumunda null döner.
 */
export async function getSafeTxHashFromOnChainTx(
	onChainTxHash: string,
): Promise<string | null> {
	const baseUrl = getSafeTxServiceBaseUrl();
	const url = `${baseUrl}/v1/multisig-transactions/?transaction_hash=${onChainTxHash.toLowerCase()}`;

	const MAX_ATTEMPTS = 3;

	for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
		try {
			const res = await fetch(url, {
				signal: AbortSignal.timeout(5_000),
				headers: { Accept: "application/json" },
			});

			if (res.status === 429 || res.status >= 500) {
				const waitMs = attempt * 1_000;
				console.warn(
					`[safe-tx-service] GET returned ${res.status} for txHash: ${onChainTxHash} — retrying in ${waitMs}ms (attempt ${attempt}/${MAX_ATTEMPTS})`,
				);
				if (attempt < MAX_ATTEMPTS) {
					await new Promise((r) => setTimeout(r, waitMs));
					continue;
				}
				return null;
			}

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
			if (attempt < MAX_ATTEMPTS) {
				await new Promise((r) => setTimeout(r, attempt * 1_000));
				continue;
			}
			console.warn(
				"[safe-tx-service] getSafeTxHashFromOnChainTx failed:",
				err instanceof Error ? err.message : err,
			);
			return null;
		}
	}

	return null;
}
