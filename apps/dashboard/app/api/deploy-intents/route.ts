import type { NextRequest } from "next/server";

export const runtime = "nodejs";

const WORKER_API_URL =
	process.env.WORKER_API_URL ??
	process.env.NEXT_PUBLIC_API_URL ??
	"http://localhost:3000";

async function forwardRequest(request: NextRequest): Promise<Response> {
	const token = request.cookies.get("auth-token")?.value;
	if (!token) {
		return Response.json(
			{ success: false, error: "Not authenticated" },
			{ status: 401 },
		);
	}

	const upstreamUrl = `${WORKER_API_URL.replace(/\/$/, "")}/api/deploy-intents`;
	const headers = new Headers({
		authorization: `Bearer ${token}`,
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
