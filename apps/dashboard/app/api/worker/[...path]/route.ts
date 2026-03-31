/**
 * BFF (Backend for Frontend) Proxy — Worker API Geçidi
 *
 * BUL-002 + BUL-010: Worker'ın events/alerts/known-contracts endpoint'leri artık
 * doğrudan tarayıcıdan erişilemiyor. Tüm istekler bu proxy üzerinden geçer.
 *
 * Güvenlik katmanları:
 *  1. Next.js middleware (middleware.ts): Her istek gelmeden JWT cookie'yi doğrular.
 *     Geçersiz/eksik token → 401 JSON (API) veya /login redirect (sayfa).
 *  2. Bu proxy: Cookie'den JWT'yi alır, Authorization: Bearer <token> olarak worker'a iletir.
 *  3. Worker jwtAuthMiddleware: Bearer token'ı yeniden doğrular + isActiveAdmin DB kontrolü.
 *
 * SSE Streaming:
 *  Path son segmenti "stream" ile bitiyorsa SSE modu aktif olur.
 *  upstream.body (ReadableStream) doğrudan yanıt olarak iletilir — buffer yok.
 *  request.signal ile istemci bağlantısını kestiğinde upstream fetch otomatik iptal edilir.
 *
 * Desteklenen metodlar: GET (read + SSE), POST (backfill, verify-reset), PATCH (alert read)
 *
 * NOT: Bu route yalnızca /api/worker/* path'lerini kapsar.
 *      Auth, audit-log, address-book, deploy-intents gibi rotaların kendi BFF proxy'leri var.
 */

import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WORKER_API_URL =
	process.env.WORKER_API_URL ??
	process.env.NEXT_PUBLIC_API_URL ??
	"http://localhost:3000";

const AUTH_COOKIE_NAME = "auth-token";

/** ECONNREFUSED spam'ini kes (SSE yeniden bağlanır ~30sn; worker yoksa log seli olur) */
let lastWorkerRefusedLogAt = 0;
const WORKER_REFUSED_LOG_COOLDOWN_MS = 60_000;

function errnoCode(err: unknown): string | undefined {
	if (!(err instanceof Error)) return undefined;
	const c = err.cause;
	if (c && typeof c === "object" && "code" in c) {
		return String((c as { code?: unknown }).code);
	}
	return undefined;
}

function isConnectionRefused(err: unknown): boolean {
	return errnoCode(err) === "ECONNREFUSED";
}

/**
 * Worker'a TCP kurulamadığında (kapalı / restart / henüz listen yok) kısa uyarı + cooldown.
 * Diğer hatalarda tam log.
 */
function logWorkerUpstreamFailure(kind: "SSE" | "REST", err: unknown): void {
	if (isConnectionRefused(err)) {
		const now = Date.now();
		if (now - lastWorkerRefusedLogAt < WORKER_REFUSED_LOG_COOLDOWN_MS) {
			return;
		}
		lastWorkerRefusedLogAt = now;
		console.warn(
			`[worker-proxy] ${kind}: worker unreachable (ECONNREFUSED) → ${WORKER_API_URL}. Is the worker container up and healthy?`,
		);
		return;
	}
	console.error(`[worker-proxy] ${kind} error:`, err);
}

function buildWorkerUrl(pathSegments: string[], search: string): string {
	const cleanBase = WORKER_API_URL.replace(/\/$/, "");
	const pathStr = pathSegments.join("/");
	return `${cleanBase}/api/${pathStr}${search}`;
}

function isSSEPath(pathSegments: string[]): boolean {
	return pathSegments[pathSegments.length - 1] === "stream";
}

async function proxy(
	request: NextRequest,
	pathSegments: string[],
): Promise<Response> {
	// Middleware zaten JWT imzasını doğruladı; burada token değerini alıp worker'a iletiyoruz.
	const token = request.cookies.get(AUTH_COOKIE_NAME)?.value;
	if (!token) {
		return Response.json({ error: "Not authenticated" }, { status: 401 });
	}

	const sseMode = isSSEPath(pathSegments);
	const workerUrl = buildWorkerUrl(pathSegments, request.nextUrl.search);

	const upstreamHeaders = new Headers({
		authorization: `Bearer ${token}`,
		accept: sseMode ? "text/event-stream" : (request.headers.get("accept") ?? "application/json"),
	});
	const contentType = request.headers.get("content-type");
	if (contentType && !sseMode) upstreamHeaders.set("content-type", contentType);

	// ─── SSE streaming ────────────────────────────────────────────────────────
	if (sseMode) {
		try {
			const upstream = await fetch(workerUrl, {
				method: "GET",
				headers: upstreamHeaders,
				// request.signal iptal edildiğinde (istemci bağlantıyı kapattığında)
				// upstream fetch de iptal edilir → worker SSE slot serbest kalır.
				signal: request.signal,
			});

			if (!upstream.ok || !upstream.body) {
				console.error(
					`[worker-proxy] SSE upstream error: ${upstream.status} ${workerUrl}`,
				);
				return Response.json(
					{ error: "SSE upstream unavailable", status: upstream.status },
					{ status: 502 },
				);
			}

			// upstream.body ReadableStream doğrudan yanıt olarak akıtılır — bellek baskısı yok.
			return new Response(upstream.body, {
				status: 200,
				headers: {
					"Content-Type": "text/event-stream",
					"Cache-Control": "no-cache, no-transform",
					"Connection": "keep-alive",
					"X-Accel-Buffering": "no",
				},
			});
		} catch (err) {
			if (err instanceof Error && err.name === "AbortError") {
				// İstemci SSE bağlantısını kurulmadan kapattı — sessizce sonlandır.
				return new Response(null, { status: 200 });
			}
			logWorkerUpstreamFailure("SSE", err);
			return Response.json({ error: "SSE proxy error" }, { status: 502 });
		}
	}

	// ─── Standart istek (REST) ────────────────────────────────────────────────
	const canHaveBody = !["GET", "HEAD"].includes(request.method);
	const body = canHaveBody ? await request.text() : undefined;

	let upstream: Response;
	try {
		upstream = await fetch(workerUrl, {
			method: request.method,
			headers: upstreamHeaders,
			body,
			cache: "no-store",
		});
	} catch (err) {
		logWorkerUpstreamFailure("REST", err);
		return Response.json({ error: "Worker unavailable" }, { status: 502 });
	}

	const responseHeaders = new Headers();
	const upstreamCt = upstream.headers.get("content-type");
	if (upstreamCt) responseHeaders.set("content-type", upstreamCt);
	// Cache-Control header'ını worker'dan geçir (örn. known-contracts max-age=30)
	const cacheControl = upstream.headers.get("cache-control");
	if (cacheControl) responseHeaders.set("cache-control", cacheControl);

	return new Response(await upstream.text(), {
		status: upstream.status,
		headers: responseHeaders,
	});
}

export async function GET(
	request: NextRequest,
	context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
	const { path } = await context.params;
	return proxy(request, path);
}

export async function POST(
	request: NextRequest,
	context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
	const { path } = await context.params;
	return proxy(request, path);
}

export async function PATCH(
	request: NextRequest,
	context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
	const { path } = await context.params;
	return proxy(request, path);
}
