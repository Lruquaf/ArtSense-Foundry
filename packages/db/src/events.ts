import { prisma } from "./client.js";
import { incrementEventStats } from "./event-stats.js";
import type { ParsedEvent, EventType } from "./types.js";

function eventIdKey(id: string): string {
	return typeof id === "string" ? id.toLowerCase() : id;
}

const BATCH_CHUNK_SIZE = 100;

export interface AddBatchEventsOptions {
	/** Yeni eklenen her event için çağrılır (SSE broadcast vb. için) */
	onInserted?: (event: ParsedEvent) => void;
}

/**
 * Batch insert events - Prisma createManyAndReturn ile optimize edilmiş
 * Webhook ve gap backfill için kullanılır.
 * Yeni eklenen event'ler için EventStats güncellenir.
 */
export async function addBatchEvents(
	events: ParsedEvent[],
	options?: AddBatchEventsOptions,
): Promise<number> {
	if (events.length === 0) return 0;

	const { onInserted } = options ?? {};
	let totalAdded = 0;
	const createdForStats: Array<{
		type: string;
		contractAddress: string;
		blockTimestamp: bigint;
	}> = [];
	const insertedEvents: ParsedEvent[] = [];

	for (let i = 0; i < events.length; i += BATCH_CHUNK_SIZE) {
		const chunk = events.slice(i, i + BATCH_CHUNK_SIZE);
		const chunkById = new Map(chunk.map((e) => [eventIdKey(e.id), e]));
		const data = chunk.map((event) => ({
			id: eventIdKey(event.id),
			type: event.type,
			contractAddress: event.contractAddress.toLowerCase(),
			transactionHash: event.transactionHash.toLowerCase(),
			blockNumber: BigInt(event.blockNumber),
			blockTimestamp: BigInt(event.blockTimestamp),
			logIndex: event.logIndex,
			args: event.args as object,
		}));

		const created = await prisma.event.createManyAndReturn({
			data,
			skipDuplicates: true,
			select: { id: true, type: true, contractAddress: true, blockTimestamp: true },
		});

		totalAdded += created.length;
		for (const c of created) {
			createdForStats.push({
				type: c.type,
				contractAddress: c.contractAddress,
				blockTimestamp: c.blockTimestamp,
			});
			const parsed = chunkById.get(c.id);
			if (parsed) insertedEvents.push(parsed);
		}
	}

	if (createdForStats.length > 0) {
		await incrementEventStats(createdForStats);
	}

	if (onInserted && insertedEvents.length > 0) {
		for (const e of insertedEvents) {
			onInserted(e);
		}
	}

	return totalAdded;
}

export async function addEvent(event: ParsedEvent): Promise<boolean> {
	const id = eventIdKey(event.id);
	const existing = await prisma.event.findUnique({ where: { id } });
	if (existing) return false;

	await prisma.event.create({
		data: {
			id,
			type: event.type,
			contractAddress: event.contractAddress.toLowerCase(),
			transactionHash: event.transactionHash.toLowerCase(),
			blockNumber: BigInt(event.blockNumber),
			blockTimestamp: BigInt(event.blockTimestamp),
			logIndex: event.logIndex,
			args: event.args as object,
		},
	});

	await incrementEventStats([
		{
			type: event.type,
			contractAddress: event.contractAddress.toLowerCase(),
			blockTimestamp: event.blockTimestamp,
		},
	]);
	return true;
}

export interface GetEventsFilters {
	type?: EventType;
	address?: string;
	limit?: number;
	page?: number;
}

export interface GetEventsResult {
	events: ParsedEvent[];
	total: number;
	returned: number;
	page: number;
	totalPages: number;
	hasMore: boolean;
}

export async function getEvents(filters: GetEventsFilters = {}): Promise<GetEventsResult> {
	const { type, address, limit = 50, page = 1 } = filters;
	const take = Math.min(Math.max(1, limit), 1000);
	const skip = (Math.max(1, page) - 1) * take;

	const where: { type?: string; contractAddress?: string } = {};
	if (type) where.type = type;
	if (address) where.contractAddress = address.toLowerCase();

	const [events, total] = await Promise.all([
		prisma.event.findMany({
			where,
			orderBy: [{ blockNumber: "desc" }, { logIndex: "desc" }],
			skip,
			take,
		}),
		prisma.event.count({ where }),
	]);

	const parsed: ParsedEvent[] = events.map((e) => ({
		id: e.id,
		type: e.type as EventType,
		contractAddress: e.contractAddress,
		transactionHash: e.transactionHash,
		blockNumber: Number(e.blockNumber),
		blockTimestamp: Number(e.blockTimestamp),
		logIndex: e.logIndex,
		args: (typeof e.args === "object" && e.args !== null && !Array.isArray(e.args)
			? e.args
			: {}) as Record<string, unknown>,
	}));

	const totalPages = Math.ceil(total / take);
	const hasMore = page < totalPages;

	return {
		events: parsed,
		total,
		returned: parsed.length,
		page,
		totalPages,
		hasMore,
	};
}

export interface AddBatchFromBackfillOptions {
	onInserted?: (event: ParsedEvent) => void;
}

export async function addBatchFromBackfill(
	incoming: ParsedEvent[],
	options?: AddBatchFromBackfillOptions,
): Promise<number> {
	return addBatchEvents(incoming, options);
}
