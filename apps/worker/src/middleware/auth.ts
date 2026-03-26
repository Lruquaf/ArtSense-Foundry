/**
 * JWT Auth Middleware – Worker (Express)
 *
 * Her korumalı route'ta:
 *  1. Authorization: Bearer <token> header'ını okur
 *  2. JWT imzasını doğrular (HS256, JWT_SECRET)
 *  3. DB'de isActiveAdmin() kontrolü yapar (anında revocation desteği)
 *  4. req üzerine adminAddress + adminLabel ekler
 *
 * Webhook endpoint'lerine UYGULANMAZ – bunlar Alchemy HMAC ile korunur.
 */

import type { NextFunction, Request, Response } from "express";
import { verifyJwt } from "../lib/jwt.js";
import { isActiveAdmin } from "@fragmented-art/db";

/** JWT ile kimliği doğrulanmış request'e eklenen alanlar */
export interface AuthenticatedRequest extends Request {
	adminAddress: string;
	adminLabel: string;
}

/**
 * Express middleware – JWT doğrulama + aktif admin kontrolü.
 * Başarısızsa 401 döner ve chain'i durdurur.
 */
export async function jwtAuthMiddleware(
	req: Request,
	res: Response,
	next: NextFunction,
): Promise<void> {
	const authHeader = req.headers.authorization;

	if (!authHeader?.startsWith("Bearer ")) {
		res.status(401).json({ error: "Authentication required" });
		return;
	}

	const token = authHeader.slice(7).trim();
	if (!token) {
		res.status(401).json({ error: "Authentication required" });
		return;
	}

	try {
		const payload = await verifyJwt(token);
		const address = payload.sub.toLowerCase();

		// Her istekte DB kontrolü → admin kaldırıldığında anında erişim kesilir
		const active = await isActiveAdmin(address);
		if (!active) {
			res.status(401).json({ error: "Admin access revoked" });
			return;
		}

		// Request context'e admin bilgisini ekle
		const authedReq = req as AuthenticatedRequest;
		authedReq.adminAddress = address;
		authedReq.adminLabel = payload.label;

		next();
	} catch (err) {
		// JWT geçersiz veya süresi dolmuş
		const message =
			err instanceof Error && err.message.includes("[jwt]")
				? err.message
				: "Invalid or expired token";
		res.status(401).json({ error: message });
	}
}
