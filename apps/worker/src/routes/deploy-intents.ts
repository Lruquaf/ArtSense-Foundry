/**
 * POST /api/deploy-intents
 *
 * factory/page.tsx Safe proposal oluşturulduğunda çağrılır.
 * Constructor args'ı (FactoryInitFormValues) kayıt altına alır;
 * ArtSenseCreated event'i geldiğinde VerifyJob bu kaydı kullanır.
 *
 * Aynı safeTxHash ile tekrar çağrılırsa (duplicate) sessizce 200 döner.
 *
 * Auth: jwtAuthMiddleware (server.ts'de bu router'dan önce uygulanır)
 */
import { Router, type Request, type Response } from "express";
import { createDeployIntent } from "@fragmented-art/db";

const router = Router();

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
