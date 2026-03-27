/**
 * Safe Transaction Service BFF Proxy
 *
 * BUL-003: Güvenlik katmanları:
 *
 * 1. JWT Auth (defense-in-depth):
 *    - middleware.ts zaten JWT cookie'yi doğrular, korumasız istek buraya ulaşmaz.
 *    - Route handler ek olarak cookie varlığını kontrol eder.
 *
 * 2. HTTP Metod + Path Whitelist:
 *    - GET:    Herhangi bir geçerli tx-service/* okuma işlemi.
 *    - POST:   Yalnızca multisig-transactions/* veya messages/* mutation'ları.
 *              (proposal oluşturma, imza/onay ekleme)
 *    - DELETE: Yalnızca belirli bir multisig-transaction'ın silinmesi.
 *              Sadece Safe'in proposer'ı silebilir — Safe API bu kontrolü zorlar.
 *    - PUT / PATCH: Kullanılmıyor → 405 döner.
 *
 * 3. Path Validation:
 *    - İlk segment "tx-service" olmalı.
 *    - Traversal pattern'ları (.., .) reddedilir.
 *    - POST ve DELETE için metoda özgü path pattern'ı zorunlu.
 *
 * 4. Rate Limiting (gerçek sliding window, process-level):
 *    - Method'a göre farklı limitler: GET 120/dk, POST 30/dk, DELETE 10/dk.
 *    - Her istek önceki 60 saniyelik penceredeki gerçek istek sayısını sayar.
 *      (Sabit pencerede burst saldırısını önler.)
 *    - Admin başına rate limit (x-admin-address header).
 *    - Sınır: Process-local. Restart'ta sayaçlar sıfırlanır; küçük admin takımı
 *      için kabul edilebilir. Multi-instance prod → Redis limiter gerekir.
 *
 * 5. Error Isolation:
 *    - Upstream hataları log'lanır; istemciye sızdırılmaz.
 */

import type { NextRequest } from "next/server";
import { SAFE_API_BASE_URL } from "@/lib/safe/config";

export const runtime = "nodejs";

const SAFE_API_KEY = process.env.SAFE_API_KEY;
const AUTH_COOKIE_NAME = "auth-token";

// ─── Metod whitelist ──────────────────────────────────────────────────────────
const ALLOWED_METHODS = new Set(["GET", "POST", "DELETE"]);

// ─── Rate limiting (gerçek sliding window, process-level) ─────────────────────
// Method'a göre farklı limitler: okuma serbestçe, mutasyonlar kısıtlı.
const RATE_LIMITS: Record<string, { max: number; windowMs: number }> = {
	GET:    { max: 120, windowMs: 60_000 },   // 2/sn okuma
	POST:   { max: 30,  windowMs: 60_000 },   // proposal + imza ekleme
	DELETE: { max: 10,  windowMs: 60_000 },   // yalnızca öneri silme
};
const RATE_LIMIT_FALLBACK = { max: 20, windowMs: 60_000 };

// Her admin adresi için son 60 saniyedeki istek timestamp'leri
const requestLog = new Map<string, number[]>();

function checkRateLimit(adminAddress: string, method: string): boolean {
	const config = RATE_LIMITS[method] ?? RATE_LIMIT_FALLBACK;
	const now = Date.now();
	const windowStart = now - config.windowMs;
	const key = adminAddress.toLowerCase();

	// Gerçek sliding window: yalnızca aktif penceredeki timestamp'ler sayılır.
	// Bu sayede bir pencerenin sonunda + bir sonrasının başında burst ataklarını önler.
	const all = requestLog.get(key) ?? [];
	const recent = all.filter((t) => t > windowStart);

	if (recent.length >= config.max) {
		requestLog.set(key, recent); // süresi dolmuş girişleri temizle
		return false;
	}

	recent.push(now);
	requestLog.set(key, recent);
	return true;
}

// ─── Path validation ──────────────────────────────────────────────────────────

// Ethereum address: 0x + 40 hex
const ETH_ADDR = "0x[0-9a-fA-F]{40}";
// Safe TX hash: 0x + 64 hex
const TX_HASH  = "0x[0-9a-fA-F]{64}";

// POST: proposal oluşturma, imza/onay ekleme
// DELETE: belirli bir pending tx'i silme (proposer kontrolü Safe API tarafından yapılır)
//
// TX_SERVICE_URL = /api/safe-tx-service/tx-service/{chainShortName}/api
// SafeApiKit bu base URL'e API path'i ekler; proxy'ye ulaşan path formatları:
//
//   Propose / Reject:  tx-service/{chain}/api/v{n}/safes/{addr}/multisig-transactions/
//   Messages:          tx-service/{chain}/api/v{n}/safes/{addr}/messages/
//   Sign (confirm):    tx-service/{chain}/api/v{n}/multisig-transactions/{txHash}/confirmations/
//   Delete:            tx-service/{chain}/api/v{n}/multisig-transactions/{txHash}/
const MUTATION_PATH_PATTERNS: Record<string, RegExp> = {
	POST: new RegExp(
		`^tx-service/[a-zA-Z0-9]+/api/v\\d+/` +
		`(safes/${ETH_ADDR}/(multisig-transactions|messages)` +
		`|multisig-transactions/${TX_HASH}/confirmations)`,
	),
	DELETE: new RegExp(
		`^tx-service/[a-zA-Z0-9]+/api/v\\d+/multisig-transactions/${TX_HASH}/?$`,
	),
};

function isAllowedPath(segments: string[]): boolean {
	if (!segments.length || segments[0] !== "tx-service") return false;
	return !segments.some(
		(seg) => seg === ".." || seg === "." || seg.includes("/") || seg.includes("\\"),
	);
}

function isAllowedPathForMethod(method: string, segments: string[]): boolean {
	const pattern = MUTATION_PATH_PATTERNS[method];
	if (!pattern) return true; // GET: path pattern kısıtlaması yok
	return pattern.test(segments.join("/"));
}

function buildUpstreamUrl(segments: string[], search: string): string {
	const path = segments.map((s) => encodeURIComponent(s)).join("/");
	return `${SAFE_API_BASE_URL}/${path}${search}`;
}

// ─── Proxy çekirdeği ──────────────────────────────────────────────────────────
async function proxySafeRequest(
	request: NextRequest,
	context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
	// 1. JWT varlık kontrolü (defense-in-depth — middleware.ts zaten doğruladı)
	const token = request.cookies.get(AUTH_COOKIE_NAME)?.value;
	if (!token) {
		return Response.json({ error: "Authentication required" }, { status: 401 });
	}

	// 2. HTTP metod whitelist
	if (!ALLOWED_METHODS.has(request.method)) {
		return Response.json(
			{ error: `Method ${request.method} is not permitted on this proxy` },
			{ status: 405, headers: { Allow: "GET, POST, DELETE" } },
		);
	}

	const { path: segments = [] } = await context.params;

	// 3. Genel path validation (traversal koruması + tx-service prefix)
	if (!isAllowedPath(segments)) {
		return Response.json({ error: "Invalid or disallowed proxy path" }, { status: 400 });
	}

	// 4. Metoda özgü path pattern kontrolü (POST + DELETE kısıtlı)
	if (!isAllowedPathForMethod(request.method, segments)) {
		return Response.json(
			{ error: `Path not permitted for ${request.method} on this proxy` },
			{ status: 403 },
		);
	}

	// 5. Rate limiting — middleware'in eklediği x-admin-address header'ını kullan
	const adminAddress = request.headers.get("x-admin-address") ?? "unknown";
	if (!checkRateLimit(adminAddress, request.method)) {
		return Response.json(
			{ error: "Rate limit exceeded. Please slow down." },
			{ status: 429, headers: { "Retry-After": "60" } },
		);
	}

	// 6. Upstream proxy
	const upstreamUrl = buildUpstreamUrl(segments, request.nextUrl.search);

	const headers = new Headers();
	const contentType = request.headers.get("content-type");
	const accept = request.headers.get("accept");
	if (contentType) headers.set("content-type", contentType);
	if (accept) headers.set("accept", accept);
	if (SAFE_API_KEY) headers.set("authorization", `Bearer ${SAFE_API_KEY}`);

	const isBodyAllowed = request.method !== "GET" && request.method !== "HEAD";
	const body = isBodyAllowed ? await request.text() : undefined;

	let upstreamResponse: Response;
	try {
		upstreamResponse = await fetch(upstreamUrl, {
			method: request.method,
			headers,
			body,
			cache: "no-store",
		});
	} catch (err) {
		console.error("[safe-tx-proxy] Upstream fetch error:", err);
		return Response.json({ error: "Safe Transaction Service unavailable" }, { status: 502 });
	}

	const responseHeaders = new Headers();
	const upstreamCt = upstreamResponse.headers.get("content-type");
	if (upstreamCt) responseHeaders.set("content-type", upstreamCt);

	return new Response(await upstreamResponse.text(), {
		status: upstreamResponse.status,
		headers: responseHeaders,
	});
}

// ─── Route handlers ───────────────────────────────────────────────────────────
// PUT ve PATCH kasıtlı olarak export edilmiyor → Next.js 405 döner.

export async function GET(
	request: NextRequest,
	context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
	return proxySafeRequest(request, context);
}

export async function POST(
	request: NextRequest,
	context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
	return proxySafeRequest(request, context);
}

export async function DELETE(
	request: NextRequest,
	context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
	return proxySafeRequest(request, context);
}
