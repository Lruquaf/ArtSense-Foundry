/**
 * Etherscan / Basescan API istemcisi — getLogs + proxy endpoint'leri.
 * backfill.ts, sync-known-contracts.ts ve verify-worker.ts tarafından kullanılır.
 *
 * Sorumluluklar:
 *   - getLogs: paginated log çekme (backfill + recovery)
 *   - eth_blockNumber proxy: mevcut blok numarası (backfill currentBlock)
 *   - eth_getTransactionByHash proxy: tx input decode (verify-worker)
 *   - eth_getCode proxy: deployed bytecode hash doğrulama (verify-worker)
 *
 * chainId → apiUrl + apiKeyEnvVar eşlemesi @fragmented-art/contracts EXPLORER_CONFIG'den alınır.
 * ETHERSCAN_SEPOLIA_API_KEY env değişkeni değişmez.
 */

import { getExplorerConfig } from "@fragmented-art/contracts";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Etherscan getLogs API yanıtındaki tek log kaydı */
export interface EtherscanLog {
	address: string;
	topics: string[];
	data: string;
	blockNumber: string;    // hex string
	timeStamp: string;      // hex string — UNIX saniye
	transactionHash: string;
	logIndex: string;       // hex string
	blockHash: string;
	gasPrice: string;
	gasUsed: string;
}

/** fetchLogsFromEtherscan seçenekleri */
export interface FetchLogsOptions {
	/** topic0 filtresi (event signature hash) — opsiyonel */
	topic0?: string;
	/** Sayfa başı kayıt sayısı (maks 1000) — varsayılan 1000 */
	pageSize?: number;
	/** Çağrılar arası bekleme ms — varsayılan 400 */
	delayMs?: number;
	/** Rate limit üzerinde retry sayısı — varsayılan 3 */
	retryCount?: number;
}

/** fetchTransactionFromEtherscan yanıtı */
export interface EtherscanTransaction {
	hash: string;
	input: string;       // calldata hex
	from: string;
	to: string | null;
	blockNumber: string; // hex string
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Etherscan API isteği gönderir.
 * HTTP 429 / 5xx ve JSON seviyeli rate limit yanıtlarında üstel geri çekimle retry yapar.
 */
async function fetchWithRetry(
	url: string,
	maxRetries: number,
	delayMs: number,
): Promise<{ status: string; message: string; result: unknown }> {
	for (let attempt = 0; attempt <= maxRetries; attempt++) {
		const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });

		// HTTP 429 veya 5xx → JSON body olmayabilir; doğrudan retry
		if (res.status === 429 || res.status >= 500) {
			if (attempt < maxRetries) {
				const backoff = delayMs * Math.pow(2, attempt + 1);
				console.warn(
					`[etherscan-logs] HTTP ${res.status}, retry in ${backoff}ms (attempt ${attempt + 1}/${maxRetries})`,
				);
				await delay(backoff);
				continue;
			}
			throw new Error(
				`[etherscan-logs] HTTP ${res.status} after ${maxRetries} retries`,
			);
		}

		const json = (await res.json()) as {
			status: string;
			message: string;
			result: unknown;
		};

		// JSON seviyeli rate limit (Etherscan bazen 200 + hata mesajı döner)
		if (
			typeof json.result === "string" &&
			(json.result.toLowerCase().includes("rate limit") ||
				json.result.toLowerCase().includes("max rate"))
		) {
			if (attempt < maxRetries) {
				const backoff = delayMs * Math.pow(2, attempt + 1);
				console.warn(
					`[etherscan-logs] Rate limit, retry in ${backoff}ms (attempt ${attempt + 1}/${maxRetries})`,
				);
				await delay(backoff);
				continue;
			}
			throw new Error(
				`[etherscan-logs] Rate limit exhausted after ${maxRetries} retries`,
			);
		}

		return json;
	}
	throw new Error("[etherscan-logs] fetchWithRetry: no attempts left");
}

// ---------------------------------------------------------------------------
// ArtSenseCreated topic0
// Hesaplama: getEventSelector("ArtSenseCreated(address,address,string,string)")
// Event signature değişmediği sürece bu sabit yeniden hesaplanmaz.
// ---------------------------------------------------------------------------

export const ARTSENSE_CREATED_TOPIC =
	"0xd2825d18cdaafef73c78f25f02f5d174626f6ccef36324465997c7fb253f4ea9" as const;

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Etherscan getLogs API ile belirtilen kontrat adresinin loglarını sayfalayarak çeker.
 * Her sayfada maksimum 1000 kayıt; son sayfaya kadar otomatik devam eder.
 * Yanıtta timeStamp mevcut — eth_getBlock çağrısına gerek yoktur.
 *
 * Pagination: `page` + `offset` ile sınırsız event sayısını destekler.
 * Rate limit: fetchWithRetry üstel geri çekimle yeniden dener; sayfalar arası delayMs beklenir.
 * Hata güvencesi: Etherscan beklenmedik yanıt döndürürse sessiz kırılma yerine exception fırlatır.
 */
export async function fetchLogsFromEtherscan(
	chainId: number,
	address: string,
	fromBlock: number,
	toBlock: number | "latest",
	options: FetchLogsOptions = {},
): Promise<EtherscanLog[]> {
	const cfg = getExplorerConfig(chainId);
	const apiKey = process.env[cfg.apiKeyEnvVar];
	if (!apiKey) {
		throw new Error(
			`[etherscan-logs] Missing API key env var: ${cfg.apiKeyEnvVar}`,
		);
	}

	const pageSize = options.pageSize ?? 1000;
	const delayMs = options.delayMs ?? 400;
	const maxRetries = options.retryCount ?? 3;

	const allLogs: EtherscanLog[] = [];
	let page = 1;

	while (true) {
		if (page > 1) {
			console.log(
				`[etherscan-logs] ${address.slice(0, 10)}… page ${page} (${allLogs.length} logs so far)`,
			);
		}

		const url = new URL(cfg.apiUrl);
		url.searchParams.set("chainid", String(chainId));
		url.searchParams.set("module", "logs");
		url.searchParams.set("action", "getLogs");
		url.searchParams.set("address", address);
		url.searchParams.set("fromBlock", String(fromBlock));
		url.searchParams.set("toBlock", String(toBlock));
		url.searchParams.set("page", String(page));
		url.searchParams.set("offset", String(pageSize));
		url.searchParams.set("apikey", apiKey);
		if (options.topic0) url.searchParams.set("topic0", options.topic0);

		const result = await fetchWithRetry(
			url.toString(),
			maxRetries,
			delayMs,
		);

		// Açık "kayıt yok" mesajı → pagination tamamlandı, hata değil
		if (result.message === "No records found") {
			break;
		}

		// Beklenmedik non-array yanıt → sessiz kırılma yerine exception
		// (ör. "Invalid API Key", sayfa bazlı API hatası, beklenmedik yanıt formatı)
		if (!Array.isArray(result.result)) {
			throw new Error(
				`[etherscan-logs] Unexpected response on page ${page} for ${address}: "${result.message ?? String(result.result)}"`,
			);
		}

		const logs = result.result as EtherscanLog[];
		allLogs.push(...logs);

		// Son sayfadayız: kayıt sayısı sayfa boyutunun altında
		if (logs.length < pageSize) break;

		page++;
		if (delayMs > 0) await delay(delayMs);
	}

	return allLogs;
}

/**
 * Etherscan proxy eth_blockNumber ile güncel blok numarasını döner.
 * runBackfill() başında currentBlock belirlemek için kullanılır.
 *
 * fetchWithRetry kullanır → HTTP 429 / 5xx ve JSON rate limit yanıtları retry edilir.
 * Hata yanıtında (status="0") veya NaN result'ta exception fırlatır.
 */
export async function fetchBlockNumberFromEtherscan(
	chainId: number,
): Promise<number> {
	const cfg = getExplorerConfig(chainId);
	const apiKey = process.env[cfg.apiKeyEnvVar];
	if (!apiKey) {
		throw new Error(
			`[etherscan-logs] Missing API key env var: ${cfg.apiKeyEnvVar}`,
		);
	}

	const url = new URL(cfg.apiUrl);
	url.searchParams.set("chainid", String(chainId));
	url.searchParams.set("module", "proxy");
	url.searchParams.set("action", "eth_blockNumber");
	url.searchParams.set("apikey", apiKey);

	// fetchWithRetry: HTTP 429/5xx + JSON rate limit otomatik retry
	const json = await fetchWithRetry(url.toString(), 3, 400);

	// Standart API hata formatı: {status:"0", message:"NOTOK", result:"hata metni"}
	// Proxy başarı formatı: {jsonrpc:"2.0", result:"0x..."} — status alanı yoktur (undefined)
	if (json.status === "0") {
		throw new Error(
			`[etherscan-logs] fetchBlockNumberFromEtherscan: ${json.message ?? String(json.result)}`,
		);
	}

	const resultStr = String(json.result ?? "");
	if (!resultStr) {
		throw new Error(
			"[etherscan-logs] fetchBlockNumberFromEtherscan: empty result",
		);
	}

	const blockNum = parseInt(resultStr, 16);
	if (Number.isNaN(blockNum)) {
		throw new Error(
			`[etherscan-logs] fetchBlockNumberFromEtherscan: non-numeric result "${resultStr}"`,
		);
	}
	return blockNum;
}

/**
 * Etherscan proxy eth_getTransactionByHash ile tx bilgisini döner.
 * verify-worker'da decodeConstructorArgsFromTx için kullanılır.
 * Tx bulunamazsa veya hata oluşursa null döner.
 */
export async function fetchTransactionFromEtherscan(
	chainId: number,
	txHash: string,
): Promise<EtherscanTransaction | null> {
	const cfg = getExplorerConfig(chainId);
	const apiKey = process.env[cfg.apiKeyEnvVar];
	if (!apiKey) {
		throw new Error(
			`[etherscan-logs] Missing API key env var: ${cfg.apiKeyEnvVar}`,
		);
	}

	const url = new URL(cfg.apiUrl);
	url.searchParams.set("chainid", String(chainId));
	url.searchParams.set("module", "proxy");
	url.searchParams.set("action", "eth_getTransactionByHash");
	url.searchParams.set("txhash", txHash);
	url.searchParams.set("apikey", apiKey);

	const json = await fetchWithRetry(url.toString(), 3, 400);

	// Hata yanıtı (status="0"): tx decode edilemez, null döner
	if (json.status === "0") return null;

	if (!json.result || typeof json.result !== "object") return null;
	return json.result as EtherscanTransaction;
}

/**
 * Etherscan proxy eth_getCode ile deployed bytecode döner.
 * verify-worker'da verifyBytecodeHash için kullanılır.
 * Kontrat deploy edilmemişse, bytecode boşsa veya hata oluşursa null döner.
 */
export async function fetchCodeFromEtherscan(
	chainId: number,
	address: string,
): Promise<string | null> {
	const cfg = getExplorerConfig(chainId);
	const apiKey = process.env[cfg.apiKeyEnvVar];
	if (!apiKey) {
		throw new Error(
			`[etherscan-logs] Missing API key env var: ${cfg.apiKeyEnvVar}`,
		);
	}

	const url = new URL(cfg.apiUrl);
	url.searchParams.set("chainid", String(chainId));
	url.searchParams.set("module", "proxy");
	url.searchParams.set("action", "eth_getCode");
	url.searchParams.set("address", address);
	url.searchParams.set("tag", "latest");
	url.searchParams.set("apikey", apiKey);

	const json = await fetchWithRetry(url.toString(), 3, 400);

	// Hata yanıtı (status="0"): bytecode alınamadı, null döner
	if (json.status === "0") return null;

	const code = String(json.result ?? "");
	if (!code || code === "0x") return null;
	return code;
}
