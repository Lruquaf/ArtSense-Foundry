import { Router, type Request, type Response } from "express";
import {
	getEvents,
	addBatchFromBackfill,
	serializeEventArgs,
	type EventType,
} from "@fragmented-art/db";
import {
	fetchHistoricalEvents,
	getDeploymentBlock,
} from "../lib/historical-events.js";

const router = Router();

/**
 * GET /api/events - List events from DB (offset-based pagination)
 */
router.get("/", async (req: Request, res: Response) => {
	try {
		const type = (req.query.type as EventType) ?? undefined;
		const address = (req.query.address as string) ?? undefined;
		const limit = Math.min(
			Math.max(1, parseInt(String(req.query.limit || "50"), 10)),
			1000,
		);
		const page = Math.max(1, parseInt(String(req.query.page || "1"), 10));

		const result = await getEvents({ type, address, limit, page });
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
 */
router.post("/backfill", async (_req: Request, res: Response) => {
	try {
		const fromBlock = getDeploymentBlock();
		const events = await fetchHistoricalEvents({ fromBlock });
		const added = await addBatchFromBackfill(events);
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

export default router;
