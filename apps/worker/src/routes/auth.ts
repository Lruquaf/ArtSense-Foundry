/**
 * Admin Yönetim API – Worker
 *
 * GET    /api/auth/admins          → Aktif admin listesi
 * POST   /api/auth/admins          → Yeni admin ekle
 * DELETE /api/auth/admins/:address → Admin deaktive et
 *
 * Tüm endpoint'ler jwtAuthMiddleware ile korunur (server.ts'de uygulanır).
 */

import { Router, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import {
	getActiveAdmins,
	addAdminWallet,
	deactivateAdminWallet,
	getActiveAdminCount,
	getAdminByAddress,
} from "@fragmented-art/db";
import type { AuthenticatedRequest } from "../middleware/auth.js";

const router = Router();

/** Ethereum adres format doğrulama (0x + 40 hex karakter) */
function isValidEthAddress(addr: string): boolean {
	return /^0x[0-9a-fA-F]{40}$/.test(addr);
}

const rateLimiter = rateLimit({
	windowMs: 60 * 1000,
	max: 60,
	message: { error: "Too many requests, please try again later." },
	standardHeaders: true,
	legacyHeaders: false,
});

router.use(rateLimiter);

// ─── GET /api/auth/admins ────────────────────────────────────────────────────

router.get("/admins", async (_req: Request, res: Response) => {
	try {
		const admins = await getActiveAdmins();
		return res.json({
			success: true,
			admins: admins.map((a) => ({
				id: a.id,
				address: a.address,
				label: a.label,
				addedBy: a.addedBy,
				createdAt: a.createdAt,
			})),
			total: admins.length,
		});
	} catch (err) {
		console.error("[auth] GET /admins error:", err);
		return res.status(500).json({ error: "Internal server error" });
	}
});

// ─── POST /api/auth/admins ───────────────────────────────────────────────────

router.post("/admins", async (req: Request, res: Response) => {
	try {
		const authedReq = req as AuthenticatedRequest;
		const { address, label } = req.body ?? {};

		if (!address || !label) {
			return res.status(400).json({ error: "address ve label zorunludur" });
		}

		if (!isValidEthAddress(address)) {
			return res.status(400).json({
				error: "Geçersiz Ethereum adresi (0x + 40 hex karakter bekleniyor)",
			});
		}

		if (typeof label !== "string" || label.trim().length === 0 || label.trim().length > 100) {
			return res.status(400).json({ error: "label 1–100 karakter arasında olmalıdır" });
		}

		// Zaten aktif mi?
		const existing = await getAdminByAddress(address);
		if (existing?.isActive) {
			return res.status(409).json({ error: "Bu adres zaten aktif bir admin" });
		}

		const admin = await addAdminWallet(
			address,
			label.trim(),
			authedReq.adminAddress,
		);

		console.log(
			`[auth] ✅ Admin eklendi: ${admin.address} (${admin.label}) – ekleyen: ${authedReq.adminAddress}`,
		);

		return res.status(201).json({
			success: true,
			admin: {
				id: admin.id,
				address: admin.address,
				label: admin.label,
				addedBy: admin.addedBy,
				createdAt: admin.createdAt,
			},
		});
	} catch (err) {
		console.error("[auth] POST /admins error:", err);
		return res.status(500).json({ error: "Internal server error" });
	}
});

// ─── DELETE /api/auth/admins/:address ────────────────────────────────────────

router.delete("/admins/:address", async (req: Request, res: Response) => {
	try {
		const authedReq = req as AuthenticatedRequest;
		const { address } = req.params as { address: string };

		if (!address || !isValidEthAddress(address)) {
			return res.status(400).json({ error: "Geçersiz Ethereum adresi" });
		}

		const targetAddress = address.toLowerCase();

		// Kendini kaldırmaya çalışıyor mu?
		if (targetAddress === authedReq.adminAddress.toLowerCase()) {
			return res.status(400).json({ error: "Kendinizi admin listesinden kaldıramazsınız" });
		}

		// Son aktif admin mı?
		const activeCount = await getActiveAdminCount();
		if (activeCount <= 1) {
			return res.status(400).json({
				error: "En az 1 aktif admin zorunludur. Son admini kaldıramazsınız.",
			});
		}

		// Admin var mı ve aktif mi?
		const existing = await getAdminByAddress(targetAddress);
		if (!existing || !existing.isActive) {
			return res.status(404).json({ error: "Aktif admin bulunamadı" });
		}

		await deactivateAdminWallet(targetAddress, authedReq.adminAddress);

		console.log(
			`[auth] ✅ Admin deaktive edildi: ${targetAddress} – işlem yapan: ${authedReq.adminAddress}`,
		);

		return res.json({ success: true, address: targetAddress });
	} catch (err) {
		console.error("[auth] DELETE /admins error:", err);
		return res.status(500).json({ error: "Internal server error" });
	}
});

export default router;
