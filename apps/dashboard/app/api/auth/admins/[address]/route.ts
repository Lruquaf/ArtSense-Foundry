/**
 * DELETE /api/auth/admins/[address]  → Admin deaktive et
 *
 * BFF Proxy: auth-token cookie'sini Bearer token olarak worker'a iletir.
 */

import type { NextRequest } from "next/server";
import { AUTH_COOKIE_NAME } from "@/lib/auth/jwt";

export const runtime = "nodejs";

const WORKER_API_URL =
  process.env.WORKER_API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  "http://localhost:3000";

function workerAdminUrl(address: string): string {
  return `${WORKER_API_URL.replace(/\/$/, "")}/api/auth/admins/${encodeURIComponent(address)}`;
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ address: string }> },
): Promise<Response> {
  const token = request.cookies.get(AUTH_COOKIE_NAME)?.value;
  if (!token) {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }

  const { address } = await params;

  const headers = new Headers({
    authorization: `Bearer ${token}`,
    accept: "application/json",
  });

  const upstream = await fetch(workerAdminUrl(address), {
    method: "DELETE",
    headers,
    cache: "no-store",
  });

  const responseHeaders = new Headers();
  const ct = upstream.headers.get("content-type");
  if (ct) responseHeaders.set("content-type", ct);

  return new Response(await upstream.text(), {
    status: upstream.status,
    headers: responseHeaders,
  });
}
