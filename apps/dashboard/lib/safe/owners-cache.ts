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

function metadataCacheKey(safeLower: string, chainId?: number): string {
	const chainPart = chainId !== undefined && chainId !== null ? String(chainId) : "env";
	return `${chainPart}:${safeLower}`;
}

/**
 * Safe TX Service üzerinden metadata çeker (owners + threshold).
 * Sonucu 60 saniye önbellekler; eşzamanlı istekler tek request'e sıkıştırılır.
 *
 * @param chainId — bağlı cüzdan zinciri; Safe TX Service path'i buna göre seçilir (sep/eth/…).
 */
export async function getSafeMetadata(
	safeAddress: string,
	chainId?: number
): Promise<SafeMetadata> {
	const safe = safeAddress.trim();
	if (!/^0x[0-9a-fA-F]{40}$/.test(safe)) {
		return { owners: null, threshold: DEFAULT_THRESHOLD };
	}
	const safeLower = safe.toLowerCase();
	const key = metadataCacheKey(safeLower, chainId);
	const now = Date.now();
	const cached = metadataCache.get(key);
	if (cached && now - cached.timestamp < CACHE_TTL_MS) {
		return cached.data;
	}

	const inflight = pendingRequests.get(key);
	if (inflight) return inflight;

	const request = (async (): Promise<SafeMetadata> => {
		try {
			const url = `${getTxServiceUrl(chainId)}/v1/safes/${encodeURIComponent(safe)}/`;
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
export async function getSafeOwners(
	safeAddress: string,
	chainId?: number
): Promise<string[] | null> {
	const meta = await getSafeMetadata(safeAddress, chainId);
	return meta.owners;
}

/**
 * Verilen adresin Safe owner'ı olup olmadığını kontrol eder.
 * Metadata çekilemezse (null owners) false döner.
 */
export async function isSafeOwner(
	address: string,
	safeAddress: string,
	chainId?: number
): Promise<boolean> {
	const owners = await getSafeOwners(safeAddress, chainId);
	if (!owners) return false;
	return owners.includes(address.toLowerCase());
}

/** Önbelleği temizler (test veya zorla yenileme için). */
export function invalidateSafeMetadataCache(safeAddress?: string, chainId?: number): void {
	if (safeAddress) {
		const lower = safeAddress.toLowerCase();
		if (chainId !== undefined) {
			metadataCache.delete(metadataCacheKey(lower, chainId));
		} else {
			for (const k of metadataCache.keys()) {
				if (k.endsWith(`:${lower}`)) metadataCache.delete(k);
			}
		}
	} else {
		metadataCache.clear();
	}
}
