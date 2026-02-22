import { Router, type Request, type Response } from "express";
import { processWebhook } from "../lib/webhook.js";
import { performGapBackfill } from "../lib/gap-backfill.js";
import { setWebhookError, clearWebhookError, getSystemStatus } from "@fragmented-art/db";
import { createAlert } from "../lib/alert.js";

const router = Router();

router.get("/", (_req: Request, res: Response) => {
	console.log("[webhook] ✅ GET request received - health check");
	res.json({
		status: "ok",
		message: "Alchemy webhook endpoint is ready",
		timestamp: new Date().toISOString(),
		endpoint: "/api/webhook",
		methods: ["GET", "POST"],
	});
});

router.post("/", async (req: Request, res: Response) => {
	const startTime = Date.now();
	const requestId = Math.random().toString(36).substring(7);

	try {
		console.log("[webhook] ========================================");
		console.log(`[webhook] 📨 POST request received [${requestId}]`);
		console.log(`[webhook] Headers:`, JSON.stringify(req.headers, null, 2));
		console.log(`[webhook] Body length: ${typeof req.body === "string" ? req.body.length : "N/A"}`);

		const signingKey = process.env.ALCHEMY_WEBHOOK_SIGNING_KEY;
		if (!signingKey?.length) {
			console.error("[webhook] ❌ ALCHEMY_WEBHOOK_SIGNING_KEY not configured");
			return res.status(500).json({ error: "Webhook signing key not configured" });
		}

	const signature = req.headers["x-alchemy-signature"] as string | undefined;
	if (!signature) {
		console.warn("[webhook] ⚠️  Missing x-alchemy-signature header");
		return res.status(401).json({ error: "Missing signature header" });
	}

	// Body must be raw string (set by express.text() in server)
	const body = typeof req.body === "string" ? req.body : "";
	if (body.length === 0) {
		console.log("[webhook] ℹ️  Empty body - health check acknowledged");
		return res.json({
			success: true,
			eventsProcessed: 0,
			message: "Empty body - health check acknowledged",
			timestamp: new Date().toISOString(),
			requestId,
		});
	}

	// Retry mantığı: 2 kez deneme (toplam 3 deneme: ilk + 2 retry) - karmaşıklık oluşturmadan
	const MAX_RETRIES = 2;
	let lastError: string | undefined;
	let result: { success: boolean; eventsProcessed: number; error?: string } | null = null;

	for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
		try {
			if (attempt > 0) {
				console.log(`[webhook] 🔄 Retry attempt ${attempt}/${MAX_RETRIES}...`);
				// Kısa bekleme (geçici hatalar için)
				await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
			}

			result = await processWebhook(body, signature, signingKey);
			
			if (result.success) {
				// Önceki hata varsa iyileşme alert'i (önce status kontrol, sonra clear)
				const status = await getSystemStatus();
				await clearWebhookError();
				if (status.webhookLastErrorAt) {
					createAlert({
						type: "operational",
						severity: "low",
						code: "webhook_recovered",
						message: "Webhook başarılı, önceki hata temizlendi",
					}).catch((err) => console.error("[webhook] Alert create error:", err));
				}
				const duration = Date.now() - startTime;
				console.log(`[webhook] ✅ Successfully processed ${result.eventsProcessed} events in ${duration}ms (attempt ${attempt + 1})`);
				return res.json({
					success: true,
					eventsProcessed: result.eventsProcessed,
					timestamp: new Date().toISOString(),
					requestId,
				});
			}

			// Başarısız ama retry yapılabilir
			lastError = result.error;
			console.warn(`[webhook] ⚠️  Processing failed (attempt ${attempt + 1}/${MAX_RETRIES + 1}): ${lastError}`);
			
			// Son deneme değilse devam et
			if (attempt < MAX_RETRIES) {
				continue;
			}
		} catch (error) {
			lastError = error instanceof Error ? error.message : "Unknown error";
			console.error(`[webhook] ❌ Unexpected error (attempt ${attempt + 1}/${MAX_RETRIES + 1}):`, error);
			
			// Son deneme değilse devam et
			if (attempt < MAX_RETRIES) {
				continue;
			}
		}

		// Tüm denemeler başarısız oldu
		break;
	}

	// Tüm retry'lar başarısız oldu - hatayı kaydet ve gap backfill tetikle
	const errorMessage = `All ${MAX_RETRIES + 1} attempts failed. Last error: ${lastError ?? "Unknown error"}`;
	console.error(`[webhook] ❌ ${errorMessage}`);
	await setWebhookError(errorMessage);

	createAlert({
		type: "operational",
		severity: "high",
		code: "webhook_fail",
		message: "Webhook tüm retry'lardan sonra başarısız, Gap Backfill tetiklendi",
		metadata: { attempts: MAX_RETRIES + 1, lastError: lastError ?? "Unknown error" },
	}).catch((err) => console.error("[webhook] Alert create error:", err));

	// Gap backfill'i arka planda tetikle (non-blocking)
	performGapBackfill()
		.then((added) => {
			if (added !== null) {
				console.log(`[webhook] 🔄 Gap backfill completed: ${added} events added`);
			} else {
				console.error(`[webhook] ❌ Gap backfill also failed`);
			}
		})
		.catch((err) => {
			console.error(`[webhook] ❌ Gap backfill error:`, err);
		});

		// Hata response döndür
		return res.status(500).json({
			error: "Webhook processing failed after retries",
			message: lastError ?? "Unknown error",
			requestId,
			retries: MAX_RETRIES + 1,
			gapBackfillTriggered: true,
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		// Beklenmeyen hata - route handler seviyesinde
		console.error(`[webhook] ❌ Fatal error in route handler:`, error);
		if (error instanceof Error) {
			console.error(`[webhook] Error name:`, error.name);
			console.error(`[webhook] Error message:`, error.message);
			console.error(`[webhook] Error stack:`, error.stack);
		}
		return res.status(500).json({
			error: "Internal server error",
			message: error instanceof Error ? error.message : "Unknown error",
			requestId,
			timestamp: new Date().toISOString(),
		});
	}
});

export default router;
