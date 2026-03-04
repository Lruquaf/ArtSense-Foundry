import { Router, type Request, type Response } from "express";
import { getSystemStatus } from "@fragmented-art/db";
import { getBackfillStatus } from "../lib/backfill.js";

const router = Router();

/**
 * GET /api/health - System health ve status bilgisi
 * Webhook ve backfill hata durumlarını, backfill son çalışma bilgisini döndürür
 */
router.get("/", async (_req: Request, res: Response) => {
	try {
		const status = await getSystemStatus();
		const backfill = getBackfillStatus();

		// Status belirleme: Her iki alan da null ise "ok", en az biri dolu ise "degraded"
		const isHealthy = !status.webhookLastErrorAt && !status.backfillLastErrorAt;
		const systemStatus = isHealthy ? "ok" : "degraded";

		return res.json({
			status: systemStatus,
			webhook: {
				lastErrorAt: status.webhookLastErrorAt?.toISOString() ?? null,
				lastError: status.webhookLastError ?? null,
			},
			backfill: {
				lastErrorAt: status.backfillLastErrorAt?.toISOString() ?? null,
				lastError: status.backfillLastError ?? null,
				lastRunAt: backfill.lastRunAt,
				lastRunSummary: backfill.lastRunSummary,
				isRunning: backfill.isRunning,
			},
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[health] Error fetching system status:", error);
		return res.status(500).json({
			status: "error",
			error: "Failed to fetch system status",
			message: error instanceof Error ? error.message : "Unknown error",
			timestamp: new Date().toISOString(),
		});
	}
});

export default router;
