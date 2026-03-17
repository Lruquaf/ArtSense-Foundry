import type { NextRequest } from "next/server";

export const runtime = "nodejs";

const WORKER_API_URL =
	process.env.WORKER_API_URL ??
	process.env.NEXT_PUBLIC_API_URL ??
	"http://localhost:3000";
const AUDIT_LOG_API_KEY = process.env.AUDIT_LOG_API_KEY;

function getWorkerAuditLogUrl(search: string): string {
	return `${WORKER_API_URL.replace(/\/$/, "")}/api/audit-log${search}`;
}

function missingKeyResponse(): Response {
	return Response.json(
		{
			success: false,
			error: "AUDIT_LOG_API_KEY is missing on dashboard server",
		},
		{ status: 500 },
	);
}

async function forwardAuditLogRequest(request: NextRequest): Promise<Response> {
	if (!AUDIT_LOG_API_KEY) {
		return missingKeyResponse();
	}

	const upstreamUrl = getWorkerAuditLogUrl(request.nextUrl.search);
	const headers = new Headers({
		"x-api-key": AUDIT_LOG_API_KEY,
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
