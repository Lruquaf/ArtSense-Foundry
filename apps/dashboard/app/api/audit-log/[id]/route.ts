import type { NextRequest } from "next/server";

export const runtime = "nodejs";

const WORKER_API_URL =
	process.env.WORKER_API_URL ??
	process.env.NEXT_PUBLIC_API_URL ??
	"http://localhost:3000";

function getWorkerAuditLogUrl(id: string): string {
	return `${WORKER_API_URL.replace(/\/$/, "")}/api/audit-log/${encodeURIComponent(id)}`;
}

export async function PATCH(
	request: NextRequest,
	{ params }: { params: Promise<{ id: string }> },
): Promise<Response> {
	const token = request.cookies.get("auth-token")?.value;
	if (!token) {
		return Response.json(
			{ success: false, error: "Not authenticated" },
			{ status: 401 },
		);
	}

	const headers = new Headers({
		authorization: `Bearer ${token}`,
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
