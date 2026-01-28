// Event feed API endpoint
import { NextRequest, NextResponse } from "next/server";
import { eventStore, type EventType } from "@/lib/events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET: Retrieve events with optional filtering
 * Query params:
 * - type: Filter by event type
 * - address: Filter by contract address
 * - limit: Limit number of results (default: 50)
 */
export async function GET(request: NextRequest) {
	try {
		const searchParams = request.nextUrl.searchParams;
		const type = searchParams.get("type") as EventType | null;
		const address = searchParams.get("address");
		const limit = parseInt(searchParams.get("limit") || "50", 10);

		let events = eventStore.getAll();

		// Apply filters
		if (type) {
			events = events.filter((e) => e.type === type);
		}

		if (address) {
			events = events.filter(
				(e) => e.contractAddress.toLowerCase() === address.toLowerCase(),
			);
		}

		// Limit results
		const limited = events.slice(0, Math.min(limit, 1000));

		return NextResponse.json({
			events: limited,
			total: events.length,
			returned: limited.length,
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[events] API error:", error);
		return NextResponse.json(
			{
				error: "Internal server error",
				message: error instanceof Error ? error.message : "Unknown error",
			},
			{ status: 500 },
		);
	}
}
