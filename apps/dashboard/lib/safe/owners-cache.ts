/**
 * Safe Owners Cache
 *
 * Safe TX Service üzerinden Safe owner listesini çeker ve önbellekte tutar.
 * React bağımlılığı yoktur; hook'lardan ve async utility fonksiyonlarından kullanılabilir.
 *
 * URL pattern (browser-relative):
 *   /api/safe-tx-service/tx-service/{chainShortName}/api/v1/safes/{address}/
 */

import { getTxServiceUrl } from "./config";

const CACHE_TTL_MS = 60_000;

export interface SafeMetadata {
	owners: string[] | null;
	threshold: number;
}

const DEFAULT_THRESHOLD = 2;

const metadataCache = new Map<string, { data: SafeMetadata; timestamp: number }>();
const pendingRequests = new Map<string, Promise<SafeMetadata>>();

/**
 * Safe TX Service üzerinden metadata çeker (owners + threshold).
 * Sonucu 60 saniye önbellekler; eşzamanlı istekler tek request'e sıkıştırılır.
 */
export async function getSafeMetadata(safeAddress: string): Promise<SafeMetadata> {
	const safe = safeAddress.trim();
	if (!/^0x[0-9a-fA-F]{40}$/.test(safe)) {
		return { owners: null, threshold: DEFAULT_THRESHOLD };
	}
	const key = safe.toLowerCase();
	const now = Date.now();
	const cached = metadataCache.get(key);
	if (cached && now - cached.timestamp < CACHE_TTL_MS) {
		return cached.data;
	}

	const inflight = pendingRequests.get(key);
	if (inflight) return inflight;

	const request = (async (): Promise<SafeMetadata> => {
		try {
			const url = `${getTxServiceUrl()}/v1/safes/${encodeURIComponent(safe)}/`;
			const response = await fetch(url);
			if (!response.ok) {
				const data: SafeMetadata = {
					owners: response.status === 404 ? [] : null,
					threshold: DEFAULT_THRESHOLD,
				};
				metadataCache.set(key, { data, timestamp: Date.now() });
				return data;
			}
			const body: unknown = await response.json();
			const ownersRaw =
				typeof body === "object" && body !== null && "owners" in body
					? (body as { owners?: unknown }).owners
					: undefined;
			const owners = Array.isArray(ownersRaw)
				? ownersRaw
						.filter((o): o is string => typeof o === "string")
						.map((o) => o.toLowerCase())
				: [];
			const thresholdRaw =
				typeof body === "object" && body !== null && "threshold" in body
					? (body as { threshold?: unknown }).threshold
					: undefined;
			const threshold =
				typeof thresholdRaw === "number" &&
				Number.isInteger(thresholdRaw) &&
				thresholdRaw >= 1
					? thresholdRaw
					: DEFAULT_THRESHOLD;
			const data: SafeMetadata = { owners, threshold };
			metadataCache.set(key, { data, timestamp: Date.now() });
			return data;
		} catch {
			return { owners: null, threshold: DEFAULT_THRESHOLD };
		}
	})().finally(() => {
		pendingRequests.delete(key);
	});

	pendingRequests.set(key, request);
	return request;
}

/** Owner listesini döndürür. Hata veya bilinmeyende null. */
export async function getSafeOwners(safeAddress: string): Promise<string[] | null> {
	const meta = await getSafeMetadata(safeAddress);
	return meta.owners;
}

/**
 * Verilen adresin Safe owner'ı olup olmadığını kontrol eder.
 * Metadata çekilemezse (null owners) false döner.
 */
export async function isSafeOwner(
	address: string,
	safeAddress: string,
): Promise<boolean> {
	const owners = await getSafeOwners(safeAddress);
	if (!owners) return false;
	return owners.includes(address.toLowerCase());
}

/** Önbelleği temizler (test veya zorla yenileme için). */
export function invalidateSafeMetadataCache(safeAddress?: string): void {
	if (safeAddress) {
		metadataCache.delete(safeAddress.toLowerCase());
	} else {
		metadataCache.clear();
	}
}
