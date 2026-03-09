import { Router, type Request, type Response } from "express";
import { processArtsenseWebhook } from "../lib/webhook.js";
import { processFactoryWebhook } from "../lib/factory-webhook-handler.js";
import { runBackfill } from "../lib/backfill.js";
import { acquireBackfillLock, releaseBackfillLock } from "../lib/backfill-lock.js";
import { setWebhookError, clearWebhookError, getSystemStatus } from "@fragmented-art/db";
import { createAlert } from "../lib/alert.js";

const router = Router();

/** Genel webhook health – iki endpoint bilgisi */
router.get("/", (_req: Request, res: Response) => {
	res.json({
		status: "ok",
		message: "Alchemy webhook endpoints are ready",
		timestamp: new Date().toISOString(),
		endpoints: {
			artsense: {
				description: "Custom GraphQL – ArtSense kontrat eventleri (Purchased, Transfer, Withdraw, vb.)",
				methods: ["GET", "POST"],
				path: "/api/webhook/artsense",
			},
			factory: {
				description: "Factory – sadece ArtSenseCreated (yeni kontrat deploy)",
				methods: ["GET", "POST"],
				path: "/api/webhook/factory",
			},
		},
	});
});

router.get("/artsense", (_req: Request, res: Response) => {
	res.json({
		status: "ok",
		message: "ArtSense (Custom GraphQL) webhook endpoint is ready",
		timestamp: new Date().toISOString(),
		endpoint: "/api/webhook/artsense",
		methods: ["GET", "POST"],
	});
});

router.get("/factory", (_req: Request, res: Response) => {
	res.json({
		status: "ok",
		message: "Factory webhook endpoint is ready (ArtSenseCreated only)",
		timestamp: new Date().toISOString(),
		endpoint: "/api/webhook/factory",
		methods: ["GET", "POST"],
	});
});

/** Custom GraphQL Webhook Handler (Adım 5) – tüm ArtSense kontrat eventleri (Purchased, Transfer, Withdraw, vb.) */
router.post("/artsense", async (req: Request, res: Response) => {
	const startTime = Date.now();
	const requestId = Math.random().toString(36).substring(7);

	try {
		console.log("[webhook/artsense] ========================================");
		console.log(`[webhook/artsense] 📨 POST [${requestId}]`);

		const signingKey = process.env.ALCHEMY_ARTSENSE_WEBHOOK_SIGNING_KEY;
		if (!signingKey?.length) {
			console.error("[webhook/artsense] ❌ ALCHEMY_ARTSENSE_WEBHOOK_SIGNING_KEY not configured");
			return res.status(500).json({ error: "ArtSense webhook signing key not configured" });
		}

		const signature = req.headers["x-alchemy-signature"] as string | undefined;
		if (!signature) {
			console.warn("[webhook/artsense] ⚠️  Missing x-alchemy-signature header");
			return res.status(401).json({ error: "Missing signature header" });
		}

		const body = typeof req.body === "string" ? req.body : "";
		if (body.length === 0) {
			return res.json({
				success: true,
				eventsProcessed: 0,
				message: "Empty body - health check acknowledged",
				timestamp: new Date().toISOString(),
				requestId,
			});
		}

		const MAX_RETRIES = 2;
		let lastError: string | undefined;
		let result: { success: boolean; eventsProcessed: number; error?: string } | null = null;

		for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
			try {
				if (attempt > 0) {
					console.log(`[webhook/artsense] 🔄 Retry ${attempt}/${MAX_RETRIES}...`);
					await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
				}
				result = await processArtsenseWebhook(body, signature, signingKey);

				if (result.success) {
					const status = await getSystemStatus();
					await clearWebhookError();
					if (status.webhookLastErrorAt) {
						createAlert({
							type: "operational",
							severity: "low",
							code: "webhook_recovered",
							message: "ArtSense webhook başarılı, önceki hata temizlendi",
						}).catch((err) => console.error("[webhook/artsense] Alert error:", err));
						// Webhook recovery: backfill tetikle (fire-and-forget)
						if (acquireBackfillLock()) {
							runBackfill({ trigger: "webhook_recovery" })
								.catch((err) => console.error("[webhook/artsense] Backfill error:", err))
								.finally(() => releaseBackfillLock());
						}
					}
					console.log(`[webhook/artsense] ✅ ${result.eventsProcessed} events in ${Date.now() - startTime}ms`);
					return res.json({
						success: true,
						eventsProcessed: result.eventsProcessed,
						timestamp: new Date().toISOString(),
						requestId,
					});
				}
				lastError = result.error;
				if (attempt < MAX_RETRIES) continue;
			} catch (error) {
				lastError = error instanceof Error ? error.message : "Unknown error";
				console.error(`[webhook/artsense] ❌ Attempt ${attempt + 1}:`, error);
				if (attempt < MAX_RETRIES) continue;
			}
			break;
		}

		const errorMessage = `All ${MAX_RETRIES + 1} attempts failed. Last: ${lastError ?? "Unknown"}`;
		console.error(`[webhook/artsense] ❌ ${errorMessage}`);
		await setWebhookError(errorMessage);
		createAlert({
			type: "operational",
			severity: "high",
			code: "webhook_fail",
			message: "ArtSense webhook tüm retry'lardan sonra başarısız, Backfill tetiklendi",
			metadata: { attempts: MAX_RETRIES + 1, lastError: lastError ?? "Unknown" },
		}).catch(() => {});

		if (acquireBackfillLock()) {
			runBackfill({ trigger: "manual" })
				.then(({ processed, eventsAdded }) => {
					console.log(`[webhook/artsense] 🔄 Backfill: ${processed} entities, ${eventsAdded} events`);
				})
				.catch((err) => console.error("[webhook/artsense] Backfill error:", err))
				.finally(() => releaseBackfillLock());
		} else {
			console.log("[webhook/artsense] ⏭️ Backfill already in progress, skipping");
		}

		return res.status(500).json({
			error: "Webhook processing failed after retries",
			message: lastError ?? "Unknown error",
			requestId,
			retries: MAX_RETRIES + 1,
			backfillTriggered: true,
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[webhook/artsense] ❌ Fatal error:", error);
		return res.status(500).json({
			error: "Internal server error",
			message: error instanceof Error ? error.message : "Unknown error",
			requestId,
			timestamp: new Date().toISOString(),
		});
	}
});

/** Factory webhook – sadece ArtSenseCreated */
router.post("/factory", async (req: Request, res: Response) => {
	const requestId = Math.random().toString(36).substring(7);

	try {
		console.log("[webhook/factory] ========================================");
		console.log(`[webhook/factory] 📨 POST [${requestId}]`);

		const body = typeof req.body === "string" ? req.body : "";
		if (body.length === 0) {
			// Alchemy Dashboard "Test URL" gibi boş-body health check istekleri için
			return res.json({
				success: true,
				message: "Empty body - health check acknowledged",
				timestamp: new Date().toISOString(),
				requestId,
			});
		}

		const signingKey = (process.env.ALCHEMY_FACTORY_WEBHOOK_SIGNING_KEY ?? "").trim();
		if (!signingKey.length) {
			console.error("[webhook/factory] ❌ ALCHEMY_FACTORY_WEBHOOK_SIGNING_KEY not configured");
			return res.status(500).json({ error: "Factory webhook signing key not configured" });
		}

		const signature = req.headers["x-alchemy-signature"] as string | undefined;
		if (!signature) {
			console.warn("[webhook/factory] ⚠️  Missing x-alchemy-signature header");
			return res.status(401).json({ error: "Missing signature header" });
		}

		const result = await processFactoryWebhook(body, signature, signingKey);

		if (result.success) {
			return res.json({
				success: true,
				newContractAddress: result.newContractAddress,
				timestamp: new Date().toISOString(),
				requestId,
			});
		}

		console.error("[webhook/factory] ❌ Processing failed:", result.error);
		return res.status(500).json({
			error: "Factory webhook processing failed",
			message: result.error ?? "Unknown error",
			newContractAddress: result.newContractAddress,
			requestId,
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[webhook/factory] ❌ Fatal error:", error);
		return res.status(500).json({
			error: "Internal server error",
			message: error instanceof Error ? error.message : "Unknown error",
			requestId,
			timestamp: new Date().toISOString(),
		});
	}
});

export default router;
