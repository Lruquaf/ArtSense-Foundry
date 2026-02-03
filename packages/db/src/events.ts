import { prisma } from "./client.js";
import type { ParsedEvent, EventType } from "./types.js";

function eventIdKey(id: string): string {
	return typeof id === "string" ? id.toLowerCase() : id;
}

export async function addEvent(event: ParsedEvent): Promise<boolean> {
	const id = eventIdKey(event.id);
	const existing = await prisma.event.findUnique({ where: { id } });
	if (existing) return false;

	await prisma.event.create({
		data: {
			id,
			type: event.type,
			contractAddress: event.contractAddress,
			transactionHash: event.transactionHash,
			blockNumber: BigInt(event.blockNumber),
			blockTimestamp: BigInt(event.blockTimestamp),
			logIndex: event.logIndex,
			args: event.args as object,
		},
	});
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

export async function addBatchFromBackfill(incoming: ParsedEvent[]): Promise<number> {
	let added = 0;
	for (const event of incoming) {
		if (await addEvent(event)) added++;
	}
	return added;
}
