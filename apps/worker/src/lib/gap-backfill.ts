/**
 * Gap Backfill - DB'deki son block ile güncel block arasındaki eksik event'leri doldurur
 * Webhook başarısız olduğunda veya periyodik kontrol sırasında kullanılır
 */
import { createPublicClient, http } from "viem";
import { getBlockNumber } from "viem/actions";
import { sepolia } from "viem/chains";
import { getRpcUrl, getContractAddress } from "./config.js";
import { fetchHistoricalEvents } from "./historical-events.js";
import { addBatchFromBackfill, prisma, setBackfillError, clearBackfillError } from "@fragmented-art/db";
import { emitNewEvents } from "./sse-emitter.js";

/**
 * DB'deki en yüksek block numarasını bulur
 * @returns Son block numarası veya null (hiç event yoksa)
 */
export async function getLastBlockNumber(): Promise<number | null> {
	const lastEvent = await prisma.event.findFirst({
		orderBy: [{ blockNumber: "desc" }, { logIndex: "desc" }],
		select: { blockNumber: true },
	});

	return lastEvent ? Number(lastEvent.blockNumber) : null;
}

/**
 * Gap Backfill - DB'deki son block'tan güncel block'a kadar eksik event'leri çeker
 * @returns Başarılı olursa eklenen event sayısı, başarısız olursa null
 */
export async function performGapBackfill(): Promise<number | null> {
	try {
		console.log("[gap-backfill] 🔍 Starting gap backfill...");

		// DB'deki son block'u bul
		const lastBlock = await getLastBlockNumber();
		if (lastBlock === null) {
			console.log("[gap-backfill] ℹ️  No events in DB, skipping gap backfill (use historical backfill instead)");
			return 0;
		}

		// Güncel block'u al
		const client = createPublicClient({
			chain: sepolia,
			transport: http(getRpcUrl()),
		});

		const currentBlock = Number(await getBlockNumber(client));
		console.log(`[gap-backfill] 📊 Block range: ${lastBlock} → ${currentBlock}`);

		// Gap var mı kontrol et
		if (lastBlock >= currentBlock) {
			console.log("[gap-backfill] ✅ No gap detected, DB is up to date");
			await clearBackfillError();
			return 0;
		}

		// Gap var, backfill yap
		const fromBlock = lastBlock + 1; // Son block'tan sonraki block'tan başla
		console.log(`[gap-backfill] 🔄 Filling gap: blocks ${fromBlock} to ${currentBlock}`);

		// Historical events fonksiyonunu kullanarak gap'i doldur
		const events = await fetchHistoricalEvents({
			fromBlock,
			toBlock: currentBlock,
		});

		if (events.length === 0) {
			console.log("[gap-backfill] ℹ️  No events found in gap range");
			await clearBackfillError();
			return 0;
		}

		// Event'leri DB'ye ekle
		const added = await addBatchFromBackfill(events, {
			onInserted: (e) => emitNewEvents([e]),
		});
		console.log(`[gap-backfill] ✅ Gap backfill complete: ${added} new events added (${events.length} total)`);

		// Başarılı olduğunda hatayı temizle
		await clearBackfillError();
		return added;
	} catch (error) {
		console.error("[gap-backfill] ❌ Gap backfill failed:", error);
		const errorMessage = error instanceof Error 
			? `${error.message}${error.stack ? `\nStack: ${error.stack}` : ""}`
			: String(error);
		
		if (error instanceof Error) {
			console.error("[gap-backfill] Error message:", error.message);
			console.error("[gap-backfill] Error stack:", error.stack);
		}

		// Hatayı kaydet
		await setBackfillError(errorMessage);
		return null;
	}
}
