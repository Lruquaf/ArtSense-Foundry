// Event store ve types için
import { ArtSenseV2ABI } from "@fragmented-art/contracts";

export type EventType =
	| "Purchased"
	| "Minted"
	| "Refunded"
	| "BoughtRefunded"
	| "ProceedsPaid"
	| "Withdraw"
	| "Deposit"
	| "OwnerMinted"
	| "ContractURIUpdated"
	| "SaleEnabledUpdated"
	| "MaxPerWalletUpdated"
	| "PaymentTokenUpdated"
	| "SaleQuantitiesUpdated"
	| "SalePricesUpdated"
	| "RefundParamsUpdated"
	| "DueDateUpdated"
	| "AuctionProceedsPerTokenUpdated";

export interface ParsedEvent {
	id: string; // unique ID (txHash + logIndex)
	type: EventType;
	contractAddress: string;
	transactionHash: string;
	blockNumber: number;
	blockTimestamp: number;
	logIndex: number;
	args: Record<string, unknown>;
}

/** Event id → index in merged list (for dedup). Normalize id for cross-source consistency. */
function eventIdKey(e: ParsedEvent): string {
	return typeof e.id === "string" ? e.id.toLowerCase() : e.id;
}

/**
 * Recursively converts BigInt values to strings for JSON serialization.
 * This is needed because JSON.stringify() cannot serialize BigInt values.
 */
export function serializeEventArgs(args: Record<string, unknown>): Record<string, unknown> {
	const serialized: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(args)) {
		if (typeof value === "bigint") {
			serialized[key] = value.toString();
		} else if (Array.isArray(value)) {
			serialized[key] = value.map((item) =>
				typeof item === "bigint" ? item.toString() : item,
			);
		} else if (value !== null && typeof value === "object") {
			serialized[key] = serializeEventArgs(value as Record<string, unknown>);
		} else {
			serialized[key] = value;
		}
	}
	return serialized;
}

// In-memory event store (LRU cache benzeri, max 1000 event)
class EventStore {
	private events: ParsedEvent[] = [];
	private readonly maxSize = 1000;

	add(event: ParsedEvent): void {
		const key = eventIdKey(event);
		if (this.events.some((e) => eventIdKey(e) === key)) {
			return;
		}
		this.events.unshift(event);
		if (this.events.length > this.maxSize) {
			this.events = this.events.slice(0, this.maxSize);
		}
	}

	/**
	 * Backfill: geçmiş eventleri mevcut store ile birleştirir.
	 * Webhook’tan gelen canlı eventler korunur; duplicate’lar id ile elenir.
	 * Sıra: en yeni önce (blockNumber desc, logIndex desc).
	 * @returns Yeni eklenen event sayısı
	 */
	addBatchFromBackfill(incoming: ParsedEvent[]): number {
		const byKey = new Map<string, ParsedEvent>();
		for (const e of this.events) {
			byKey.set(eventIdKey(e), e);
		}
		let added = 0;
		for (const e of incoming) {
			const key = eventIdKey(e);
			if (byKey.has(key)) continue;
			byKey.set(key, e);
			added++;
		}
		const merged = [...byKey.values()].sort(
			(a, b) =>
				b.blockNumber - a.blockNumber || b.logIndex - a.logIndex,
		);
		this.events = merged.slice(0, this.maxSize);
		return added;
	}

	getAll(): ParsedEvent[] {
		return [...this.events];
	}

	getByType(type: EventType): ParsedEvent[] {
		return this.events.filter((e) => e.type === type);
	}

	getByAddress(address: string): ParsedEvent[] {
		return this.events.filter((e) => e.contractAddress.toLowerCase() === address.toLowerCase());
	}

	getRecent(limit: number = 50): ParsedEvent[] {
		return this.events.slice(0, limit);
	}

	clear(): void {
		this.events = [];
	}

	size(): number {
		return this.events.length;
	}
}

// Singleton instance
export const eventStore = new EventStore();
