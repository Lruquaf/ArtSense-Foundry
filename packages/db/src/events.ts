import { Prisma } from "@prisma/client";
import { prisma } from "./client.js";
import { incrementEventStats } from "./event-stats.js";
import type { ParsedEvent, EventType, EventGroupMetadata } from "./types.js";

function eventIdKey(id: string): string {
	return typeof id === "string" ? id.toLowerCase() : id;
}

const BATCH_CHUNK_SIZE = 100;

export interface AddBatchEventsOptions {
	/** Yeni eklenen her event için çağrılır (SSE broadcast vb. için) */
	onInserted?: (event: ParsedEvent) => void;
	/** Event grouping metadata (id → metadata) – opsiyonel */
	metadataByEventId?: Map<string, EventGroupMetadata>;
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

	const { onInserted, metadataByEventId } = options ?? {};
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
		const data = chunk.map((event) => {
			const id = eventIdKey(event.id);
			const meta = metadataByEventId?.get(id) ?? metadataByEventId?.get(event.id);
			return {
				id,
				type: event.type,
				contractAddress: event.contractAddress.toLowerCase(),
				transactionHash: event.transactionHash.toLowerCase(),
				fromAddress: event.fromAddress?.toLowerCase() ?? null,
				blockNumber: BigInt(event.blockNumber),
				blockTimestamp: BigInt(event.blockTimestamp),
				logIndex: event.logIndex,
				args: event.args as object,
				groupPrimaryId: meta?.groupPrimaryId ?? null,
				parentEventId: meta?.parentEventId ?? null,
				groupOrder: meta?.groupOrder ?? null,
			};
		});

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
			// Match by normalized id (DB may return id with different string reference)
			const normalizedId = typeof c.id === "string" ? c.id.toLowerCase() : String(c.id);
			const parsed = chunkById.get(normalizedId) ?? chunkById.get(c.id);
			if (parsed) {
				// Merge grouping metadata so SSE payload carries full metadata
				const meta = metadataByEventId?.get(normalizedId) ?? metadataByEventId?.get(parsed.id);
				insertedEvents.push(
					meta
						? {
								...parsed,
								groupPrimaryId: meta.groupPrimaryId,
								parentEventId: meta.parentEventId ?? undefined,
								groupOrder: meta.groupOrder,
							}
						: parsed,
				);
			} else if (process.env.NODE_ENV === "development") {
				console.warn("[db] addBatchEvents: no parsed event for id", c.id, "available keys:", [...chunkById.keys()].slice(0, 3));
			}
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

	const created = await prisma.event.createMany({
		data: [
			{
				id,
				type: event.type,
				contractAddress: event.contractAddress.toLowerCase(),
				transactionHash: event.transactionHash.toLowerCase(),
				fromAddress: event.fromAddress?.toLowerCase() ?? null,
				blockNumber: BigInt(event.blockNumber),
				blockTimestamp: BigInt(event.blockTimestamp),
				logIndex: event.logIndex,
				args: event.args as object,
			},
		],
		skipDuplicates: true,
	});

	if (created.count === 0) return false;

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
	/** Contract address (exact match, case-insensitive) */
	address?: string;
	/** Block range */
	fromBlock?: number;
	toBlock?: number;
	/** Date range (ISO string or Date) */
	fromDate?: string | Date;
	toDate?: string | Date;
	/** Transaction hash (exact match, case-insensitive) */
	txHash?: string;
	/** Token ID in args (tokenId veya tokenIds) */
	tokenId?: number | string;
	/** User address in args (buyer, user, to, from - case-insensitive) */
	user?: string;
	/**
	 * Bu tipleri sonuçlardan dışla.
	 * Events sekmesinde ArtSenseCreated'ı dışlamak için kullanılır.
	 * type filtresi ile birlikte kullanılmaz (type explicit ise excludeTypes yok sayılır).
	 */
	excludeTypes?: string[];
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

/** Prisma Event where type (partial for dynamic building) */
type EventWhere = Prisma.EventWhereInput;

function buildWhere(filters: GetEventsFilters): EventWhere {
	const { type, address, fromBlock, toBlock, fromDate, toDate, txHash, tokenId, excludeTypes } = filters;
	const and: EventWhere[] = [];

	if (type) and.push({ type });
	if (!type && excludeTypes && excludeTypes.length > 0) {
		and.push({ type: { notIn: excludeTypes } });
	}
	if (address) and.push({ contractAddress: address.toLowerCase() });
	if (txHash) and.push({ transactionHash: txHash.toLowerCase() });

	if (fromBlock !== undefined || toBlock !== undefined) {
		const blockRange: Prisma.BigIntFilter = {};
		if (fromBlock !== undefined) blockRange.gte = BigInt(fromBlock);
		if (toBlock !== undefined) blockRange.lte = BigInt(toBlock);
		and.push({ blockNumber: blockRange });
	}

	if (fromDate || toDate) {
		const tsRange: Prisma.BigIntFilter = {};
		if (fromDate) {
			const d = typeof fromDate === "string" ? new Date(fromDate) : fromDate;
			tsRange.gte = BigInt(Math.floor(d.getTime() / 1000));
		}
		if (toDate) {
			const d = typeof toDate === "string" ? new Date(toDate) : toDate;
			tsRange.lte = BigInt(Math.floor(d.getTime() / 1000));
		}
		and.push({ blockTimestamp: tsRange });
	}

	// tokenId: args.tokenId (number veya string olarak saklanabilir)
	if (tokenId !== undefined && tokenId !== "") {
		const tokenStr = String(tokenId);
		const tokenNum = typeof tokenId === "number" ? tokenId : parseInt(tokenStr, 10);
		const tokenIdOr: EventWhere[] = [{ args: { path: ["tokenId"], equals: tokenStr } }];
		if (!isNaN(tokenNum)) tokenIdOr.push({ args: { path: ["tokenId"], equals: tokenNum } });
		and.push({ OR: tokenIdOr });
	}

	// user: getEventsWithUserFilter ile raw SQL (case-insensitive)

	if (and.length === 0) return {};
	return { AND: and };
}

const USER_ARGS_PATHS = ["buyer", "user", "to", "from", "owner"] as const;

async function getEventsWithUserFilter(filters: GetEventsFilters): Promise<GetEventsResult> {
	const { limit = 50, page = 1, user } = filters;
	const take = Math.min(Math.max(1, limit), 1000);
	const skip = (Math.max(1, page) - 1) * take;
	const userLower = user!.trim().toLowerCase();

	const conditions: Prisma.Sql[] = [];

	if (filters.type) {
		conditions.push(Prisma.sql`e.type = ${filters.type}`);
	} else if (filters.excludeTypes && filters.excludeTypes.length > 0) {
		conditions.push(
			Prisma.sql`e.type NOT IN (${Prisma.join(filters.excludeTypes.map((t) => Prisma.sql`${t}`))})`,
		);
	}
	if (filters.address)
		conditions.push(Prisma.sql`e."contractAddress" = ${filters.address.toLowerCase()}`);
	if (filters.txHash)
		conditions.push(Prisma.sql`e."transactionHash" = ${filters.txHash.toLowerCase()}`);

	if (filters.fromBlock !== undefined)
		conditions.push(Prisma.sql`e."blockNumber" >= ${BigInt(filters.fromBlock)}`);
	if (filters.toBlock !== undefined)
		conditions.push(Prisma.sql`e."blockNumber" <= ${BigInt(filters.toBlock)}`);

	if (filters.fromDate) {
		const ts = BigInt(Math.floor((typeof filters.fromDate === "string" ? new Date(filters.fromDate) : filters.fromDate).getTime() / 1000));
		conditions.push(Prisma.sql`e."blockTimestamp" >= ${ts}`);
	}
	if (filters.toDate) {
		const ts = BigInt(Math.floor((typeof filters.toDate === "string" ? new Date(filters.toDate) : filters.toDate).getTime() / 1000));
		conditions.push(Prisma.sql`e."blockTimestamp" <= ${ts}`);
	}

	if (filters.tokenId !== undefined && filters.tokenId !== "") {
		const tokenStr = String(filters.tokenId);
		// JSON ->> text; hem number hem string saklansa da text karşılaştırma yeterli
		conditions.push(Prisma.sql`e.args->>'tokenId' = ${tokenStr}`);
	}

	// Case-insensitive user address in args
	conditions.push(
		Prisma.sql`(${Prisma.join(
			USER_ARGS_PATHS.map(
				(path) => Prisma.sql`LOWER(e.args->>${path}) = ${userLower}`,
			),
			" OR ",
		)})`,
	);

	const whereClause =
		conditions.length > 0 ? Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}` : Prisma.empty;

	type Row = {
		id: string;
		type: string;
		contractAddress: string;
		transactionHash: string;
		fromAddress: string | null;
		blockNumber: bigint;
		blockTimestamp: bigint;
		logIndex: number;
		args: unknown;
		groupPrimaryId: string | null;
		parentEventId: string | null;
		groupOrder: number | null;
	};

	const [rows, countResult] = await Promise.all([
		prisma.$queryRaw<Row[]>`
			SELECT * FROM events e
			${whereClause}
			ORDER BY e."blockNumber" DESC, e."logIndex" DESC
			LIMIT ${take} OFFSET ${skip}
		`,
		prisma.$queryRaw<[{ count: bigint }]>`
			SELECT COUNT(*)::bigint as count FROM events e
			${whereClause}
		`,
	]);

	const total = Number(countResult[0]?.count ?? 0);
	const parsed: ParsedEvent[] = rows.map((e) => ({
		id: e.id,
		type: e.type as EventType,
		contractAddress: e.contractAddress,
		transactionHash: e.transactionHash,
		fromAddress: e.fromAddress ?? undefined,
		blockNumber: Number(e.blockNumber),
		blockTimestamp: Number(e.blockTimestamp),
		logIndex: e.logIndex,
		args: (typeof e.args === "object" && e.args !== null && !Array.isArray(e.args)
			? e.args
			: {}) as Record<string, unknown>,
		groupPrimaryId: e.groupPrimaryId ?? undefined,
		parentEventId: e.parentEventId ?? undefined,
		groupOrder: e.groupOrder != null ? e.groupOrder : undefined,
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

export async function getEvents(filters: GetEventsFilters = {}): Promise<GetEventsResult> {
	// User filter: raw SQL ile case-insensitive (checksum adresler için)
	if (filters.user?.trim()) {
		return getEventsWithUserFilter(filters);
	}

	const { limit = 50, page = 1 } = filters;
	const take = Math.min(Math.max(1, limit), 1000);
	const skip = (Math.max(1, page) - 1) * take;

	const where = buildWhere(filters);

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
		fromAddress: e.fromAddress ?? undefined,
		blockNumber: Number(e.blockNumber),
		blockTimestamp: Number(e.blockTimestamp),
		logIndex: e.logIndex,
		args: (typeof e.args === "object" && e.args !== null && !Array.isArray(e.args)
			? e.args
			: {}) as Record<string, unknown>,
		groupPrimaryId: e.groupPrimaryId ?? undefined,
		parentEventId: e.parentEventId ?? undefined,
		groupOrder: e.groupOrder ?? undefined,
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

/**
 * Verilen transaction hash'lerine ait tüm event'leri döner (tip filtresi yok).
 * UI'da "ilgili eventler" (aynı tx'teki diğer eventler) göstermek için kullanılır.
 */
export async function getEventsByTxHashes(txHashes: string[]): Promise<ParsedEvent[]> {
	if (txHashes.length === 0) return [];
	const normalized = txHashes.map((h) => h.toLowerCase().trim()).filter(Boolean);
	if (normalized.length === 0) return [];
	const events = await prisma.event.findMany({
		where: { transactionHash: { in: normalized } },
		orderBy: [{ blockNumber: "desc" }, { logIndex: "desc" }],
	});
	return events.map((e) => ({
		id: e.id,
		type: e.type as EventType,
		contractAddress: e.contractAddress,
		transactionHash: e.transactionHash,
		fromAddress: e.fromAddress ?? undefined,
		blockNumber: Number(e.blockNumber),
		blockTimestamp: Number(e.blockTimestamp),
		logIndex: e.logIndex,
		args: (typeof e.args === "object" && e.args !== null && !Array.isArray(e.args)
			? e.args
			: {}) as Record<string, unknown>,
		groupPrimaryId: e.groupPrimaryId ?? undefined,
		parentEventId: e.parentEventId ?? undefined,
		groupOrder: e.groupOrder ?? undefined,
	}));
}

/**
 * DB'deki en düşük block numarasını bulur (incremental backfill için başlangıç noktası)
 */
export async function getMinBlockNumber(): Promise<number | null> {
	const result = await prisma.event.findFirst({
		orderBy: { blockNumber: "asc" },
		select: { blockNumber: true },
	});
	return result ? Number(result.blockNumber) : null;
}

/**
 * DB'deki en yüksek block numarasını bulur (subgraph polling için başlangıç noktası)
 */
export async function getMaxBlockNumber(): Promise<number | null> {
	const result = await prisma.event.findFirst({
		orderBy: { blockNumber: "desc" },
		select: { blockNumber: true },
	});
	return result ? Number(result.blockNumber) : null;
}
