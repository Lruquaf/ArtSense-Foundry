/**
 * JWT utility – Worker tarafı
 *
 * Dashboard'dan gelen JWT'leri doğrular.
 * Dashboard ve Worker aynı JWT_SECRET'ı paylaşır (HS256).
 *
 * Kullanım:
 *   const payload = await verifyJwt(token);
 *   payload.sub  → admin Ethereum adresi (lowercase)
 *   payload.label → admin görünen adı
 */

import { jwtVerify, type JWTPayload } from "jose";

export interface AuthJwtPayload extends JWTPayload {
	/** Admin Ethereum adresi (lowercase 0x…) */
	sub: string;
	/** Admin görünen adı (örn. "Yavuz - Signer 1") */
	label: string;
	/** Benzersiz token ID (revocation takibi için) */
	jti: string;
}

let _jwtSecretCache: Uint8Array | null = null;

/**
 * JWT_SECRET env var'ından imzalama anahtarını döner.
 * İlk çağrıda validate eder; eksikse process'i durdurur.
 */
function getJwtSecret(): Uint8Array {
	if (_jwtSecretCache) return _jwtSecretCache;

	const secret = process.env.JWT_SECRET;
	if (!secret || secret.length < 32) {
		throw new Error(
			"[jwt] JWT_SECRET env var eksik veya çok kısa (min 32 karakter). " +
				"Üretmek için: openssl rand -hex 64",
		);
	}

	_jwtSecretCache = new TextEncoder().encode(secret);
	return _jwtSecretCache;
}

/**
 * Bearer token'ı doğrular ve payload'ı döner.
 * Geçersiz, süresi dolmuş veya bozuk JWT'lerde hata fırlatır.
 */
export async function verifyJwt(token: string): Promise<AuthJwtPayload> {
	const secret = getJwtSecret();
	const { payload } = await jwtVerify(token, secret, {
		algorithms: ["HS256"],
	});

	if (!payload.sub || typeof payload.sub !== "string") {
		throw new Error("[jwt] Geçersiz payload: sub (admin address) eksik");
	}
	if (typeof (payload as AuthJwtPayload).label !== "string") {
		throw new Error("[jwt] Geçersiz payload: label eksik");
	}

	return payload as AuthJwtPayload;
}
