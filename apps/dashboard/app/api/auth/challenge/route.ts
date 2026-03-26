/**
 * GET /api/auth/challenge?address=0x...
 *
 * EIP-4361 (SIWE) formatında imzalanacak mesajı üretir.
 * Nonce DB'ye kaydedilir; 5 dakika geçerli, tek kullanımlık.
 *
 * Response: { payload: SiwePayload }
 *
 * SiwePayload.message → kullanıcının cüzdanıyla imzalaması gereken tam SIWE string'i
 */

import type { NextRequest } from "next/server";
import { createSiweNonce } from "@fragmented-art/db/auth";

export const runtime = "nodejs";

const APP_URL =
  process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:5173";

/** domain: URL'den protokolsüz host (örn. "localhost:5173" veya "dashboard.artsense.xyz") */
function getDomain(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** EIP-4361 uyumlu SIWE mesajı oluşturur */
function buildSiweMessage(params: {
  domain: string;
  address: string;
  uri: string;
  chainId: number;
  nonce: string;
  issuedAt: string;
  expiresAt: string;
}): string {
  return [
    `${params.domain} wants you to sign in with your Ethereum account:`,
    params.address,
    "",
    "ArtSense Dashboard'a giriş yapıyorsunuz.",
    "",
    `URI: ${params.uri}`,
    `Version: 1`,
    `Chain ID: ${params.chainId}`,
    `Nonce: ${params.nonce}`,
    `Issued At: ${params.issuedAt}`,
    `Expiration Time: ${params.expiresAt}`,
  ].join("\n");
}

export async function GET(request: NextRequest): Promise<Response> {
  const { searchParams } = request.nextUrl;
  const address = searchParams.get("address")?.toLowerCase() ?? "";

  // Ethereum adres format kontrolü
  if (!/^0x[0-9a-f]{40}$/.test(address)) {
    return Response.json(
      { error: "Geçersiz Ethereum adresi (0x + 40 hex karakter bekleniyor)" },
      { status: 400 },
    );
  }

  try {
    const nonce = await createSiweNonce(address);

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 5 * 60 * 1000); // 5 dakika

    const domain = getDomain(APP_URL);
    const chainId =
      parseInt(process.env.NEXT_PUBLIC_SAFE_CHAIN_ID ?? process.env.NEXT_PUBLIC_CHAIN_ID ?? "11155111", 10);

    const message = buildSiweMessage({
      domain,
      address,
      uri: APP_URL,
      chainId,
      nonce,
      issuedAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
    });

    const payload = {
      domain,
      address,
      uri: APP_URL,
      chainId,
      nonce,
      issuedAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
      message,
    };

    return Response.json({ payload });
  } catch (err) {
    console.error("[auth/challenge] Error:", err);
    return Response.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
