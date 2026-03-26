/**
 * JWT Auth Utility – Dashboard (Next.js)
 *
 * Hem Middleware (Edge Runtime) hem de Route Handler (Node.js) ortamında çalışır.
 * Worker ile aynı JWT_SECRET paylaşılır → Dashboard ve Worker JWT'leri birbirini doğrulayabilir.
 */

import { jwtVerify, SignJWT, type JWTPayload } from "jose";
import { randomUUID } from "crypto";

// ─── Sabitler ────────────────────────────────────────────────────────────────

export const AUTH_COOKIE_NAME = "auth-token" as const;
export const JWT_EXPIRES_IN_SECONDS = 7 * 24 * 60 * 60; // 7 gün

// ─── Tipler ──────────────────────────────────────────────────────────────────

export interface AuthJwtPayload extends JWTPayload {
  /** Admin Ethereum adresi (lowercase 0x…) */
  sub: string;
  /** Admin gorunen adi (orn. "Yavuz - Signer 1") */
  label: string;
  /** Benzersiz token ID (revocation takibi için) */
  jti: string;
}

// ─── Secret ──────────────────────────────────────────────────────────────────

let _jwtSecretCache: Uint8Array | null = null;

export function getJwtSecret(): Uint8Array {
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

// ─── Token Oluşturma ─────────────────────────────────────────────────────────

/**
 * Yeni JWT oluşturur.
 * Sadece /api/auth/verify endpoint'inde çağrılır.
 */
export async function createJwt(params: {
  address: string;
  label: string;
}): Promise<string> {
  const secret = getJwtSecret();

  return new SignJWT({
    label: params.label,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(params.address.toLowerCase())
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime(`${JWT_EXPIRES_IN_SECONDS}s`)
    .sign(secret);
}

// ─── Token Doğrulama ─────────────────────────────────────────────────────────

/**
 * JWT'yi doğrular.
 * Middleware ve /api/auth/me route'unda kullanılır.
 *
 * @returns Geçerliyse payload; geçersiz/süresi dolmuşsa null
 */
export async function verifyJwt(token: string): Promise<AuthJwtPayload | null> {
  try {
    const secret = getJwtSecret();
    const { payload } = await jwtVerify(token, secret, {
      algorithms: ["HS256"],
    });

    if (!payload.sub || typeof payload.sub !== "string") return null;
    if (typeof (payload as AuthJwtPayload).label !== "string") return null;

    return payload as AuthJwtPayload;
  } catch {
    return null;
  }
}
