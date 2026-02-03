import { Router, type Request, type Response } from "express";
import { processWebhook } from "../lib/webhook.js";

const router = Router();

router.get("/", (_req: Request, res: Response) => {
	res.json({
		status: "ok",
		message: "Alchemy webhook endpoint is ready",
		timestamp: new Date().toISOString(),
	});
});

router.post("/", async (req: Request, res: Response) => {
	const startTime = Date.now();
	const requestId = Math.random().toString(36).substring(7);

	console.log("[webhook] ========================================");
	console.log(`[webhook] 📨 POST request received [${requestId}]`);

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

	try {
		const result = await processWebhook(body, signature, signingKey);
		if (!result.success) {
			console.error(`[webhook] ❌ Processing failed: ${result.error}`);
			return res.status(400).json({ error: result.error ?? "Processing failed" });
		}
		const duration = Date.now() - startTime;
		console.log(`[webhook] ✅ Successfully processed ${result.eventsProcessed} events in ${duration}ms`);
		return res.json({
			success: true,
			eventsProcessed: result.eventsProcessed,
			timestamp: new Date().toISOString(),
			requestId,
		});
	} catch (error) {
		console.error("[webhook] ❌ Unexpected error:", error);
		return res.status(500).json({
			error: "Internal server error",
			message: error instanceof Error ? error.message : "Unknown error",
			requestId,
		});
	}
});

export default router;
