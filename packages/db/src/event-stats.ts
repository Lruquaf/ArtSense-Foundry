import { prisma } from "./client.js";
import type { EventType } from "./types.js";

/** blockTimestamp (Unix seconds) → YYYY-MM-DD date string */
function toDateKey(blockTimestamp: bigint | number): string {
	const d = new Date(Number(blockTimestamp) * 1000);
	return d.toISOString().slice(0, 10);
}

/**
 * Increment EventStats for newly inserted events (per date, type, contractAddress).
 * Call after batch insert with the actually inserted records.
 */
export async function incrementEventStats(
	events: Array<{ type: string; contractAddress: string; blockTimestamp: bigint | number }>,
): Promise<void> {
	if (events.length === 0) return;

	// Group by (date, type, contractAddress) and count
	const keyToCount = new Map<string, number>();
	for (const e of events) {
		const dateKey = toDateKey(e.blockTimestamp);
		const contract = e.contractAddress.toLowerCase();
		const key = `${dateKey}|${e.type}|${contract}`;
		keyToCount.set(key, (keyToCount.get(key) ?? 0) + 1);
	}

	await Promise.all(
		[...keyToCount.entries()].map(([key, delta]) => {
			const [dateStr, type, contractAddress] = key.split("|");
			const date = new Date(dateStr + "T00:00:00.000Z");
			return prisma.eventStats.upsert({
				where: {
					date_type_contractAddress: { date, type, contractAddress },
				},
				create: { date, type, contractAddress, count: delta },
				update: { count: { increment: delta } },
			});
		}),
	);
}

export interface GetEventStatsFilters {
	fromDate?: string; // YYYY-MM-DD
	toDate?: string; // YYYY-MM-DD
	type?: EventType;
	contractAddress?: string;
}

export interface EventStatsResult {
	total: number;
	byType: Record<string, number>;
	byDay: Array<{ date: string; [type: string]: string | number }>;
}

/**
 * Backfill EventStats from existing Event rows.
 * Call after migration when Event table already has data.
 * Idempotent: re-running REPLACES counts (does not increment).
 */
export async function backfillEventStats(): Promise<number> {
	const events = await prisma.event.findMany({
		select: { type: true, contractAddress: true, blockTimestamp: true },
	});

	if (events.length === 0) return 0;

	// Group by (date, type, contractAddress) and count - then SET (not increment)
	const keyToCount = new Map<string, number>();
	for (const e of events) {
		const dateKey = toDateKey(e.blockTimestamp);
		const contract = e.contractAddress.toLowerCase();
		const key = `${dateKey}|${e.type}|${contract}`;
		keyToCount.set(key, (keyToCount.get(key) ?? 0) + 1);
	}

	for (const [key, count] of keyToCount) {
		const [dateStr, type, contractAddress] = key.split("|");
		const date = new Date(dateStr + "T00:00:00.000Z");

		await prisma.eventStats.upsert({
			where: {
				date_type_contractAddress: { date, type, contractAddress },
			},
			create: { date, type, contractAddress, count },
			update: { count }, // SET, not increment - backfill idempotent
		});
	}
	return events.length;
}

/**
 * Get aggregated event stats from EventStats table.
 * Supports global (all contracts) or per-contract filtering.
 */
export async function getEventStats(filters: GetEventStatsFilters = {}): Promise<EventStatsResult> {
	const { fromDate, toDate, type, contractAddress } = filters;

	const where: {
		date?: { gte?: Date; lte?: Date };
		type?: string;
		contractAddress?: string;
	} = {};

	if (fromDate) {
		where.date = { ...where.date, gte: new Date(fromDate + "T00:00:00.000Z") };
	}
	if (toDate) {
		where.date = { ...where.date, lte: new Date(toDate + "T23:59:59.999Z") };
	}
	if (type) where.type = type;
	if (contractAddress) where.contractAddress = contractAddress.toLowerCase();

	const rows = await prisma.eventStats.findMany({
		where,
		orderBy: [{ date: "asc" }],
	});

	let total = 0;
	const byType: Record<string, number> = {};
	const byDayMap = new Map<string, Record<string, number>>();

	for (const r of rows) {
		total += r.count;
		byType[r.type] = (byType[r.type] ?? 0) + r.count;

		const dateStr = r.date.toISOString().slice(0, 10);
		const day = byDayMap.get(dateStr) ?? {};
		day[r.type] = (day[r.type] ?? 0) + r.count;
		byDayMap.set(dateStr, day);
	}

	const byDay = Array.from(byDayMap.entries())
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([date, counts]) => ({ date, ...counts }));

	return {
		total,
		byType,
		byDay,
	};
}
