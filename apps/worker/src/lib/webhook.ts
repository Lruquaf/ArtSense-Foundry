// Alchemy webhook signature verification ve event parsing
import { createHash, createHmac, timingSafeEqual } from "crypto";
import { createPublicClient, http, decodeEventLog, type Abi } from "viem";
import { getTransaction } from "viem/actions";
import { ArtSenseV3ABI, getArtSenseFactoryABI } from "@fragmented-art/contracts";
import { addBatchEvents, type ParsedEvent, type EventType } from "@fragmented-art/db";
import { computeGroups } from "@fragmented-art/event-grouping";
import { emitNewEvents } from "./sse-emitter.js";
import { checkEventAlert } from "./event-alerts.js";
import { createAlert } from "./alert.js";
import { getFactoryAddress, getRpcUrl, getWorkerChain, getWorkerNetwork } from "./config.js";
// PERF-003: Her webhook çağrısındaki getKnownContracts() DB sorgusunu önbelleğe alır
import { getCachedKnownContracts } from "./contracts-cache.js";

/**
 * parseAlchemyWebhook için opsiyonel seçenekler.
 * Belirtilmezse varsayılan davranış korunur (getKnownContracts + factory, ArtSenseV3ABI).
 */
export interface ParseAlchemyWebhookOptions {
	/**
	 * Yalnızca bu adreslerden gelen logları işle (DB sorgusu yapılmaz).
	 * ArtSenseV1 gibi fixed-address standalone kontratlar için kullanılır.
	 */
	fixedAddresses?: string[];
	/**
	 * Decode için kullanılacak ABI. Belirtilmezse ArtSenseV3ABI kullanılır.
	 */
	abi?: Abi;
}

/** Factory webhook'tan parse edilen ArtSenseCreated sonucu (Adım 3.1) */
export interface FactoryWebhookResult {
	newContractAddress: string;
	blockNumber: number;
	transactionHash: string;
	logIndex: number;
	deployer?: string;
	name?: string;
	symbol?: string;
	/** Event'i emit eden kontrat adresi (Factory); DB'de contractAddress olarak kaydedilir */
	emittingContractAddress?: string;
}

/**
 * Alchemy webhook signature verification
 * Based on: https://www.alchemy.com/docs/reference/notify-api-quickstart
 * Body must be the raw request body string (same bytes Alchemy hashed).
 *
 * @param body - Raw request body string (must be raw string, not JSON transformed)
 * @param signature - x-alchemy-signature header value (hex)
 * @param signingKey - Alchemy webhook signing key from dashboard (AUTH TOKEN); trimmed, may be "whsec_xxx" or raw secret
 */
export function verifyAlchemySignature(
	body: string,
	signature: string,
	signingKey: string,
): boolean {
	const key = signingKey.trim();
	if (!key.length) return false;

	const candidates: string[] = [key];
	// Some setups use only the part after "whsec_" for HMAC; try both if key has prefix
	if (key.startsWith("whsec_")) {
		candidates.push(key.slice(6));
	}

	for (const secret of candidates) {
		try {
			const hmac = createHmac("sha256", secret);
			hmac.update(body, "utf8");
			const digest = hmac.digest("hex");

			// Timing-safe karşılaştırma: önce her iki değeri HMAC ile 32-byte sabit uzunluğa
			// normalleştir, sonra timingSafeEqual ile karşılaştır.
			// Bu yöntem hem karakter bazlı zamanlama saldırısını hem de uzunluk sızıntısını önler.
			const normalizeKey = "webhook-sig-compare";
			const sigNorm = createHmac("sha256", normalizeKey).update(signature).digest();
			const digNorm = createHmac("sha256", normalizeKey).update(digest).digest();
			if (timingSafeEqual(sigNorm, digNorm)) return true;
		} catch (e) {
			// continue to next candidate
		}
	}

	console.warn("[webhook] Signature mismatch - check signing key in Alchemy Dashboard (exact AUTH TOKEN for this webhook)");
	return false;
}

/**
 * Parse Alchemy Custom GraphQL webhook payload – multi-address (Adım 3.2, 3.3; Adım 5 akışında kullanılır).
 * Desteklenen formatlar: block.logs, event.data.block.logs, direct logs.
 * Allowed adresler: getKnownContracts() + Factory (Factory log’ları decode edilmez, factory route’da işlenir).
 */
export async function parseAlchemyWebhook(payload: unknown, options?: ParseAlchemyWebhookOptions): Promise<ParsedEvent[]> {
	const parsed: ParsedEvent[] = [];

	try {
		let allowedSet: Set<string>;
		let factoryAddressLower: string | null;

		if (options?.fixedAddresses?.length) {
			// Fixed-address mod (ör. ArtSenseV1): DB sorgusu yok, yalnızca belirtilen adresler
			allowedSet = new Set(options.fixedAddresses.map((a) => a.toLowerCase()));
			factoryAddressLower = null;
		} else {
		// PERF-003: getKnownContracts() yerine TTL cache — DB sorgusu azaltılır
		const [knownAddresses, factoryAddr] = await Promise.all([
			getCachedKnownContracts(),
			Promise.resolve(getFactoryAddress()),
		]);
			allowedSet = new Set(knownAddresses.map((a) => a.toLowerCase()));
			if (factoryAddr) allowedSet.add(factoryAddr.toLowerCase());
			factoryAddressLower = factoryAddr?.toLowerCase() ?? null;
		}

		console.log(
			`[webhook] ✅ Allowed addresses: ${allowedSet.size}. Factory in set: ${!!factoryAddressLower}`,
		);

		const data = payload as Record<string, unknown>;

		// Verbose payload debug — yalnızca geliştirme ortamında (GİZ-001 / PERF-002)
		if (process.env.NODE_ENV !== "production") {
			console.log("[webhook] 🔍 Analyzing payload structure...");
			console.log("[webhook] 📊 Payload structure analysis:");
			console.log("  - Top-level keys:", Object.keys(data).join(", "));
			console.log("  - Has 'block' key:", "block" in data);
			console.log("  - Has 'event' key:", "event" in data);
			console.log("  - Has 'logs' key:", "logs" in data);
			console.log("  - Has 'webhookId' key:", "webhookId" in data);
			console.log("  - Has 'id' key:", "id" in data);
			console.log("  - Has 'type' key:", "type" in data);

			if (data.type) {
				console.log(`[webhook] 📋 Webhook type: ${data.type}`);
			}
			if (data.webhookId) {
				console.log(`[webhook] 🆔 Webhook ID: ${data.webhookId}`);
			}

			if (data.block && typeof data.block === "object") {
				const block = data.block as Record<string, unknown>;
				console.log("  - Block keys:", Object.keys(block).join(", "));
				console.log("  - Block has 'logs':", "logs" in block);
				console.log("  - Block has 'transactions':", "transactions" in block);
				if (block.logs && Array.isArray(block.logs)) {
					console.log("  - Block.logs length:", block.logs.length);
				}
				if (block.transactions && Array.isArray(block.transactions)) {
					console.log("  - Block.transactions length:", block.transactions.length);
				}
			}

			// Tam payload — cüzdan adresleri ve işlem detayları içerebilir; asla production'da loglanmaz
			console.log("[webhook] Full payload structure:");
			console.log(JSON.stringify(payload, null, 2));
		}

		// Extract logs from different payload formats
		console.log("[webhook] 🔍 Starting log extraction...");
		const logs: Array<{
			address: string;
			topics: string[];
			data: string;
			logIndex: number;
			blockNumber: number;
			blockTimestamp?: number;
			transactionHash: string;
		}> = [];

		// Format 1: Custom GraphQL webhook - block.logs format (nested structure)
		if (data.block && typeof data.block === "object") {
			const block = data.block as {
				number?: number | string;
				timestamp?: number | string;
				logs?: Array<{
					address?: string; // GraphQL'de direkt address field'ı var
					account?: {
						address?: string;
					};
					topics?: string[];
					data?: string;
					index?: number | string;
					blockNumber?: number | string;
					transaction?: {
						hash?: string;
					};
				}>;
				transactions?: Array<{
					hash: string;
					logs?: Array<{
						address?: string;
						account?: {
							address?: string;
						};
						topics?: string[];
						data?: string;
						index?: number | string;
						blockNumber?: number | string;
					}>;
				}>;
			};

			// Direct logs from block.logs
			if (block.logs) {
				console.log(`[webhook] 📋 Format 1a: Found ${block.logs.length} logs in block.logs`);
				let matchingLogs = 0;
				for (const log of block.logs) {
					// GraphQL'de address direkt field olarak gelir, account.address değil
					const logAddress = (log.address || log.account?.address)?.toLowerCase();
					if (!logAddress) {
						console.warn(`[webhook] ⚠️  Log missing address field`);
						continue;
					}
					
					if (allowedSet.has(logAddress)) {
						matchingLogs++;
						const txHash = log.transaction?.hash || "";
						if (!txHash) {
							console.warn(`[webhook] ⚠️  Log missing transaction hash:`, {
								logIndex: log.index,
								address: logAddress,
							});
						}
						logs.push({
							address: log.address || log.account?.address || "",
							topics: log.topics || [],
							data: log.data || "0x",
							logIndex: typeof log.index === "string" ? parseInt(log.index, 10) : log.index || 0,
							blockNumber:
								typeof log.blockNumber === "string"
									? parseInt(log.blockNumber, 10)
									: log.blockNumber ||
									  (typeof block.number === "string" ? parseInt(block.number, 10) : block.number || 0),
							blockTimestamp: block.timestamp
								? typeof block.timestamp === "string"
									? parseInt(block.timestamp, 10)
									: block.timestamp
								: undefined,
							transactionHash: txHash,
						});
						console.log(`[webhook] ✅ Added matching log: ${txHash}-${log.index || 0} (address: ${logAddress})`);
					} else {
						console.log(`[webhook] ⏭️  Skipped log (address not in allowed set): ${logAddress}`);
					}
				}
				console.log(`[webhook] 📊 Format 1a summary: ${matchingLogs}/${block.logs.length} logs matched contract address`);
			}

			// Logs from block.transactions (fallback format)
			if (block.transactions) {
				console.log(`[webhook] Found ${block.transactions.length} transactions in block.transactions`);
				for (const tx of block.transactions) {
					if (tx.logs) {
						for (const log of tx.logs) {
							// GraphQL'de address direkt field olarak gelir
							const logAddress = (log.address || log.account?.address)?.toLowerCase();
							if (logAddress && allowedSet.has(logAddress)) {
								logs.push({
									address: log.address || log.account?.address || "",
									topics: log.topics || [],
									data: log.data || "0x",
									logIndex: typeof log.index === "string" ? parseInt(log.index, 10) : log.index || 0,
									blockNumber:
										typeof log.blockNumber === "string"
											? parseInt(log.blockNumber, 10)
											: log.blockNumber ||
											  (typeof block.number === "string" ? parseInt(block.number, 10) : block.number || 0),
									blockTimestamp: block.timestamp
										? typeof block.timestamp === "string"
											? parseInt(block.timestamp, 10)
											: block.timestamp
										: undefined,
									transactionHash: tx.hash,
								});
								console.log(`[webhook] Added log from transaction: ${tx.hash}-${log.index || 0}`);
							}
						}
					}
				}
			}
		}

		// Format 2: Alchemy Standard Webhook Format (with event key)
		// This format has: { webhookId, id, createdAt, type, event: { data: { block: { logs: [...] } } } }
		if (data.event && typeof data.event === "object") {
			console.log("[webhook] Event format detected, checking structure...");
			const event = data.event as Record<string, unknown>;
			console.log("  - Event keys:", Object.keys(event).join(", "));
			
			// Alchemy Custom GraphQL webhook format: event.data.block.logs
			if (event.data && typeof event.data === "object") {
				const eventData = event.data as Record<string, unknown>;
				if (eventData.block && typeof eventData.block === "object") {
					const block = eventData.block as {
						number?: number | string;
						timestamp?: number | string;
						logs?: Array<{
							address?: string; // Some formats have direct address
							account?: {
								address?: string;
							};
							topics?: string[];
							data?: string;
							index?: number | string;
							transaction?: {
								hash?: string;
							};
						}>;
					};
					
					console.log("  - Found event.data.block structure");
					if (block.logs && Array.isArray(block.logs)) {
						console.log(`  - Block.logs length: ${block.logs.length}`);
						for (const log of block.logs) {
							// Try both address formats: direct address or account.address
							const logAddress = (log.address || log.account?.address || "")?.toLowerCase();
							if (!logAddress) {
								console.warn(`[webhook] Log missing address field:`, log);
								continue;
							}
							
							if (logAddress && allowedSet.has(logAddress)) {
								const txHash = log.transaction?.hash || "";
								if (!txHash) {
									console.warn(`[webhook] Log missing transaction hash:`, log);
									continue;
								}
								
								const blockNum = typeof block.number === "string" 
									? parseInt(block.number, 10) 
									: block.number || 0;
								const blockTs = block.timestamp
									? typeof block.timestamp === "string"
										? parseInt(block.timestamp, 10)
										: block.timestamp
									: undefined;
								
								logs.push({
									address: log.address || log.account?.address || "",
									topics: log.topics || [],
									data: log.data || "0x",
									logIndex: typeof log.index === "string" ? parseInt(log.index, 10) : log.index || 0,
									blockNumber: blockNum,
									blockTimestamp: blockTs,
									transactionHash: txHash,
								});
								console.log(`[webhook] ✅ Added log from event.data.block.logs: ${txHash}-${log.index || 0} (block ${blockNum})`);
							} else {
								console.debug(`[webhook] Log address not in allowed set: ${logAddress} (skipping)`);
							}
						}
					} else {
						console.log("  - Block.logs is not an array or missing");
					}
				} else {
					console.log("  - event.data.block not found");
				}
			} else {
				console.log("  - event.data not found");
			}
			
			// Check if event has activity array (Address Activity webhook - fallback)
			if (event.activity && Array.isArray(event.activity)) {
				console.log("  - Activity array length:", event.activity.length);
				console.log(
					"[webhook] Address Activity format detected - may need additional RPC calls to fetch logs",
				);
			}
		}

		// Format 3: Direct logs array (if Alchemy sends logs directly)
		if (Array.isArray(data.logs)) {
			for (const log of data.logs) {
				const addr = log.address?.toLowerCase();
				if (addr && allowedSet.has(addr)) {
					logs.push({
						address: log.address,
						topics: log.topics || [],
						data: log.data || "0x",
						logIndex: typeof log.logIndex === "string" ? parseInt(log.logIndex, 10) : log.logIndex || 0,
						blockNumber: typeof log.blockNumber === "string" ? parseInt(log.blockNumber, 10) : log.blockNumber || 0,
						blockTimestamp: log.blockTimestamp
							? typeof log.blockTimestamp === "string"
								? parseInt(log.blockTimestamp, 10)
								: log.blockTimestamp
							: undefined,
						transactionHash: log.transactionHash || log.hash || "",
					});
				}
			}
		}

		// Decode each log using ABI
		console.log(`[webhook] 🔓 Step 3.1: Attempting to decode ${logs.length} logs using ArtSenseV3 ABI`);
		let decodedCount = 0;
		let failedCount = 0;
		
		for (const log of logs) {
			try {
				// Factory eventleri ayrı handler'da işlenir (parseFactoryWebhook); burada atla (Adım 3.3)
				if (factoryAddressLower && log.address.toLowerCase() === factoryAddressLower) {
					console.log(`[webhook] ⏭️  Skipping Factory log (handled by factory webhook): ${log.transactionHash}-${log.logIndex}`);
					continue;
				}

				// Ensure topics array has at least event signature (first topic)
				if (!log.topics || log.topics.length === 0) {
					console.warn(`[webhook] ⚠️  Log missing topics: ${log.transactionHash}-${log.logIndex}`);
					failedCount++;
					continue;
				}

				if (!log.transactionHash) {
					console.warn(`[webhook] ⚠️  Log missing transaction hash: ${log.logIndex}`);
					failedCount++;
					continue;
				}

				console.log(`[webhook] 🔍 Decoding log ${log.transactionHash}-${log.logIndex}:`);
				console.log(`[webhook]   - Topics count: ${log.topics.length}`);
				console.log(`[webhook]   - First topic (event signature): ${log.topics[0]?.substring(0, 20)}...`);
				console.log(`[webhook]   - Data length: ${log.data.length} chars`);

				// viem expects a tuple type: [signature, ...args]
				const topicsTuple = log.topics as [`0x${string}`, ...`0x${string}`[]];

				const decoded = decodeEventLog({
					abi: (options?.abi ?? ArtSenseV3ABI) as Abi,
					data: log.data as `0x${string}`,
					topics: topicsTuple,
				});

				if (decoded.eventName) {
					const txHash = String(log.transactionHash).toLowerCase();
					const eventId = `${txHash}-${log.logIndex}`;
					decodedCount++;
					console.log(`[webhook] ✅ Successfully decoded event: ${decoded.eventName} (${eventId})`);

					// Convert args to Record<string, unknown>
					// decoded.args can be readonly unknown[] or Record<string, unknown>
					let args: Record<string, unknown> = {};
					if (decoded.args) {
						if (Array.isArray(decoded.args)) {
							// If it's an array, convert to object with indexed keys
							args = decoded.args.reduce((acc, val, idx) => {
								// Convert BigInt to string for serialization
								acc[`arg${idx}`] = typeof val === "bigint" ? val.toString() : val;
								return acc;
							}, {} as Record<string, unknown>);
						} else if (typeof decoded.args === "object" && decoded.args !== null) {
							// Type assertion through unknown first to avoid type errors
							const rawArgs = decoded.args as unknown as Record<string, unknown>;
							// Convert BigInt values to strings
							args = Object.fromEntries(
								Object.entries(rawArgs).map(([key, val]) => [
									key,
									typeof val === "bigint" ? val.toString() : val,
								]),
							);
						}
					}

					// Approval eventlerini filtrele (göstermiyoruz)
					if (decoded.eventName === "Approval") {
						console.log(`[webhook] ⏭️  Skipping Approval event: ${eventId}`);
						continue;
					}

					const event: ParsedEvent = {
						id: eventId,
						type: decoded.eventName as EventType,
						contractAddress: log.address,
						transactionHash: txHash as `0x${string}`,
						blockNumber: log.blockNumber,
						blockTimestamp: log.blockTimestamp ?? Math.floor(Date.now() / 1000),
						logIndex: log.logIndex,
						args,
					};

					parsed.push(event);
				}
			} catch (error) {
				// Log decode hatası (bu contract'a ait olmayan event olabilir)
				failedCount++;
				console.warn(
					`[webhook] ❌ Failed to decode log ${log.transactionHash || "unknown"}-${log.logIndex}:`,
					error instanceof Error ? error.message : String(error),
				);
				console.log(`[webhook] Log details:`, {
					topics: log.topics?.map(t => t.substring(0, 20) + "..."),
					dataLength: log.data?.length,
					address: log.address,
					blockNumber: log.blockNumber,
				});
			}
		}

		console.log(`[webhook] 📊 Decoding summary: ${decodedCount} decoded, ${failedCount} failed, ${logs.length} total logs`);

		if (parsed.length > 0) {
			console.log(`[webhook] ✅ Successfully parsed ${parsed.length} events from ${logs.length} logs`);
			console.log(`[webhook] Event types:`, parsed.map(e => e.type).join(", "));
		} else if (logs.length > 0) {
			console.warn(`[webhook] ⚠️  Found ${logs.length} logs but parsed 0 events`);
			console.warn(`[webhook] Possible reasons:`);
			console.warn(`  - Logs don't match ArtSenseV3 ABI`);
			console.warn(`  - ABI is missing or incorrect`);
			console.warn(`  - Event signatures don't match`);
		} else {
			console.log(`[webhook] ℹ️  No logs found in payload for allowed addresses (${allowedSet.size} total)`);
			console.log(`[webhook] This could mean:`);
			console.log(`  - No events were emitted in this block`);
			console.log(`  - Webhook is not configured correctly`);
			console.log(`  - No log address matched known contracts or factory`);
		}
	} catch (error) {
		console.error("[webhook] ❌ Parse error:", error);
		if (error instanceof Error) {
			console.error("[webhook] Error stack:", error.stack);
		}
	}

	return parsed;
}

/**
 * Factory webhook payload'ından ArtSenseCreated event'ini parse eder (Adım 3.1).
 * Sadece Factory adresinden gelen log'ları alır, Factory ABI ile decode eder.
 * Alchemy Custom Webhook formatını destekler: event.data.block.logs (bazen her öğe transaction, içinde logs[]).
 *
 * @returns İlk ArtSenseCreated için { newContractAddress, blockNumber, emittingContractAddress, ... } veya null
 */
export function parseFactoryWebhook(payload: unknown): FactoryWebhookResult | null {
	const factoryAddress = getFactoryAddress()?.toLowerCase();
	const factoryABI = getArtSenseFactoryABI(getWorkerNetwork());
	if (!factoryAddress || !factoryABI) {
		console.warn("[webhook] Factory address or ABI not configured; parseFactoryWebhook returns null");
		return null;
	}

	const logs: Array<{
		address: string;
		topics: string[];
		data: string;
		logIndex: number;
		blockNumber: number;
		transactionHash: string;
	}> = [];

	const data = payload as Record<string, unknown>;

	function pushLog(
		log: {
			address?: string;
			account?: { address?: string };
			topics?: string[];
			data?: string;
			index?: number | string;
			blockNumber?: number | string;
			transaction?: { hash?: string };
		},
		block: { number?: number | string },
		txHash: string,
	) {
		const logAddress = (log.address || log.account?.address)?.toLowerCase();
		if (logAddress !== factoryAddress) return;
		if (!txHash) return;
		logs.push({
			address: log.address || log.account?.address || "",
			topics: log.topics || [],
			data: log.data || "0x",
			logIndex: typeof log.index === "string" ? parseInt(log.index, 10) : log.index || 0,
			blockNumber:
				typeof log.blockNumber === "string"
					? parseInt(log.blockNumber, 10)
					: (log.blockNumber as number) ||
					  (typeof block.number === "string" ? parseInt(block.number, 10) : (block.number as number) || 0),
			transactionHash: txHash,
		});
	}

	function collectFromBlock(block: Record<string, unknown>, blockNumberFallback: number) {
		const rawLogs = block.logs as Array<Record<string, unknown>> | undefined;
		if (!rawLogs?.length) return;
		const blockNum =
			typeof block.number === "string"
				? parseInt(block.number as string, 10)
				: typeof block.number === "number" && Number.isFinite(block.number)
					? block.number
					: blockNumberFallback;
		const blockRef: { number: number } = { number: blockNum };

		for (const item of rawLogs) {
			// Alchemy Custom Webhook: block.logs[i] = { transaction: { hash }, logs: [ { account, topics, index }, ... ] }
			const nestedLogs = item.logs as Array<Record<string, unknown>> | undefined;
			const txHash = (item.transaction as { hash?: string } | undefined)?.hash ?? "";
			if (Array.isArray(nestedLogs) && nestedLogs.length > 0) {
				for (const log of nestedLogs) {
					const logObj = log as {
						address?: string;
						account?: { address?: string };
						topics?: string[];
						data?: string;
						index?: number | string;
						blockNumber?: number | string;
					};
					pushLog(
						{ ...logObj, transaction: { hash: txHash } },
						blockRef,
						typeof txHash === "string" ? txHash : "",
					);
				}
			} else {
				// Eski format: block.logs[i] doğrudan log nesnesi
				const logObj = item as {
					address?: string;
					account?: { address?: string };
					topics?: string[];
					data?: string;
					index?: number | string;
					blockNumber?: number | string;
					transaction?: { hash?: string };
				};
				pushLog(logObj, blockRef, (logObj.transaction?.hash ?? txHash) || "");
			}
		}
	}

	// Format 1: block.logs (root)
	if (data.block && typeof data.block === "object") {
		collectFromBlock(data.block as Record<string, unknown>, 0);
	}

	// Format 2: event.data.block.logs (Alchemy Custom Webhook)
	if (data.event && typeof data.event === "object") {
		const event = data.event as Record<string, unknown>;
		if (event.data && typeof event.data === "object") {
			const eventData = event.data as Record<string, unknown>;
			if (eventData.block && typeof eventData.block === "object") {
				collectFromBlock(eventData.block as Record<string, unknown>, 0);
			}
		}
		// Format 3: event.activity[] (Alchemy Address Activity – her öğede .log)
		const activity = event.activity as Array<{ log?: { address?: string; topics?: string[]; data?: string; blockNumber?: string | number; transactionHash?: string; logIndex?: string | number } }> | undefined;
		if (Array.isArray(activity)) {
			for (const item of activity) {
				const log = item.log;
				if (!log?.address || !log.topics?.length) continue;
				const logAddress = (log.address || "").toLowerCase();
				if (logAddress !== factoryAddress) continue;
				const txHash = (log.transactionHash ?? "").toString();
				if (!txHash) continue;
				const blockNum =
					typeof log.blockNumber === "string"
						? parseInt(log.blockNumber, 16)
						: typeof log.blockNumber === "number"
							? log.blockNumber
							: 0;
				logs.push({
					address: log.address || "",
					topics: log.topics || [],
					data: log.data || "0x",
					logIndex:
						typeof log.logIndex === "string"
							? parseInt(log.logIndex, 16)
							: typeof log.logIndex === "number"
								? log.logIndex
								: 0,
					blockNumber: blockNum,
					transactionHash: txHash,
				});
			}
		}
	}

	for (const log of logs) {
		if (!log.topics?.length) continue;
		try {
			const decoded = decodeEventLog({
				abi: factoryABI as Abi,
				data: log.data as `0x${string}`,
				topics: log.topics as [`0x${string}`, ...`0x${string}`[]],
			});
			if (decoded.eventName !== "ArtSenseCreated") continue;
			const args = decoded.args as { artsense?: string; newContractAddress?: string; deployer?: string; name?: string; symbol?: string };
			const newAddress = (args.artsense ?? args.newContractAddress)?.toString?.() ?? String(args.artsense ?? args.newContractAddress ?? "");
			if (!newAddress) continue;
			return {
				newContractAddress: newAddress.toLowerCase(),
				blockNumber: log.blockNumber,
				transactionHash: String(log.transactionHash).toLowerCase(),
				logIndex: log.logIndex,
				deployer: args.deployer?.toString?.() ?? undefined,
				name: args.name?.toString?.() ?? undefined,
				symbol: args.symbol?.toString?.() ?? undefined,
				emittingContractAddress: (log.address || factoryAddress).toLowerCase(),
			};
		} catch {
			// skip decode errors
		}
	}
	return null;
}

/**
 * Custom GraphQL Webhook Handler (Adım 5).
 * ArtSense kontratlarının tüm eventlerini işler: verify → parseAlchemyWebhook (multi-address) → DB → SSE → alert.
 *
 * Mantık:
 * 1. Signature verification (verifyAlchemySignature)
 * 2. Payload parse (parseAlchemyWebhook – getKnownContracts + factory allowed set)
 * 3. Her log: ArtSenseV3ABI decode, addBatchEvents, emitNewEvents, checkEventAlert
 *
 * Endpoint: POST /api/webhook/artsense
 */
export async function processArtsenseWebhook(
	body: string,
	signature: string | null,
	signingKey: string,
): Promise<{ success: boolean; eventsProcessed: number; error?: string }> {
	try {
		// Early return for empty body (handled in route, but double-check here)
		if (body.length === 0) {
			console.log("[webhook] ℹ️  Empty body - skipping processing");
			return { success: true, eventsProcessed: 0 };
		}

		console.log("[webhook] 🔐 Step 1: Verifying signature...");
		
		// Verify signature
		if (!signature) {
			console.error("[webhook] ❌ No signature provided");
			createAlert({
				type: "operational",
				severity: "high",
				code: "webhook_signature_invalid",
				message: "ArtSense webhook: imza başlığı eksik (X-Alchemy-Signature yok)",
				metadata: { source: "artsense_webhook", reason: "missing_signature" },
			}).catch((err) => console.error("[webhook] signature alert error:", err));
			return { success: false, eventsProcessed: 0, error: "Missing signature" };
		}

		const isValid = verifyAlchemySignature(body, signature, signingKey);
		if (!isValid) {
			console.error("[webhook] ❌ Signature verification failed");
			console.error("[webhook] Check ALCHEMY_ARTSENSE_WEBHOOK_SIGNING_KEY matches Alchemy Dashboard");
			createAlert({
				type: "operational",
				severity: "high",
				code: "webhook_signature_invalid",
				message: "ArtSense webhook: imza doğrulama başarısız — sahte istek veya yanlış signing key",
				metadata: { source: "artsense_webhook", reason: "signature_mismatch" },
			}).catch((err) => console.error("[webhook] signature alert error:", err));
			return { success: false, eventsProcessed: 0, error: "Invalid signature" };
		}
		console.log("[webhook] ✅ Signature verified successfully");

		// Parse payload
		console.log("[webhook] 📝 Step 2: Parsing JSON payload...");
		let payload: unknown;
		try {
			payload = JSON.parse(body);
			console.log("[webhook] ✅ JSON parsed successfully");
		} catch (parseError) {
			console.error("[webhook] ❌ JSON parse error:", parseError);
			console.error("[webhook] Body preview:", body.substring(0, 200));
			return {
				success: false,
				eventsProcessed: 0,
				error: `JSON parse error: ${parseError instanceof Error ? parseError.message : "Unknown"}`,
			};
		}

		// Parse events from payload (multi-address; Factory logs skipped here, handled by factory route)
		console.log("[webhook] 🔍 Step 3: Parsing events from payload...");
		const events = await parseAlchemyWebhook(payload);
		console.log(`[webhook] ✅ Parsed ${events.length} event(s) from payload`);

		if (events.length === 0) {
			console.warn("[webhook] ⚠️  No events parsed from payload");
			console.warn("[webhook] This could mean:");
			console.warn("  - Payload format is not recognized");
			console.warn("  - No logs match known contract addresses (getKnownContracts + factory)");
			console.warn("  - Events are in a different format than expected");
		}

		// Enrich events with executor (fromAddress) bilgisi
		let enrichedEvents: ParsedEvent[] = events;
		if (events.length > 0) {
			try {
				const client = createPublicClient({
					chain: getWorkerChain(),
					transport: http(getRpcUrl()),
				});
				const uniqueTxHashes = Array.from(
					new Set(events.map((e) => e.transactionHash.toLowerCase())),
				);
				const executorByTx = new Map<string, string>();

				await Promise.all(
					uniqueTxHashes.map(async (hash) => {
						try {
							const tx = await getTransaction(client, {
								hash: hash as `0x${string}`,
							});
							if (tx?.from) {
								executorByTx.set(hash, tx.from.toLowerCase());
							}
						} catch (err) {
							console.warn(
								"[webhook] getTransaction failed for tx",
								hash,
								err instanceof Error ? err.message : String(err),
							);
						}
					}),
				);

				enrichedEvents = events.map((e) => {
					const fromAddress = executorByTx.get(e.transactionHash.toLowerCase());
					return fromAddress ? { ...e, fromAddress } : e;
				});
			} catch (err) {
				console.warn(
					"[webhook] Executor enrichment failed (continuing without fromAddress):",
					err instanceof Error ? err.message : String(err),
				);
			}
		}

		// Store events to DB (batch insert) with grouping metadata
		console.log(
			`[webhook] 💾 Step 4: Storing ${enrichedEvents.length} events to database (batch)...`,
		);

		let storedCount: number;
		try {
			let onInsertedCount = 0;
			const { metadataByEventId } = computeGroups(enrichedEvents);
			const grouped = enrichedEvents.map((e) => {
				const meta = metadataByEventId.get(e.id);
				return {
					...e,
					groupPrimaryId: meta?.groupPrimaryId ?? undefined,
					parentEventId: meta?.parentEventId ?? undefined,
					groupOrder: meta?.groupOrder ?? undefined,
				};
			});
			storedCount = await addBatchEvents(grouped, {
				onInserted: (e: ParsedEvent) => {
					onInsertedCount++;
					emitNewEvents([e]);
					checkEventAlert(e).catch((err) => console.error("[webhook] Event alert error:", err));
				},
				metadataByEventId,
			});
			if (onInsertedCount > 0) {
				console.log(`[webhook] 📢 Step 4.1: Triggered onInserted (SSE + alert) for ${onInsertedCount} event(s)`);
			}
			const duplicates = events.length - storedCount;
			if (duplicates > 0) {
				console.log(`[webhook] ✅ Step 4 complete: ${storedCount} new events stored, ${duplicates} duplicates skipped`);
			} else {
				console.log(`[webhook] ✅ Step 4 complete: ${storedCount} new events stored`);
			}
		} catch (batchError) {
			console.error("[webhook] ❌ Batch insert failed:", batchError);
			throw batchError; // processArtsenseWebhook catch bloğuna düşsün, retry/gap backfill devreye girsin
		}
		
		return { success: true, eventsProcessed: storedCount };
	} catch (error) {
		console.error("[webhook] ❌ Processing error:", error);
		if (error instanceof Error) {
			console.error("[webhook] Error name:", error.name);
			console.error("[webhook] Error message:", error.message);
			console.error("[webhook] Error stack:", error.stack);
		}
		return {
			success: false,
			eventsProcessed: 0,
			error: error instanceof Error ? error.message : "Unknown error",
		};
	}
}

/**
 * ArtSenseV1 webhook handler.
 * ArtSenseV1'e özel Alchemy Custom GraphQL webhook'unu işler.
 * - Adres: ArtSenseV1Deployment.json'dan gelir (sabit, env variable yok)
 * - ABI: ArtSenseV1Deployment.json'dan gelir (farklı ABI, V3 ile karışmaz)
 * - parseAlchemyWebhook'u fixedAddresses + custom abi ile çağırır → mevcut akışa dokunmaz
 *
 * Endpoint: POST /api/webhook/artsense-v1
 */
export async function processArtsenseV1Webhook(
	body: string,
	signature: string | null,
	signingKey: string,
	v1Address: string,
	v1Abi: Abi,
): Promise<{ success: boolean; eventsProcessed: number; error?: string }> {
	try {
		if (body.length === 0) {
			return { success: true, eventsProcessed: 0 };
		}

		if (!signature) {
			createAlert({
				type: "operational",
				severity: "high",
				code: "webhook_signature_invalid",
				message: "ArtSenseV1 webhook: imza başlığı eksik (X-Alchemy-Signature yok)",
				metadata: { source: "artsense_v1_webhook", reason: "missing_signature" },
			}).catch((err) => console.error("[webhook/v1] signature alert error:", err));
			return { success: false, eventsProcessed: 0, error: "Missing signature" };
		}

		const isValid = verifyAlchemySignature(body, signature, signingKey);
		if (!isValid) {
			console.error("[webhook/v1] ❌ Signature verification failed");
			createAlert({
				type: "operational",
				severity: "high",
				code: "webhook_signature_invalid",
				message: "ArtSenseV1 webhook: imza doğrulama başarısız — sahte istek veya yanlış signing key",
				metadata: { source: "artsense_v1_webhook", reason: "signature_mismatch" },
			}).catch((err) => console.error("[webhook/v1] signature alert error:", err));
			return { success: false, eventsProcessed: 0, error: "Invalid signature" };
		}

		let payload: unknown;
		try {
			payload = JSON.parse(body);
		} catch (parseError) {
			return {
				success: false,
				eventsProcessed: 0,
				error: `JSON parse error: ${parseError instanceof Error ? parseError.message : "Unknown"}`,
			};
		}

		// parseAlchemyWebhook: fixedAddresses ile sadece V1 adresi işlenir, custom ABI ile decode edilir
		const events = await parseAlchemyWebhook(payload, {
			fixedAddresses: [v1Address],
			abi: v1Abi,
		});

		if (events.length === 0) {
			return { success: true, eventsProcessed: 0 };
		}

		// fromAddress enrichment (V3 ile aynı)
		let enrichedEvents: ParsedEvent[] = events;
		try {
			const client = createPublicClient({
				chain: getWorkerChain(),
				transport: http(getRpcUrl()),
			});
			const uniqueTxHashes = Array.from(new Set(events.map((e) => e.transactionHash.toLowerCase())));
			const executorByTx = new Map<string, string>();
			await Promise.all(
				uniqueTxHashes.map(async (hash) => {
					try {
						const tx = await getTransaction(client, { hash: hash as `0x${string}` });
						if (tx?.from) executorByTx.set(hash, tx.from.toLowerCase());
					} catch {
						// non-fatal
					}
				}),
			);
			enrichedEvents = events.map((e) => {
				const fromAddress = executorByTx.get(e.transactionHash.toLowerCase());
				return fromAddress ? { ...e, fromAddress } : e;
			});
		} catch (err) {
			console.warn("[webhook/v1] fromAddress enrichment failed (non-fatal):", err instanceof Error ? err.message : String(err));
		}

		const { metadataByEventId } = computeGroups(enrichedEvents);
		const grouped = enrichedEvents.map((e) => {
			const meta = metadataByEventId.get(e.id);
			return {
				...e,
				groupPrimaryId: meta?.groupPrimaryId ?? undefined,
				parentEventId: meta?.parentEventId ?? undefined,
				groupOrder: meta?.groupOrder ?? undefined,
			};
		});

		const storedCount = await addBatchEvents(grouped, {
			onInserted: (e: ParsedEvent) => {
				emitNewEvents([e]);
				checkEventAlert(e).catch((err) => console.error("[webhook/v1] Event alert error:", err));
			},
			metadataByEventId,
		});

		console.log(`[webhook/v1] ✅ ${storedCount} V1 events stored`);
		return { success: true, eventsProcessed: storedCount };
	} catch (error) {
		console.error("[webhook/v1] ❌ Processing error:", error);
		return {
			success: false,
			eventsProcessed: 0,
			error: error instanceof Error ? error.message : "Unknown error",
		};
	}
}
