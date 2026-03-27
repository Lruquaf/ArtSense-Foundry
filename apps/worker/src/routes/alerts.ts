import { Router, type Request, type Response } from "express";
import { getAlerts, markAlertAsRead, markAllAlertsAsRead } from "@fragmented-art/db";
import {
	alertEmitter,
	acquireAlertSseSlot,
	releaseAlertSseSlot,
	getActiveAlertSseCount,
} from "../lib/sse-emitter.js";

const router = Router();

/**
 * GET /api/alerts/stream - SSE endpoint for real-time alert updates
 * PERF-004: Aktif bağlantı sayısı sınırlı (dev: 200, prod: 50).
 */
router.get("/stream", (req: Request, res: Response) => {
	// PERF-004: Slot kontrolü — dolu ise 503
	if (!acquireAlertSseSlot()) {
		console.warn(
			`[alerts/stream] SSE limit reached (${getActiveAlertSseCount()} active). Rejecting new connection.`,
		);
		res.status(503).json({
			error: "SSE connection limit reached. Please try again later.",
			activeConnections: getActiveAlertSseCount(),
		});
		return;
	}

	res.setHeader("Content-Type", "text/event-stream");
	res.setHeader("Cache-Control", "no-cache");
	res.setHeader("Connection", "keep-alive");
	res.setHeader("X-Accel-Buffering", "no");

	res.write('data: {"type":"connected"}\n\n');

	const onNewAlert = (alert: { id: string; type: string; severity: string; code: string; message: string; metadata: unknown; readAt: string | null; createdAt: string }) => {
		res.write(`data: ${JSON.stringify({ type: "newAlert", alert })}\n\n`);
	};

	alertEmitter.on("newAlert", onNewAlert);

	const keepAlive = setInterval(() => {
		res.write(": ping\n\n");
	}, 30000);

	req.on("close", () => {
		alertEmitter.removeListener("newAlert", onNewAlert);
		clearInterval(keepAlive);
		releaseAlertSseSlot();
		res.end();
	});
});

/**
 * GET /api/alerts - List alerts with filters
 * Query: severity, type, from, to (ISO or YYYY-MM-DD), limit, offset, contractAddress (4.3)
 */
router.get("/", async (req: Request, res: Response) => {
	try {
		const severity = (req.query.severity as string)?.trim() || undefined;
		const type = (req.query.type as string)?.trim() || undefined;
		const contractAddress = (req.query.contractAddress as string)?.trim() || (req.query.address as string)?.trim() || undefined;
		const fromStr = (req.query.from as string)?.trim();
		const toStr = (req.query.to as string)?.trim();
		const limit = Math.min(
			Math.max(1, parseInt(String(req.query.limit || "50"), 10)),
			200,
		);
		const offset = Math.max(0, parseInt(String(req.query.offset || "0"), 10));

		let from: Date | undefined;
		if (fromStr) {
			const d = new Date(fromStr);
			if (!isNaN(d.getTime())) from = d;
		}

		let to: Date | undefined;
		if (toStr) {
			const d = new Date(toStr);
			if (!isNaN(d.getTime())) to = d;
		}

		const result = await getAlerts({
			severity: severity as "critical" | "high" | "medium" | "low" | undefined,
			type: type as "operational" | "event_financial" | "event_sales" | "event_admin" | undefined,
			from,
			to,
			limit,
			offset,
			contractAddress,
		});

		return res.json({
			items: result.items,
			total: result.total,
			limit,
			offset,
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[alerts] API error:", error);
		return res.status(500).json({
			error: "Internal server error",
			message: error instanceof Error ? error.message : "Unknown error",
		});
	}
});

/**
 * PATCH /api/alerts/read-all - Tüm okunmamış alert'leri okundu olarak işaretle
 */
router.patch("/read-all", async (req: Request, res: Response) => {
	try {
		const count = await markAllAlertsAsRead();
		return res.json({ success: true, count });
	} catch (error) {
		console.error("[alerts] markAllAsRead error:", error);
		return res.status(500).json({
			error: "Internal server error",
			message: error instanceof Error ? error.message : "Unknown error",
		});
	}
});

/**
 * PATCH /api/alerts/:id/read - Alert'i okundu olarak işaretle
 */
router.patch("/:id/read", async (req: Request, res: Response) => {
	const { id } = req.params;
	if (!id?.trim()) {
		return res.status(400).json({ error: "Missing alert id" });
	}
	try {
		await markAlertAsRead(id);
		return res.json({ success: true });
	} catch (error) {
		console.error("[alerts] markAsRead error:", error);
		return res.status(500).json({
			error: "Internal server error",
			message: error instanceof Error ? error.message : "Unknown error",
		});
	}
});

export default router;
