import { Router, type Request, type Response } from "express";
import { getKnownContractsList, resetVerifyJob } from "@fragmented-art/db";
import { getWorkerChain } from "../lib/config.js";

const router = Router();

/**
 * GET /api/known-contracts - Navbar / dropdown için bilinen ArtSense kontrat listesi (DB).
 * Yeni deploy'larda webhook veya sync ile otomatik güncellenir.
 *
 * PERF-007: Cache-Control header ile tarayıcı/proxy önbelleği etkinleştirildi.
 * - max-age=30: 30 saniye boyunca taze kabul edilir (kontrat listesi sık değişmez).
 * - stale-while-revalidate=60: Süresi dolduğunda arka planda yenileme yapılırken eski yanıt sunulur.
 * Factory webhook yeni kontrat eklediğinde worker iç cache'i invalidate eder;
 * tarayıcı cache'i max 30 saniye sonra kendiliğinden tazeler.
 */
router.get("/", async (_req: Request, res: Response) => {
	try {
		const list = await getKnownContractsList();
		// PERF-007: Tarayıcı + CDN önbellekleme (kontrat verisi genel, kullanıcıya özel değil)
		res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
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

/**
 * POST /api/known-contracts/:address/verify-reset
 * FAILED_PERMANENT dahil herhangi bir statüdeki VerifyJob'u PENDING'e sıfırlar.
 * Bytecode/template güncellemesi sonrası manual retry için kullanılır.
 *
 * Response: { reset: true, address } veya 404 (job bulunamadı)
 */
router.post("/:address/verify-reset", async (req: Request, res: Response) => {
	const { address } = req.params as { address: string };
	if (!address?.startsWith("0x")) {
		return res.status(400).json({ error: "Invalid address" });
	}

	try {
		const chainId = getWorkerChain().id;
		const count = await resetVerifyJob(chainId, address);

		if (count === 0) {
			return res.status(404).json({
				error: "VerifyJob not found",
				message: `No verify job for ${address} on chain ${chainId}`,
				timestamp: new Date().toISOString(),
			});
		}

		console.log(`[known-contracts] VerifyJob reset → PENDING: ${address} (chain ${chainId})`);
		return res.json({
			reset: true,
			address: address.toLowerCase(),
			chainId,
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[known-contracts] verify-reset error:", error);
		return res.status(500).json({
			error: "Failed to reset verify job",
			message: error instanceof Error ? error.message : "Unknown error",
			timestamp: new Date().toISOString(),
		});
	}
});

export default router;
