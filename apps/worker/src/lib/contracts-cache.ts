/**
 * Known Contracts TTL Cache – PERF-003 + PERF-005
 *
 * Problem:
 *  - PERF-003: Her webhook çağrısında `getKnownContracts()` DB'ye sorgu atar.
 *    Yoğun blockchain aktivitesinde dakikada onlarca webhook gelebilir → gereksiz DB yük.
 *  - PERF-005: `checkEventAlert` her event için `getKnownContract(address)` çağırır.
 *    Backfill sırasında yüzlerce event işlenirken bu N adet ayrı DB sorgusuna dönüşür.
 *
 * Çözüm:
 *  - 60 saniyelik TTL ile in-memory cache. Kontrat listesi bu kadar sık değişmez.
 *  - Yeni kontrat eklendiğinde (factory webhook) `invalidateContractsCache()` çağrılır
 *    → bir sonraki istekte taze veri DB'den çekilir.
 *
 * Thread-safety:
 *  Node.js tek iş parçacıklı olduğundan Map/obje operasyonları atomik.
 *  Eş zamanlı iki async miss → iki DB sorgusu → sonuncu cache'i günceller (idempotent, güvenli).
 *
 * Dev ve Prod:
 *  Aynı TTL (60s) — performans optimizasyonu, ortam bağımsız.
 */

import { getKnownContracts, getKnownContract } from "@fragmented-art/db";

/** `getKnownContract` dönüş tipi */
type KnownContractData = Awaited<ReturnType<typeof getKnownContract>>;

const CACHE_TTL_MS = 60 * 1000; // 60 saniye

// ─── Liste cache (PERF-003) ──────────────────────────────────────────────────
// webhook.ts → getKnownContracts(): string[]

let listCache: { addresses: string[]; cachedAt: number } | null = null;

/**
 * Bilinen tüm kontrat adreslerini döner — cache varsa DB'ye gitmez.
 * Webhook address filtering için kullanılır.
 */
export async function getCachedKnownContracts(): Promise<string[]> {
	const now = Date.now();
	if (listCache && now - listCache.cachedAt < CACHE_TTL_MS) {
		return listCache.addresses;
	}

	const addresses = await getKnownContracts();
	listCache = { addresses, cachedAt: now };
	return addresses;
}

// ─── Tekil kontrat cache (PERF-005) ─────────────────────────────────────────
// event-alerts.ts → getKnownContract(address): KnownContractData | null

const contractCache = new Map<string, { data: KnownContractData; cachedAt: number }>();

/**
 * Belirli bir kontratın DB kaydını döner — cache varsa DB'ye gitmez.
 * checkEventAlert içinde her event için çağrılır; backfill'de N×DB'yi önler.
 */
export async function getCachedKnownContract(address: string): Promise<KnownContractData> {
	const key = address.toLowerCase();
	const now = Date.now();

	const cached = contractCache.get(key);
	if (cached && now - cached.cachedAt < CACHE_TTL_MS) {
		return cached.data;
	}

	const data = await getKnownContract(address);
	contractCache.set(key, { data, cachedAt: now });
	return data;
}

// ─── Cache invalidasyonu ─────────────────────────────────────────────────────

/**
 * Tüm cache'i geçersiz kılar.
 * Factory webhook'ta `addKnownContract()` başarıyla tamamlandıktan sonra çağrılır.
 * Böylece yeni kontrat bir sonraki webhook/event-alert'te anında tanınır.
 */
export function invalidateContractsCache(): void {
	listCache = null;
	contractCache.clear();
	console.log("[contracts-cache] 🔄 Cache invalidated (new contract added)");
}

/** Cache durumunu logla (debug/monitoring için). */
export function getContractsCacheStats(): {
	listCacheAge: number | null;
	individualCacheSize: number;
} {
	return {
		listCacheAge: listCache ? Date.now() - listCache.cachedAt : null,
		individualCacheSize: contractCache.size,
	};
}
