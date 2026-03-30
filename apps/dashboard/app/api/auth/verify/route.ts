/**
 * POST /api/auth/verify
 * Body: { payload: SiwePayload, signature: string }
 *
 * 1. İmzayı doğrular (viem verifyMessage)
 * 2. Nonce'u tüketir (DB – tek kullanım garantisi)
 * 3. Aktif admin kontrolü (DB)
 * 4. JWT oluşturur + httpOnly cookie set eder
 *
 * Response: { address, label }
 */

import { NextResponse, type NextRequest } from "next/server";
import { verifyMessage } from "viem";
import { consumeSiweNonce, getAdminByAddress } from "@fragmented-art/db/auth";
import { createJwt, AUTH_COOKIE_NAME, JWT_EXPIRES_IN_SECONDS } from "@/lib/auth/jwt";

export const runtime = "nodejs";

interface SiwePayload {
  domain: string;
  address: string;
  uri: string;
  chainId: number;
  nonce: string;
  issuedAt: string;
  expiresAt: string;
  message: string;
}

const APP_URL =
  process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:5173";

function getDomain(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export async function POST(request: NextRequest): Promise<Response> {
  let body: { payload?: SiwePayload; signature?: string };

  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Geçersiz JSON gövdesi" }, { status: 400 });
  }

  const { payload, signature } = body;

  if (!payload || !signature) {
    return Response.json(
      { error: "payload ve signature zorunludur" },
      { status: 400 },
    );
  }

  const address = payload.address?.toLowerCase() ?? "";

  // ── 1. Temel alan doğrulama ──────────────────────────────────────────────
  if (!/^0x[0-9a-f]{40}$/.test(address)) {
    return Response.json({ error: "Geçersiz Ethereum adresi" }, { status: 400 });
  }
  if (!payload.nonce || !payload.message) {
    return Response.json({ error: "Eksik payload alanları" }, { status: 400 });
  }

  // ── 2. Domain eşleşme kontrolü ─────────────────────────────────────────
  const expectedDomain = getDomain(APP_URL);
  if (payload.domain !== expectedDomain) {
    return Response.json(
      { error: `Domain uyuşmazlığı: beklenen ${expectedDomain}` },
      { status: 400 },
    );
  }

  // ── 3. Mesaj sona erme kontrolü ─────────────────────────────────────────
  if (payload.expiresAt && new Date(payload.expiresAt) < new Date()) {
    return Response.json({ error: "SIWE mesajının süresi dolmuş" }, { status: 401 });
  }

  // ── 4. İmza doğrulama (viem) ────────────────────────────────────────────
  let signatureValid = false;
  try {
    signatureValid = await verifyMessage({
      address: address as `0x${string}`,
      message: payload.message,
      signature: signature as `0x${string}`,
    });
  } catch {
    return Response.json({ error: "İmza doğrulaması başarısız" }, { status: 401 });
  }

  if (!signatureValid) {
    return Response.json({ error: "Geçersiz imza" }, { status: 401 });
  }

  // ── 5 & 6. Nonce tüketme + Admin kontrolü — paralel DB sorguları ─────────
  const [nonceConsumed, admin] = await Promise.all([
    consumeSiweNonce(address, payload.nonce),
    getAdminByAddress(address),
  ]);

  if (!nonceConsumed) {
    return Response.json(
      { error: "Geçersiz veya süresi dolmuş nonce" },
      { status: 401 },
    );
  }

  if (!admin || !admin.isActive) {
    return Response.json(
      { error: "Bu adres yönetici listesinde değil" },
      { status: 401 },
    );
  }

  // ── 7. JWT oluştur ─────────────────────────────────────────────────────
  const token = await createJwt({ address, label: admin.label });

  console.log(`[auth/verify] ✅ Giriş: ${address} (${admin.label})`);

  // ── 8. httpOnly cookie set (NextResponse.cookies ile güvenli set) ──────
  // Secure flag kararı env override ile deterministik tutulur.
  // AUTH_COOKIE_SECURE=true/false verilirse doğrudan onu kullanır.
  // Override yoksa yalnızca NEXT_PUBLIC_APP_URL https ise secure=true olur.
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
  const secureOverride = process.env.AUTH_COOKIE_SECURE?.trim().toLowerCase();
  const isSecure =
    secureOverride === "true"
      ? true
      : secureOverride === "false"
        ? false
        : appUrl.startsWith("https://");
  const res = NextResponse.json({ address, label: admin.label });
  res.cookies.set(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    maxAge: JWT_EXPIRES_IN_SECONDS,
    path: "/",
    sameSite: "lax",
    secure: isSecure,
  });

  return res;
}
