import type { NextRequest } from "next/server";
import { AUTH_COOKIE_NAME } from "@/lib/auth/jwt";

export const runtime = "nodejs";

const WORKER_API_URL =
  process.env.WORKER_API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  "http://localhost:3000";

function workerStatusUrl(forceRefresh: boolean): string {
  const base = WORKER_API_URL.replace(/\/$/, "");
  return `${base}/api/artsense-v1/status${forceRefresh ? "?refresh=true" : ""}`;
}

export async function GET(request: NextRequest): Promise<Response> {
  const token = request.cookies.get(AUTH_COOKIE_NAME)?.value;
  if (!token) {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }

  const forceRefresh = request.nextUrl.searchParams.get("refresh") === "true";
  const upstream = await fetch(workerStatusUrl(forceRefresh), {
    method: "GET",
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/json",
    },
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
