/**
 * GET /api/auth/me
 *
 * Mevcut oturumun admin bilgisini döner.
 * Navigation ve useAuth hook'u bu endpoint'i kullanır.
 *
 * Response: { address, label, exp }
 * Response 401: { error: "Not authenticated" } (oturum yoksa veya süresi dolmuşsa)
 */

import type { NextRequest } from "next/server";
import { verifyJwt, AUTH_COOKIE_NAME } from "@/lib/auth/jwt";
import { isActiveAdmin } from "@fragmented-art/db/auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<Response> {
  const token = request.cookies.get(AUTH_COOKIE_NAME)?.value;

  if (!token) {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }

  const payload = await verifyJwt(token);
  if (!payload) {
    return Response.json({ error: "Invalid or expired session" }, { status: 401 });
  }

  // Revocation kontrolü: DB'de hâlâ aktif mi?
  const active = await isActiveAdmin(payload.sub);
  if (!active) {
    // Cookie'yi de temizle
    const headers = new Headers();
    headers.set(
      "Set-Cookie",
      `${AUTH_COOKIE_NAME}=; HttpOnly; Max-Age=0; Path=/; SameSite=Lax`,
    );
    return new Response(
      JSON.stringify({ error: "Admin access revoked" }),
      { status: 401, headers },
    );
  }

  return Response.json({
    address: payload.sub,
    label: payload.label,
    exp: payload.exp,
  });
}
