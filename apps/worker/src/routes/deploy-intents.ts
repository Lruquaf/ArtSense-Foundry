/**
 * POST /api/deploy-intents
 *
 * factory/page.tsx Safe proposal oluşturulduğunda çağrılır.
 * Constructor args'ı (FactoryInitFormValues) kayıt altına alır;
 * ArtSenseCreated event'i geldiğinde VerifyJob bu kaydı kullanır.
 *
 * Aynı safeTxHash ile tekrar çağrılırsa (duplicate) sessizce 200 döner.
 *
 * Auth: AUDIT_LOG_API_KEY (x-api-key veya Authorization: Bearer <key>)
 */
import { timingSafeEqual } from "node:crypto";
import { Router, type Request, type Response, type NextFunction } from "express";
import { createDeployIntent } from "@fragmented-art/db";

const router = Router();

const AUDIT_LOG_API_KEY = process.env.AUDIT_LOG_API_KEY;

function extractApiKey(req: Request): string | null {
	const authHeader = req.header("authorization");
	if (authHeader?.toLowerCase().startsWith("bearer ")) {
		return authHeader.slice(7).trim() || null;
	}
	return req.header("x-api-key")?.trim() || null;
}

function safeEqual(left: string, right: string): boolean {
	const l = Buffer.from(left);
	const r = Buffer.from(right);
	if (l.length !== r.length) return false;
	return timingSafeEqual(l, r);
}

router.use((req: Request, res: Response, next: NextFunction) => {
	if (!AUDIT_LOG_API_KEY) {
		console.error("[deploy-intents] AUDIT_LOG_API_KEY is missing; refusing request");
		return res.status(503).json({ success: false, error: "Deploy intents API is not configured" });
	}
	const provided = extractApiKey(req);
	if (!provided || !safeEqual(provided, AUDIT_LOG_API_KEY)) {
		return res.status(401).json({ success: false, error: "Unauthorized" });
	}
	next();
});

router.post("/", async (req: Request, res: Response) => {
	try {
		const { safeTxHash, chainId, artSenseTemplate, constructorArgsRaw } =
			req.body ?? {};

		// --- Validasyon ---
		if (!constructorArgsRaw || typeof constructorArgsRaw !== "object") {
			return res.status(400).json({
				success: false,
				error: "Missing or invalid constructorArgsRaw",
			});
		}

		if (!chainId || typeof chainId !== "number") {
			return res.status(400).json({
				success: false,
				error: "Missing or invalid chainId",
			});
		}

		const template = artSenseTemplate ?? "ArtSenseV3";

		// --- Kayıt ---
		const id = await createDeployIntent({
			chainId,
			artSenseTemplate: template,
			constructorArgsRaw: constructorArgsRaw as Record<string, unknown>,
			safeTxHash: safeTxHash ? String(safeTxHash).toLowerCase() : undefined,
			source: "form",
		});

		console.log(
			`[deploy-intents] ✅ Created DeployIntent ${id} (safe: ${safeTxHash ?? "none"})`,
		);

		return res.status(201).json({ success: true, id });
	} catch (err) {
		console.error("[deploy-intents] POST error:", err);
		return res.status(500).json({
			success: false,
			error: "Internal server error",
			message: err instanceof Error ? err.message : "Unknown error",
		});
	}
});

export default router;
