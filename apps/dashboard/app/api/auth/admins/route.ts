/**
 * GET  /api/auth/admins  → Aktif admin listesi
 * POST /api/auth/admins  → Yeni admin ekle
 *
 * BFF Proxy: auth-token cookie'sini Bearer token olarak worker'a iletir.
 * Worker'daki /api/auth/admins endpoint'lerine yönlendirir.
 */

import type { NextRequest } from "next/server";
import { AUTH_COOKIE_NAME } from "@/lib/auth/jwt";

export const runtime = "nodejs";

const WORKER_API_URL =
  process.env.WORKER_API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  "http://localhost:3000";

function workerAdminsUrl(): string {
  return `${WORKER_API_URL.replace(/\/$/, "")}/api/auth/admins`;
}

async function proxy(request: NextRequest, method: string, body?: string): Promise<Response> {
  const token = request.cookies.get(AUTH_COOKIE_NAME)?.value;
  if (!token) {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }

  const headers = new Headers({
    authorization: `Bearer ${token}`,
    accept: "application/json",
  });
  if (body !== undefined) headers.set("content-type", "application/json");

  const upstream = await fetch(workerAdminsUrl(), {
    method,
    headers,
    body,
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

export async function GET(request: NextRequest): Promise<Response> {
  return proxy(request, "GET");
}

export async function POST(request: NextRequest): Promise<Response> {
  const body = await request.text();
  return proxy(request, "POST", body);
}
