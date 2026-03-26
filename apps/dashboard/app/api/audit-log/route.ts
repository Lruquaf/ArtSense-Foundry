import type { NextRequest } from "next/server";

export const runtime = "nodejs";

const WORKER_API_URL =
	process.env.WORKER_API_URL ??
	process.env.NEXT_PUBLIC_API_URL ??
	"http://localhost:3000";

function getWorkerAuditLogUrl(search: string): string {
	return `${WORKER_API_URL.replace(/\/$/, "")}/api/audit-log${search}`;
}

/** auth-token cookie'sini JWT Bearer token olarak worker'a iletir */
async function forwardAuditLogRequest(request: NextRequest): Promise<Response> {
	const token = request.cookies.get("auth-token")?.value;
	if (!token) {
		return Response.json(
			{ success: false, error: "Not authenticated" },
			{ status: 401 },
		);
	}

	const upstreamUrl = getWorkerAuditLogUrl(request.nextUrl.search);
	const headers = new Headers({
		authorization: `Bearer ${token}`,
		accept: request.headers.get("accept") ?? "application/json",
	});
	const contentType = request.headers.get("content-type");
	if (contentType) {
		headers.set("content-type", contentType);
	}

	const isBodyAllowed = request.method !== "GET" && request.method !== "HEAD";
	const body = isBodyAllowed ? await request.text() : undefined;

	const upstreamResponse = await fetch(upstreamUrl, {
		method: request.method,
		headers,
		body,
		cache: "no-store",
	});

	const responseHeaders = new Headers();
	const upstreamContentType = upstreamResponse.headers.get("content-type");
	if (upstreamContentType) {
		responseHeaders.set("content-type", upstreamContentType);
	}

	return new Response(await upstreamResponse.text(), {
		status: upstreamResponse.status,
		headers: responseHeaders,
	});
}

export async function GET(request: NextRequest): Promise<Response> {
	return forwardAuditLogRequest(request);
}

export async function POST(request: NextRequest): Promise<Response> {
	return forwardAuditLogRequest(request);
}
