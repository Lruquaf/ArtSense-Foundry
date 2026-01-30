// Alchemy webhook signature verification ve event parsing
import { createHash, createHmac } from "crypto";
import { decodeEventLog, type Abi } from "viem";
import { ArtSenseV2ABI } from "@fragmented-art/contracts";
import { getContractAddress } from "./web3";
import { eventStore, type ParsedEvent, type EventType } from "./events";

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
			console.warn("[webhook] Contract address not configured");
			return parsed;
		}

		// Log raw payload for debugging
		console.log("[webhook] Received payload, checking structure...");
		
		const data = payload as Record<string, unknown>;
		
		console.log("[webhook] Payload structure check:");
		console.log("  - Top-level keys:", Object.keys(data).join(", "));
		console.log("  - Has 'block' key:", "block" in data);
		console.log("  - Has 'event' key:", "event" in data);
		console.log("  - Has 'logs' key:", "logs" in data);
		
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
				console.log(`[webhook] Found ${block.logs.length} logs in block.logs`);
				for (const log of block.logs) {
					// GraphQL'de address direkt field olarak gelir, account.address değil
					const logAddress = (log.address || log.account?.address)?.toLowerCase();
					if (logAddress === contractAddress) {
						const txHash = log.transaction?.hash || "";
						if (!txHash) {
							console.warn(`[webhook] Log missing transaction hash:`, log);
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
						console.log(`[webhook] Added log: ${txHash}-${log.index || 0}`);
					} else {
						console.debug(`[webhook] Log address mismatch: ${logAddress} !== ${contractAddress}`);
					}
				}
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
							const logAddress = (log.account?.address || "")?.toLowerCase();
							if (logAddress === contractAddress) {
								const txHash = log.transaction?.hash || "";
								if (!txHash) {
									console.warn(`[webhook] Log missing transaction hash:`, log);
									continue;
								}
								logs.push({
									address: log.account?.address || "",
									topics: log.topics || [],
									data: log.data || "0x",
									logIndex: typeof log.index === "string" ? parseInt(log.index, 10) : log.index || 0,
									blockNumber:
										typeof block.number === "string"
											? parseInt(block.number, 10)
											: block.number || 0,
									blockTimestamp: block.timestamp
										? typeof block.timestamp === "string"
											? parseInt(block.timestamp, 10)
											: block.timestamp
										: undefined,
									transactionHash: txHash,
								});
								console.log(`[webhook] Added log from event.data.block.logs: ${txHash}-${log.index || 0}`);
							} else {
								console.debug(`[webhook] Log address mismatch: ${logAddress} !== ${contractAddress}`);
							}
						}
					}
				}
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
		console.log(`[webhook] Attempting to decode ${logs.length} logs`);
		for (const log of logs) {
			try {
				// Ensure topics array has at least event signature (first topic)
				if (!log.topics || log.topics.length === 0) {
					console.warn(`[webhook] Log missing topics: ${log.transactionHash}-${log.logIndex}`);
					continue;
				}

				if (!log.transactionHash) {
					console.warn(`[webhook] Log missing transaction hash: ${log.logIndex}`);
					continue;
				}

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
					console.log(`[webhook] Successfully decoded event: ${decoded.eventName} (${eventId})`);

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
				console.warn(
					`[webhook] Failed to decode log ${log.transactionHash || "unknown"}-${log.logIndex}:`,
					error instanceof Error ? error.message : String(error),
				);
				if (process.env.NODE_ENV === "development") {
					console.log(`[webhook] Log details:`, {
						topics: log.topics,
						data: log.data,
						address: log.address,
					});
				}
			}
		}

		if (parsed.length > 0) {
			console.log(`[webhook] Successfully parsed ${parsed.length} events`);
		}
	} catch (error) {
		console.error("[webhook] Parse error:", error);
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
		// Verify signature
		if (!signature) {
			return { success: false, eventsProcessed: 0, error: "Missing signature" };
		}

		const isValid = verifyAlchemySignature(body, signature, signingKey);
		if (!isValid) {
			return { success: false, eventsProcessed: 0, error: "Invalid signature" };
		}

		// Parse payload
		const payload = JSON.parse(body);
		const events = parseAlchemyWebhook(payload);

		// Store events
		console.log(`[webhook] Storing ${events.length} events`);
		for (const event of events) {
			eventStore.add(event);
			console.log(`[webhook] Stored event: ${event.type} (${event.id})`);
		}

		return { success: true, eventsProcessed: events.length };
	} catch (error) {
		console.error("[webhook] Processing error:", error);
		return {
			success: false,
			eventsProcessed: 0,
			error: error instanceof Error ? error.message : "Unknown error",
		};
	}
}
