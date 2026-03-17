import type { NextRequest } from "next/server";
import { SAFE_API_BASE_URL } from "@/lib/safe/config";

export const runtime = "nodejs";

const SAFE_API_KEY = process.env.SAFE_API_KEY;

function buildUpstreamUrl(pathSegments: string[], search: string): string {
	const normalizedPath = pathSegments.map((segment) => encodeURIComponent(segment)).join("/");
	return `${SAFE_API_BASE_URL}/${normalizedPath}${search}`;
}

async function proxySafeRequest(
	request: NextRequest,
	{ params }: { params: Promise<{ path: string[] }> },
): Promise<Response> {
	const resolvedParams = await params;
	const upstreamUrl = buildUpstreamUrl(resolvedParams.path ?? [], request.nextUrl.search);

	const headers = new Headers();
	const contentType = request.headers.get("content-type");
	const accept = request.headers.get("accept");
	if (contentType) headers.set("content-type", contentType);
	if (accept) headers.set("accept", accept);
	if (SAFE_API_KEY) headers.set("authorization", `Bearer ${SAFE_API_KEY}`);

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
	if (upstreamContentType) responseHeaders.set("content-type", upstreamContentType);

	return new Response(await upstreamResponse.text(), {
		status: upstreamResponse.status,
		headers: responseHeaders,
	});
}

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

export async function PUT(
	request: NextRequest,
	context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
	return proxySafeRequest(request, context);
}

export async function PATCH(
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
