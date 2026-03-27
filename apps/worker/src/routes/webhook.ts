import { randomBytes } from "crypto";
import { Router, type Request, type Response } from "express";
import { processArtsenseWebhook, processArtsenseV1Webhook } from "../lib/webhook.js";
import { processFactoryWebhook } from "../lib/factory-webhook-handler.js";
import { runBackfill } from "../lib/backfill.js";
import { acquireBackfillLock, releaseBackfillLock } from "../lib/backfill-lock.js";
import { setWebhookError, clearWebhookError, getSystemStatus } from "@fragmented-art/db";
import { createAlert } from "../lib/alert.js";
import { getArtSenseV1Address, getArtSenseV1ABI } from "../lib/config.js";
import type { Abi } from "viem";

const router = Router();

/** Genel webhook health – tüm endpoint bilgileri */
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
			artsenseV1: {
				description: "Custom GraphQL – ArtSenseV1 standalone kontrat eventleri (ayrı ABI)",
				methods: ["GET", "POST"],
				path: "/api/webhook/artsense-v1",
				configured: !!getArtSenseV1Address(),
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
	const requestId = randomBytes(8).toString("hex");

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
	const requestId = randomBytes(8).toString("hex");

	try {
		console.log("[webhook/factory] ========================================");
		console.log(`[webhook/factory] 📨 POST [${requestId}]`);

		// İmza kontrolü body kontrolünden ÖNCE yapılmalı (BUL-011).
		// Signing key ve signature header yoksa boş body bile 401 döner.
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

		const body = typeof req.body === "string" ? req.body : "";
		if (body.length === 0) {
			// Alchemy Dashboard "Test URL" gibi boş-body health check istekleri için.
			// Signature header varlığı yukarıda doğrulandı (HMAC verify atlanır — body yok).
			return res.json({
				success: true,
				message: "Empty body - health check acknowledged",
				timestamp: new Date().toISOString(),
				requestId,
			});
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

router.get("/artsense-v1", (_req: Request, res: Response) => {
	const v1Address = getArtSenseV1Address();
	res.json({
		status: "ok",
		message: v1Address
			? "ArtSenseV1 webhook endpoint is ready"
			: "ArtSenseV1 webhook endpoint: address not configured in ArtSenseV1Deployment.json",
		configured: !!v1Address,
		address: v1Address ?? null,
		timestamp: new Date().toISOString(),
		endpoint: "/api/webhook/artsense-v1",
		methods: ["GET", "POST"],
	});
});

/**
 * ArtSenseV1 Webhook Handler
 * ArtSenseV1 standalone kontratın Custom GraphQL webhook'unu işler.
 * Adres ve ABI: ArtSenseV1Deployment.json'dan alınır — env variable yoktur.
 * Mevcut ArtSenseV3 akışına dokunmaz; kendi ayrı pipeline'ında çalışır.
 *
 * Alchemy Dashboard: Webhooks → POST /api/webhook/artsense-v1 → AUTH TOKEN = ALCHEMY_ARTSENSE_V1_WEBHOOK_SIGNING_KEY
 */
router.post("/artsense-v1", async (req: Request, res: Response) => {
	const startTime = Date.now();
	const requestId = randomBytes(8).toString("hex");

	try {
		console.log("[webhook/artsense-v1] ========================================");
		console.log(`[webhook/artsense-v1] 📨 POST [${requestId}]`);

		const signingKey = process.env.ALCHEMY_ARTSENSE_V1_WEBHOOK_SIGNING_KEY;
		if (!signingKey?.length) {
			console.error("[webhook/artsense-v1] ❌ ALCHEMY_ARTSENSE_V1_WEBHOOK_SIGNING_KEY not configured");
			return res.status(500).json({ error: "ArtSenseV1 webhook signing key not configured" });
		}

		const v1Address = getArtSenseV1Address();
		const v1Abi = getArtSenseV1ABI();

		if (!v1Address || !v1Abi) {
			console.error("[webhook/artsense-v1] ❌ ArtSenseV1 address or ABI not configured in ArtSenseV1Deployment.json");
			return res.status(503).json({
				error: "ArtSenseV1 not configured",
				message: "Set address and ABI in foundry/ArtSenseV1Deployment.json",
			});
		}

		const signature = req.headers["x-alchemy-signature"] as string | undefined;
		if (!signature) {
			console.warn("[webhook/artsense-v1] ⚠️  Missing x-alchemy-signature header");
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
					console.log(`[webhook/artsense-v1] 🔄 Retry ${attempt}/${MAX_RETRIES}...`);
					await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
				}
				result = await processArtsenseV1Webhook(body, signature, signingKey, v1Address, v1Abi as Abi);

		if (result.success) {
				// V1 success: clear any previously stored error flag
				await clearWebhookError();
				console.log(`[webhook/artsense-v1] ✅ ${result.eventsProcessed} events in ${Date.now() - startTime}ms`);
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
			console.error(`[webhook/artsense-v1] ❌ Attempt ${attempt + 1}:`, error);
			if (attempt < MAX_RETRIES) continue;
		}
		break;
	}

	// Tüm retry'lar başarısız: backfill tetikle (V1 de backfill entity listesinde)
	const errorMessage = `[V1] All ${MAX_RETRIES + 1} attempts failed. Last: ${lastError ?? "Unknown"}`;
	console.error(`[webhook/artsense-v1] ❌ ${errorMessage}`);
	await setWebhookError(errorMessage);

	createAlert({
		type: "operational",
		severity: "high",
		code: "v1_webhook_fail",
		message: "ArtSenseV1 webhook tüm retry'lardan sonra başarısız, Backfill tetiklendi",
		metadata: { attempts: MAX_RETRIES + 1, lastError: lastError ?? "Unknown" },
	}).catch(() => {});

		if (acquireBackfillLock()) {
			runBackfill({ trigger: "manual" })
				.then(({ processed, eventsAdded }) => {
					console.log(`[webhook/artsense-v1] 🔄 Backfill: ${processed} entities, ${eventsAdded} events`);
				})
				.catch((err) => console.error("[webhook/artsense-v1] Backfill error:", err))
				.finally(() => releaseBackfillLock());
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
		console.error("[webhook/artsense-v1] ❌ Fatal error:", error);
		return res.status(500).json({
			error: "Internal server error",
			message: error instanceof Error ? error.message : "Unknown error",
			requestId,
			timestamp: new Date().toISOString(),
		});
	}
});

export default router;
