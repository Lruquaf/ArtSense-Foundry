/**
 * Health Route'ları – BUL-008
 *
 * İki ayrı router export edilir ve server.ts'de farklı koruma düzeyiyle monte edilir:
 *
 * publicRouter  → GET /api/health
 *   - JWT gerektirmez; harici monitoring araçlarına (UptimeRobot, Pingdom vb.) açık.
 *   - Production: yalnızca { status, timestamp } döner — iç hata detayı yok.
 *   - Development: debugging için boolean hata işaretleri de eklenir.
 *
 * detailRouter  → GET /api/health/detail  (server.ts'de jwtAuthMiddleware eklenmiştir)
 *   - JWT zorunlu; yalnızca authenticated admin erişebilir.
 *   - Her iki ortamda da tam hata mesajları, backfill istatistikleri döner.
 */

import { Router, type Request, type Response } from "express";
import { getSystemStatus } from "@fragmented-art/db";
import { getBackfillStatus } from "../lib/backfill.js";

const IS_PROD = process.env.NODE_ENV === "production";

// ─── Public Router ────────────────────────────────────────────────────────────

export const publicRouter = Router();

/**
 * GET /api/health
 * Monitoring araçları için minimal yanıt.
 *
 * Production yanıtı:
 *   { status: "ok" | "degraded", timestamp }
 *
 * Development yanıtı (debugging kolaylığı için boolean işaretler eklenir):
 *   { status, webhook: { hasError }, backfill: { hasError, isRunning }, timestamp }
 */
publicRouter.get("/", async (_req: Request, res: Response) => {
	try {
		const status = await getSystemStatus();
		const backfill = getBackfillStatus();

		const isHealthy = !status.webhookLastErrorAt && !status.backfillLastErrorAt;
		const systemStatus = isHealthy ? "ok" : "degraded";

		if (IS_PROD) {
			// Production: iç durum bilgisi ifşa edilmez
			return res.json({
				status: systemStatus,
				timestamp: new Date().toISOString(),
			});
		}

		// Development: hata olup olmadığı + backfill durumu (detay değil, sadece işaret)
		return res.json({
			status: systemStatus,
			webhook: {
				hasError: !!status.webhookLastErrorAt,
			},
			backfill: {
				hasError: !!status.backfillLastErrorAt,
				isRunning: backfill.isRunning,
			},
			timestamp: new Date().toISOString(),
			_env: "development",
		});
	} catch (error) {
		console.error("[health/public] Error fetching system status:", error);
		// Hata durumunda bile iç detay sızdırılmaz
		return res.status(500).json({
			status: "error",
			timestamp: new Date().toISOString(),
		});
	}
});

// ─── Detail Router (JWT korumalı – server.ts'de jwtAuthMiddleware ile monte edilir) ──

export const detailRouter = Router();

/**
 * GET /api/health/detail
 * Authenticated admin'ler için tam sistem durumu.
 * Webhook ve backfill hata mesajları, son çalışma istatistikleri döner.
 */
detailRouter.get("/", async (_req: Request, res: Response) => {
	try {
		const status = await getSystemStatus();
		const backfill = getBackfillStatus();

		const isHealthy = !status.webhookLastErrorAt && !status.backfillLastErrorAt;

		return res.json({
			status: isHealthy ? "ok" : "degraded",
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
		console.error("[health/detail] Error fetching system status:", error);
		return res.status(500).json({
			status: "error",
			error: "Failed to fetch system status",
			message: error instanceof Error ? error.message : "Unknown error",
			timestamp: new Date().toISOString(),
		});
	}
});
