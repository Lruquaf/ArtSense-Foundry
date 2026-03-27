import { Router, type Request, type Response } from "express";
import {
	getEvents,
	getEventsByTxHashes,
	getEventStats,
	serializeEventArgs,
	type EventType,
	type ParsedEvent,
} from "@fragmented-art/db";
import { runBackfill } from "../lib/backfill.js";
import {
	eventEmitter,
	acquireEventSseSlot,
	releaseEventSseSlot,
	getActiveEventSseCount,
} from "../lib/sse-emitter.js";
import { acquireBackfillLock, releaseBackfillLock } from "../lib/backfill-lock.js";

const router = Router();

/**
 * GET /api/events/stream - SSE endpoint for real-time event updates
 * PERF-004: Aktif bağlantı sayısı sınırlı (dev: 200, prod: 50).
 */
router.get("/stream", (req: Request, res: Response) => {
	// PERF-004: Slot kontrolü — dolu ise 503
	if (!acquireEventSseSlot()) {
		console.warn(
			`[events/stream] SSE limit reached (${getActiveEventSseCount()} active). Rejecting new connection.`,
		);
		res.status(503).json({
			error: "SSE connection limit reached. Please try again later.",
			activeConnections: getActiveEventSseCount(),
		});
		return;
	}

	res.setHeader("Content-Type", "text/event-stream");
	res.setHeader("Cache-Control", "no-cache");
	res.setHeader("Connection", "keep-alive");
	res.setHeader("X-Accel-Buffering", "no");

	res.write('data: {"type":"connected"}\n\n');

	const onNewEvent = (event: Parameters<typeof serializeEventArgs>[0] & { args: Record<string, unknown> }) => {
		const serialized = { ...event, args: serializeEventArgs(event.args) };
		res.write(`data: ${JSON.stringify({ type: "newEvent", event: serialized })}\n\n`);
	};

	eventEmitter.on("newEvent", onNewEvent);

	const keepAlive = setInterval(() => {
		res.write(": ping\n\n");
	}, 30000);

	req.on("close", () => {
		eventEmitter.removeListener("newEvent", onNewEvent);
		clearInterval(keepAlive);
		releaseEventSseSlot();
		res.end();
	});
});

/**
 * GET /api/events/stats - Event aggregation stats (by type, day, contract)
 * Query: fromDate, toDate (YYYY-MM-DD), type, address (contractAddress)
 */
router.get("/stats", async (req: Request, res: Response) => {
	try {
		const fromDate = (req.query.fromDate as string) || undefined;
		const toDate = (req.query.toDate as string) || undefined;
		const type = (req.query.type as EventType) || undefined;
		const address = (req.query.address as string) || undefined;

		const result = await getEventStats({
			fromDate: fromDate || undefined,
			toDate: toDate || undefined,
			type,
			contractAddress: address,
		});

		return res.json({
			...result,
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[events/stats] API error:", error);
		return res.status(500).json({
			error: "Internal server error",
			message: error instanceof Error ? error.message : "Unknown error",
		});
	}
});

/**
 * GET /api/events - List events from DB (offset-based pagination)
 * Query: type, address, fromBlock, toBlock, fromDate, toDate, txHash, tokenId, user, limit, page, includeSiblings
 * includeSiblings: type filtresi varken aynı tx'teki diğer eventleri de ekle (Events sekmesi "ilgili eventler" için). false ise sadece filtrelenen tip döner (Factory sekmesi için).
 */
router.get("/", async (req: Request, res: Response) => {
	try {
		const type = (req.query.type as EventType) ?? undefined;
		const includeSiblings = req.query.includeSiblings !== "false";
		// includeFactory=true ise ArtSenseCreated dahil edilir (Factory sekmesi type=ArtSenseCreated ile istiyor zaten)
		const includeFactory = req.query.includeFactory === "true";
		// Boş/eksik address = tüm kontratlar (Factory ArtSenseCreated dahil)
		const address = (req.query.address as string)?.trim() || undefined;
		const fromBlock = req.query.fromBlock ? parseInt(String(req.query.fromBlock), 10) : undefined;
		const toBlock = req.query.toBlock ? parseInt(String(req.query.toBlock), 10) : undefined;
		const fromDate = (req.query.fromDate as string) ?? undefined;
		const toDate = (req.query.toDate as string) ?? undefined;
		const txHash = (req.query.txHash as string) ?? undefined;
		const tokenIdRaw = req.query.tokenId;
		const tokenId =
			tokenIdRaw === undefined || tokenIdRaw === ""
				? undefined
				: /^\d+$/.test(String(tokenIdRaw))
					? parseInt(String(tokenIdRaw), 10)
					: String(tokenIdRaw);
		const user = (req.query.user as string) ?? undefined;
		const limit = Math.min(
			Math.max(1, parseInt(String(req.query.limit || "50"), 10)),
			1000,
		);
		const page = Math.max(1, parseInt(String(req.query.page || "1"), 10));

		let result = await getEvents({
			type,
			address,
			fromBlock: fromBlock !== undefined && !isNaN(fromBlock) ? fromBlock : undefined,
			toBlock: toBlock !== undefined && !isNaN(toBlock) ? toBlock : undefined,
			fromDate: fromDate || undefined,
			toDate: toDate || undefined,
			txHash: txHash?.trim() || undefined,
			tokenId,
			user: user?.trim() || undefined,
			// Explicit type filtresi yoksa ve includeFactory=true değilse ArtSenseCreated'ı dışla.
			// Factory sekmesi zaten type=ArtSenseCreated ile istek attığından bu etkilemez.
			excludeTypes: !type && !includeFactory ? ["ArtSenseCreated"] : undefined,
			limit,
			page,
		});

		// Tip filtresi varken aynı tx'teki tüm eventleri ekle (dropdown'da "ilgili eventler" görünsün).
		// includeSiblings=false ise ekleme (Factory sekmesi sadece ArtSenseCreated istiyor).
		if (type && result.events.length > 0 && includeSiblings) {
			const txHashes = [...new Set(result.events.map((e) => e.transactionHash))];
			const siblings = await getEventsByTxHashes(txHashes);
			const byId = new Map<string, ParsedEvent>();
			for (const e of [...result.events, ...siblings]) byId.set(e.id, e);
			const merged = [...byId.values()].sort(
				(a, b) => (b.blockNumber - a.blockNumber) || (b.logIndex - a.logIndex),
			);
			result = {
				...result,
				events: merged,
				returned: merged.length,
			};
		}

		const serializedEvents = result.events.map((event: ParsedEvent) => ({
			...event,
			args: serializeEventArgs(event.args),
		}));

		return res.json({
			events: serializedEvents,
			total: result.total,
			returned: result.returned,
			page: result.page,
			totalPages: result.totalPages,
			hasMore: result.hasMore,
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[events] API error:", error);
		return res.status(500).json({
			error: "Internal server error",
			message: error instanceof Error ? error.message : "Unknown error",
		});
	}
});

/** Birleşik backfill handler - tüm entity'ler (ArtSense + Factory) için lastBackfillBlock → currentBlock */
async function handleBackfill(_req: Request, res: Response): Promise<void> {
	if (!acquireBackfillLock()) {
		res.status(429).json({
			error: "Backfill already in progress",
			message: "Another backfill is running. Please wait.",
			timestamp: new Date().toISOString(),
		});
		return;
	}
	try {
		const { processed, eventsAdded } = await runBackfill({ trigger: "manual" });
		res.json({
			success: true,
			processed,
			added: eventsAdded,
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[events/backfill] Error:", error);
		res.status(500).json({
			error: "Backfill failed",
			message: error instanceof Error ? error.message : "Unknown error",
		});
	} finally {
		releaseBackfillLock();
	}
}

/** POST /api/events/backfill - Birleşik backfill motoru (runBackfill) */
router.post("/backfill", handleBackfill);

export default router;
