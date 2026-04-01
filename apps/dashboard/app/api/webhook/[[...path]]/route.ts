/**
 * Alchemy webhook passthrough — Worker’a JWT olmadan iletir.
 *
 * Reverse proxy’de /api/webhook → worker ayrımı yoksa (ör. tek backend: dashboard),
 * dış dünya bu path’e HTTPS ile gelir; burada WORKER_API_URL üzerinden container içi
 * worker’a ham gövde + imza başlıkları ile forward edilir (HMAC doğrulaması bozulmaz).
 *
 * Dev: docker-compose.dev.yaml içindeki ngrok varsayılan olarak doğrudan worker:3000’e
 * gider; bu proxy’yi test etmek için ngrok’u dashboard’a yönlendirebilir veya prod URL kullanılır.
 */

import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WORKER_BASE =
	process.env.WORKER_API_URL ??
	process.env.NEXT_PUBLIC_API_URL ??
	"http://localhost:3000";

/** Alchemy ve worker’ın beklediği başlıklar — Cookie/Authorization iletilmez */
function buildUpstreamHeaders(request: NextRequest): Headers {
	const h = new Headers();
	const ct = request.headers.get("content-type");
	if (ct) h.set("content-type", ct);
	const sig = request.headers.get("x-alchemy-signature");
	if (sig) h.set("x-alchemy-signature", sig);
	const accept = request.headers.get("accept");
	if (accept) h.set("accept", accept);
	return h;
}

function buildWorkerWebhookUrl(
	segments: string[] | undefined,
	search: string,
): string {
	const base = WORKER_BASE.replace(/\/$/, "");
	const pathPart = segments?.length ? segments.join("/") : "";
	const path = pathPart ? `/api/webhook/${pathPart}` : "/api/webhook";
	return `${base}${path}${search}`;
}

async function proxy(
	request: NextRequest,
	path: string[] | undefined,
): Promise<Response> {
	const workerUrl = buildWorkerWebhookUrl(path, request.nextUrl.search);
	const headers = buildUpstreamHeaders(request);
	const method = request.method;
	const canHaveBody = !["GET", "HEAD", "OPTIONS"].includes(method);
	const body = canHaveBody ? await request.text() : undefined;

	let upstream: Response;
	try {
		upstream = await fetch(workerUrl, {
			method,
			headers,
			body,
			cache: "no-store",
			signal: request.signal,
		});
	} catch (err) {
		console.error("[webhook-proxy] upstream unreachable:", workerUrl, err);
		return Response.json({ error: "Worker unavailable" }, { status: 502 });
	}

	const out = new Headers();
	const upstreamCt = upstream.headers.get("content-type");
	if (upstreamCt) out.set("content-type", upstreamCt);

	return new Response(await upstream.text(), {
		status: upstream.status,
		headers: out,
	});
}

export async function GET(
	request: NextRequest,
	context: { params: Promise<{ path?: string[] }> },
): Promise<Response> {
	const { path } = await context.params;
	return proxy(request, path);
}

export async function POST(
	request: NextRequest,
	context: { params: Promise<{ path?: string[] }> },
): Promise<Response> {
	const { path } = await context.params;
	return proxy(request, path);
}

export async function OPTIONS(
	request: NextRequest,
	context: { params: Promise<{ path?: string[] }> },
): Promise<Response> {
	const { path } = await context.params;
	return proxy(request, path);
}
