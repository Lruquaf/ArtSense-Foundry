// Alchemy webhook signature verification ve event parsing
import { createHash, createHmac } from "crypto";
import { decodeEventLog, type Abi } from "viem";
import { ArtSenseV2ABI } from "@fragmented-art/contracts";
import { getContractAddress } from "./config.js";
import { addBatchFromBackfill, type ParsedEvent, type EventType } from "@fragmented-art/db";
import { emitNewEvents } from "./sse-emitter.js";
import { checkEventAlert } from "./event-alerts.js";

/**
 * Alchemy webhook signature verification
 * @param body - Raw request body string
 * @param signature - x-alchemy-signature header value
 * @param signingKey - Alchemy webhook signing key (from dashboard)
 */
/**
 * Alchemy webhook signature verification
 * Based on: https://www.alchemy.com/docs/reference/notify-api-quickstart
 * 
 * @param body - Raw request body string (must be raw string, not JSON transformed)
 * @param signature - x-alchemy-signature header value
 * @param signingKey - Alchemy webhook signing key (from dashboard)
 */
export function verifyAlchemySignature(
	body: string,
	signature: string,
	signingKey: string,
): boolean {
	try {
		// Alchemy uses HMAC-SHA256
		// Create HMAC SHA256 hash using the signing key
		const hmac = createHmac("sha256", signingKey);
		// Update the token hash with the request body using utf8
		hmac.update(body, "utf8");
		// Generate hex digest
		const digest = hmac.digest("hex");
		
		// Debug logging (only in development)
		if (process.env.NODE_ENV === "development") {
			console.log("[webhook] Signature verification debug:", {
				signatureLength: signature.length,
				digestLength: digest.length,
				signingKeyLength: signingKey.length,
				signatureMatch: signature === digest,
				signaturePrefix: signature.substring(0, 10),
				digestPrefix: digest.substring(0, 10),
			});
		}
		
		// Compare signatures
		const isValid = signature === digest;
		
		if (!isValid) {
			console.warn("[webhook] Signature mismatch - check signing key in Alchemy Dashboard");
		}
		
		return isValid;
	} catch (error) {
		console.error("[webhook] Signature verification error:", error);
		return false;
	}
}

/**
 * Parse Alchemy webhook payload and extract contract events
 * Supports multiple Alchemy webhook formats:
 * 1. Custom GraphQL webhook: { block: { transactions: [...] } }
 * 2. Address Activity webhook: { event: { activity: [...] } }
 * 3. NFT Activity webhook: { event: { activity: [...] } }
 */
export function parseAlchemyWebhook(payload: unknown): ParsedEvent[] {
	const parsed: ParsedEvent[] = [];

	try {
		const contractAddress = getContractAddress()?.toLowerCase();
		if (!contractAddress) {
			console.warn("[webhook] ❌ Contract address not configured");
			console.warn("[webhook] Check NEXT_PUBLIC_CONTRACT_ADDRESS or CONTRACT_ADDRESS env var");
			return parsed;
		}
		console.log(`[webhook] ✅ Contract address configured: ${contractAddress}`);

		// Log raw payload for debugging
		console.log("[webhook] 🔍 Analyzing payload structure...");
		
		const data = payload as Record<string, unknown>;
		
		console.log("[webhook] 📊 Payload structure analysis:");
		console.log("  - Top-level keys:", Object.keys(data).join(", "));
		console.log("  - Has 'block' key:", "block" in data);
		console.log("  - Has 'event' key:", "event" in data);
		console.log("  - Has 'logs' key:", "logs" in data);
		console.log("  - Has 'webhookId' key:", "webhookId" in data);
		console.log("  - Has 'id' key:", "id" in data);
		console.log("  - Has 'type' key:", "type" in data);
		
		// Log payload type if available
		if (data.type) {
			console.log(`[webhook] 📋 Webhook type: ${data.type}`);
		}
		if (data.webhookId) {
			console.log(`[webhook] 🆔 Webhook ID: ${data.webhookId}`);
		}
		
		// Debug: Log block structure if exists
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
		
		// Always log full payload structure to understand format
		console.log("[webhook] Full payload structure:");
		console.log(JSON.stringify(payload, null, 2));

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
					
					if (logAddress === contractAddress) {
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
						console.log(`[webhook] ⏭️  Skipped log (address mismatch): ${logAddress} !== ${contractAddress}`);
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
							if (logAddress === contractAddress) {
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
							
							if (logAddress === contractAddress) {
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
								console.debug(`[webhook] Log address mismatch: ${logAddress} !== ${contractAddress} (skipping)`);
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
				if (log.address?.toLowerCase() === contractAddress) {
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
		console.log(`[webhook] 🔓 Step 3.1: Attempting to decode ${logs.length} logs using ArtSenseV2 ABI`);
		let decodedCount = 0;
		let failedCount = 0;
		
		for (const log of logs) {
			try {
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
					abi: ArtSenseV2ABI as Abi,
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
			console.warn(`  - Logs don't match ArtSenseV2 ABI`);
			console.warn(`  - ABI is missing or incorrect`);
			console.warn(`  - Event signatures don't match`);
		} else {
			console.log(`[webhook] ℹ️  No logs found in payload for contract ${contractAddress}`);
			console.log(`[webhook] This could mean:`);
			console.log(`  - No events were emitted in this block`);
			console.log(`  - Webhook is not configured correctly`);
			console.log(`  - Contract address mismatch`);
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
 * Process webhook payload: verify signature, parse events, store them
 */
export async function processWebhook(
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
			return { success: false, eventsProcessed: 0, error: "Missing signature" };
		}

		const isValid = verifyAlchemySignature(body, signature, signingKey);
		if (!isValid) {
			console.error("[webhook] ❌ Signature verification failed");
			console.error("[webhook] Check ALCHEMY_WEBHOOK_SIGNING_KEY matches Alchemy Dashboard");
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

		// Parse events from payload
		console.log("[webhook] 🔍 Step 3: Parsing events from payload...");
		const events = parseAlchemyWebhook(payload);
		console.log(`[webhook] ✅ Parsed ${events.length} event(s) from payload`);

		if (events.length === 0) {
			console.warn("[webhook] ⚠️  No events parsed from payload");
			console.warn("[webhook] This could mean:");
			console.warn("  - Payload format is not recognized");
			console.warn("  - No logs match the contract address");
			console.warn("  - Events are in a different format than expected");
		}

		// Store events to DB (batch insert)
		console.log(`[webhook] 💾 Step 4: Storing ${events.length} events to database (batch)...`);

		let storedCount: number;
		try {
			storedCount = await addBatchFromBackfill(events, {
				onInserted: (e: ParsedEvent) => {
					emitNewEvents([e]);
					checkEventAlert(e).catch((err) => console.error("[webhook] Event alert error:", err));
				},
			});
			const duplicates = events.length - storedCount;
			if (duplicates > 0) {
				console.log(`[webhook] ✅ Step 4 complete: ${storedCount} new events stored, ${duplicates} duplicates skipped`);
			} else {
				console.log(`[webhook] ✅ Step 4 complete: ${storedCount} new events stored`);
			}
		} catch (batchError) {
			console.error("[webhook] ❌ Batch insert failed:", batchError);
			throw batchError; // processWebhook catch bloğuna düşsün, retry/gap backfill devreye girsin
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
