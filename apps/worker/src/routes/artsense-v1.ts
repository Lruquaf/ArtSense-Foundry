/**
 * ArtSenseV1 API route'ları.
 * Status/overview paneli ve event listesi için endpoint'ler sağlar.
 */
import { Router, type Request, type Response } from "express";
import { readArtSenseV1Status, clearArtSenseV1StatusCache } from "../lib/artsense-v1-reader.js";
import { getArtSenseV1Address } from "../lib/config.js";
import { getWorkerChain } from "../lib/config.js";

const router = Router();

/**
 * GET /api/artsense-v1/status
 * ArtSenseV1 kontratının on-chain durumunu döner.
 * Dashboard status/overview paneli bu endpoint'i kullanır.
 *
 * Query params:
 *   - refresh=true  → cache'i atlayarak direkt RPC'den okur
 *
 * Response: ArtSenseV1Status nesnesi
 */
router.get("/status", async (req: Request, res: Response) => {
	try {
		const v1Address = getArtSenseV1Address();
		if (!v1Address) {
			return res.status(503).json({
				error: "ArtSenseV1 not configured",
				message: "Set address and ABI in foundry/ArtSenseV1Deployment.json",
				timestamp: new Date().toISOString(),
			});
		}

		const forceRefresh = req.query.refresh === "true";
		const status = await readArtSenseV1Status(forceRefresh);

		return res.json({
			...status,
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[artsense-v1/status] ❌ Error:", error);
		return res.status(500).json({
			error: "Failed to read ArtSenseV1 status",
			message: error instanceof Error ? error.message : "Unknown error",
			timestamp: new Date().toISOString(),
		});
	}
});

/**
 * POST /api/artsense-v1/status/refresh
 * Status cache'ini temizler; bir sonraki GET /status isteği RPC'den taze veri çeker.
 * Dashboard'da "Yenile" düğmesi için kullanılabilir.
 */
router.post("/status/refresh", (_req: Request, res: Response) => {
	clearArtSenseV1StatusCache();
	return res.json({
		cleared: true,
		message: "ArtSenseV1 status cache cleared. Next GET /status will fetch fresh data.",
		timestamp: new Date().toISOString(),
	});
});

/**
 * GET /api/artsense-v1
 * Endpoint bilgisi ve konfigürasyon durumu.
 */
router.get("/", (_req: Request, res: Response) => {
	const v1Address = getArtSenseV1Address();
	const chain = getWorkerChain();

	return res.json({
		service: "ArtSenseV1",
		configured: !!v1Address,
		contractAddress: v1Address ?? null,
		chainId: chain.id,
		timestamp: new Date().toISOString(),
		endpoints: {
			status: "GET /api/artsense-v1/status",
			statusRefresh: "POST /api/artsense-v1/status/refresh",
			events: "GET /api/events?address=<v1_address>  (mevcut events API'si, adres filtresi ile)",
			eventStream: "GET /api/events/stream  (SSE — tüm yeni eventler, V1 dahil)",
			alerts: "GET /api/alerts  (V1 event alertleri dahil)",
		},
	});
});

export default router;
