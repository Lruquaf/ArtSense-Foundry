// Alchemy webhook endpoint
import { NextRequest, NextResponse } from "next/server";
import { processWebhook } from "@/lib/webhook";

// Disable body parsing limit for webhooks (Alchemy can send large payloads)
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET: Health check endpoint
 */
export async function GET() {
	return NextResponse.json({
		status: "ok",
		message: "Alchemy webhook endpoint is ready",
		timestamp: new Date().toISOString(),
	});
}

/**
 * POST: Receive Alchemy webhook events
 */
export async function POST(request: NextRequest) {
	console.log("[webhook] POST request received");
	try {
		// Get signing key from environment
		const signingKey = process.env.ALCHEMY_WEBHOOK_SIGNING_KEY;
		if (!signingKey) {
			console.error("[webhook] ALCHEMY_WEBHOOK_SIGNING_KEY not configured");
			return NextResponse.json(
				{ error: "Webhook signing key not configured" },
				{ status: 500 },
			);
		}

		// Get signature from header
		const signature = request.headers.get("x-alchemy-signature");
		if (!signature) {
			console.warn("[webhook] Missing x-alchemy-signature header");
			return NextResponse.json(
				{ error: "Missing signature header" },
				{ status: 401 },
			);
		}

		console.log("[webhook] Signature header present, reading body...");
		console.log(`[webhook] Signature: ${signature.substring(0, 20)}... (length: ${signature.length})`);

		// Read raw body (for signature verification)
		const body = await request.text();
		console.log(`[webhook] Body length: ${body.length} characters`);
		
		// Check if signing key is configured
		if (!signingKey || signingKey.length === 0) {
			console.error("[webhook] Signing key is empty or not configured");
			return NextResponse.json(
				{ error: "Webhook signing key not configured" },
				{ status: 500 },
			);
		}
		console.log(`[webhook] Signing key length: ${signingKey.length} characters`);

		// Process webhook
		const result = await processWebhook(body, signature, signingKey);

		if (!result.success) {
			console.error("[webhook] Processing failed:", result.error);
			return NextResponse.json(
				{ error: result.error || "Processing failed" },
				{ status: 400 },
			);
		}

		console.log(`[webhook] Successfully processed ${result.eventsProcessed} events`);

		// Success response (Alchemy expects 2xx status)
		return NextResponse.json({
			success: true,
			eventsProcessed: result.eventsProcessed,
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[webhook] Unexpected error:", error);
		return NextResponse.json(
			{
				error: "Internal server error",
				message: error instanceof Error ? error.message : "Unknown error",
			},
			{ status: 500 },
		);
	}
}
