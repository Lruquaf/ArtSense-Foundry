import type { NextRequest } from "next/server";

export const runtime = "nodejs";

const WORKER_API_URL =
	process.env.WORKER_API_URL ??
	process.env.NEXT_PUBLIC_API_URL ??
	"http://localhost:3000";
const AUDIT_LOG_API_KEY = process.env.AUDIT_LOG_API_KEY;

async function forwardRequest(request: NextRequest): Promise<Response> {
	if (!AUDIT_LOG_API_KEY) {
		return Response.json(
			{ success: false, error: "AUDIT_LOG_API_KEY is missing on dashboard server" },
			{ status: 500 },
		);
	}

	const upstreamUrl = `${WORKER_API_URL.replace(/\/$/, "")}/api/deploy-intents`;
	const headers = new Headers({
		"x-api-key": AUDIT_LOG_API_KEY,
		"content-type": "application/json",
	});

	const body = await request.text();

	const upstreamResponse = await fetch(upstreamUrl, {
		method: "POST",
		headers,
		body,
		cache: "no-store",
	});

	const responseHeaders = new Headers();
	const ct = upstreamResponse.headers.get("content-type");
	if (ct) responseHeaders.set("content-type", ct);

	return new Response(await upstreamResponse.text(), {
		status: upstreamResponse.status,
		headers: responseHeaders,
	});
}

export async function POST(request: NextRequest): Promise<Response> {
	return forwardRequest(request);
}
