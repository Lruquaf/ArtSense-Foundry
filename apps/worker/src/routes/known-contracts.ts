import { Router, type Request, type Response } from "express";
import { getKnownContractsList } from "@fragmented-art/db";

const router = Router();

/**
 * GET /api/known-contracts - Navbar / dropdown için bilinen ArtSense kontrat listesi (DB).
 * Yeni deploy'larda webhook veya sync ile otomatik güncellenir.
 */
router.get("/", async (_req: Request, res: Response) => {
	try {
		const list = await getKnownContractsList();
		return res.json({
			contracts: list.map((c) => ({
				artsense: c.address,
				name: c.name ?? "",
				symbol: c.symbol ?? "",
				deployedAt: c.createdAt,
			})),
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[known-contracts] Error:", error);
		return res.status(500).json({
			error: "Failed to load known contracts",
			message: error instanceof Error ? error.message : "Unknown error",
			timestamp: new Date().toISOString(),
		});
	}
});

export default router;
