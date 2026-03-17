import type { NextRequest } from "next/server";

export const runtime = "nodejs";

const WORKER_API_URL =
	process.env.WORKER_API_URL ??
	process.env.NEXT_PUBLIC_API_URL ??
	"http://localhost:3000";
const AUDIT_LOG_API_KEY = process.env.AUDIT_LOG_API_KEY;

function getWorkerAuditLogUrl(id: string): string {
	return `${WORKER_API_URL.replace(/\/$/, "")}/api/audit-log/${encodeURIComponent(id)}`;
}

export async function PATCH(
	request: NextRequest,
	{ params }: { params: Promise<{ id: string }> },
): Promise<Response> {
	if (!AUDIT_LOG_API_KEY) {
		return Response.json(
			{
				success: false,
				error: "AUDIT_LOG_API_KEY is missing on dashboard server",
			},
			{ status: 500 },
		);
	}

	const headers = new Headers({
		"x-api-key": AUDIT_LOG_API_KEY,
		accept: request.headers.get("accept") ?? "application/json",
	});
	const contentType = request.headers.get("content-type");
	if (contentType) {
		headers.set("content-type", contentType);
	}

	const { id } = await params;
	const upstreamResponse = await fetch(getWorkerAuditLogUrl(id), {
		method: "PATCH",
		headers,
		body: await request.text(),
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
