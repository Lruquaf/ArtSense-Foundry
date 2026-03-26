import type { NextRequest } from "next/server";

export const runtime = "nodejs";

const WORKER_API_URL =
	process.env.WORKER_API_URL ??
	process.env.NEXT_PUBLIC_API_URL ??
	"http://localhost:3000";

function workerUrl(id: string): string {
	return `${WORKER_API_URL.replace(/\/$/, "")}/api/address-book/${encodeURIComponent(id)}`;
}

async function proxy(
	request: NextRequest,
	method: string,
	id: string,
	body?: string,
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
		accept: "application/json",
	});
	if (body !== undefined) headers.set("content-type", "application/json");

	const upstream = await fetch(workerUrl(id), {
		method,
		headers,
		body,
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

export async function PATCH(
	request: NextRequest,
	{ params }: { params: Promise<{ id: string }> },
): Promise<Response> {
	const { id } = await params;
	const body = await request.text();
	return proxy(request, "PATCH", id, body);
}

export async function DELETE(
	request: NextRequest,
	{ params }: { params: Promise<{ id: string }> },
): Promise<Response> {
	const { id } = await params;
	return proxy(request, "DELETE", id);
}
