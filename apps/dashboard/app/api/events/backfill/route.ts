/**
 * POST: Kontrattan creation (deploy) anından itibaren tüm geçmiş eventleri
 * getLogs ile çekip eventStore'a ekler. Webhook'tan gelen canlı eventlerle
 * addBatchFromBackfill ile birleşir; duplicate'lar id ile elenir, sıra en yeni önce.
 */
import { NextResponse } from "next/server";
import {
	fetchHistoricalEvents,
	getDeploymentBlock,
} from "@/lib/historical-events";
import { eventStore } from "@/lib/events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
	try {
		const fromBlock = getDeploymentBlock();
		const events = await fetchHistoricalEvents({ fromBlock });
		const added = eventStore.addBatchFromBackfill(events);
		return NextResponse.json({
			success: true,
			added,
			total: events.length,
			fromBlock,
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[events/backfill] Error:", error);
		return NextResponse.json(
			{
				error: "Backfill failed",
				message: error instanceof Error ? error.message : "Unknown error",
			},
			{ status: 500 },
		);
	}
}
