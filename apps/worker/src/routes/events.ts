import { Router, type Request, type Response } from "express";
import {
	getEvents,
	getEventStats,
	backfillEventStats,
	addBatchFromBackfill,
	serializeEventArgs,
	type EventType,
} from "@fragmented-art/db";
import {
	fetchHistoricalEvents,
	getDeploymentBlock,
} from "../lib/historical-events.js";
import { performGapBackfill } from "../lib/gap-backfill.js";
import { eventEmitter } from "../lib/sse-emitter.js";

const router = Router();

/**
 * GET /api/events/stream - SSE endpoint for real-time event updates
 */
router.get("/stream", (req: Request, res: Response) => {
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

	req.on("close", () => {
		eventEmitter.removeListener("newEvent", onNewEvent);
		res.end();
	});

	const keepAlive = setInterval(() => {
		res.write(": ping\n\n");
	}, 30000);

	req.on("close", () => {
		clearInterval(keepAlive);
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
 * Query: type, address, fromBlock, toBlock, fromDate, toDate, txHash, tokenId, user, limit, page
 */
router.get("/", async (req: Request, res: Response) => {
	try {
		const type = (req.query.type as EventType) ?? undefined;
		const address = (req.query.address as string) ?? undefined;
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

		const result = await getEvents({
			type,
			address,
			fromBlock: fromBlock !== undefined && !isNaN(fromBlock) ? fromBlock : undefined,
			toBlock: toBlock !== undefined && !isNaN(toBlock) ? toBlock : undefined,
			fromDate: fromDate || undefined,
			toDate: toDate || undefined,
			txHash: txHash?.trim() || undefined,
			tokenId,
			user: user?.trim() || undefined,
			limit,
			page,
		});
		const serializedEvents = result.events.map((event) => ({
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

/**
 * POST /api/events/backfill - Backfill historical events from chain to DB
 * (Full historical backfill from deployment block)
 */
router.post("/backfill", async (_req: Request, res: Response) => {
	try {
		const fromBlock = getDeploymentBlock();
		const events = await fetchHistoricalEvents({ fromBlock });
		const added = await addBatchFromBackfill(events, {
			onInserted: (e) => eventEmitter.emit("newEvent", e),
		});
		return res.json({
			success: true,
			added,
			total: events.length,
			fromBlock,
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[events/backfill] Error:", error);
		return res.status(500).json({
			error: "Backfill failed",
			message: error instanceof Error ? error.message : "Unknown error",
		});
	}
});

/**
 * POST /api/events/stats/backfill - Populate EventStats from existing Event rows
 * (Migration sonrası mevcut event'lerden stats tablosunu doldurur)
 */
router.post("/stats/backfill", async (_req: Request, res: Response) => {
	try {
		const processed = await backfillEventStats();
		return res.json({
			success: true,
			processed,
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[events/stats/backfill] Error:", error);
		return res.status(500).json({
			error: "Stats backfill failed",
			message: error instanceof Error ? error.message : "Unknown error",
		});
	}
});

/**
 * POST /api/events/gap-backfill - Gap backfill: Fill missing events from last DB block to current
 * (Gap backfill: DB'deki son block'tan güncel block'a kadar eksik event'leri doldurur)
 */
router.post("/gap-backfill", async (_req: Request, res: Response) => {
	try {
		const added = await performGapBackfill();
		if (added === null) {
			return res.status(500).json({
				success: false,
				error: "Gap backfill failed",
				timestamp: new Date().toISOString(),
			});
		}
		return res.json({
			success: true,
			added,
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[events/gap-backfill] Error:", error);
		return res.status(500).json({
			error: "Gap backfill failed",
			message: error instanceof Error ? error.message : "Unknown error",
		});
	}
});

export default router;
