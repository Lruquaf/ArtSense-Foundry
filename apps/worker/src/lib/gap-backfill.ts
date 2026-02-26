/**
 * Gap Backfill - DB'deki son block ile güncel block arasındaki eksik event'leri doldurur (Adım 7).
 * fetchHistoricalEvents() multi-address kullandığı için tüm bilinen ArtSense kontratları otomatik kapsanır.
 * Webhook fail veya periyodik kontrolte tetiklenir.
 * performBackfillForNewContract: yeni kontrat için creation → current block backfill.
 */
import { createPublicClient, http } from "viem";
import { getBlockNumber } from "viem/actions";
import { sepolia } from "viem/chains";
import { getRpcUrl } from "./config.js";
import { fetchHistoricalEvents, fetchHistoricalEventsForAddress } from "./historical-events.js";
import { addBatchFromBackfill, prisma, setBackfillError, clearBackfillError, getSystemStatus, type ParsedEvent } from "@fragmented-art/db";
import { emitNewEvents } from "./sse-emitter.js";
import { createAlert } from "./alert.js";
import { checkEventAlert } from "./event-alerts.js";

/** Recovered kontrat backfill'leri arası bekleme (ms). Provider rate limit için. */
function getNewContractBackfillDelayMs(): number {
	const raw = process.env.BACKFILL_NEW_CONTRACT_DELAY_MS;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 0) return n;
	}
	return 300;
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
			const status = await getSystemStatus();
			await clearBackfillError();
			if (status.backfillLastErrorAt) {
				createAlert({
					type: "operational",
					severity: "low",
					code: "gap_backfill_recovered",
					message: "Gap Backfill iyileşti (gap yok, DB güncel)",
				}).catch((err) => console.error("[gap-backfill] Alert create error:", err));
			}
			return 0;
		}

		// Gap var, backfill yap
		const fromBlock = lastBlock + 1; // Son block'tan sonraki block'tan başla
		console.log(`[gap-backfill] 🔄 Filling gap: blocks ${fromBlock} to ${currentBlock}`);

		// Historical events fonksiyonunu kullanarak gap'i doldur (Factory'dan kaçırılmış ArtSenseCreated da recover edilir)
		const result = await fetchHistoricalEvents({
			fromBlock,
			toBlock: currentBlock,
		});
		const events = result.events;

		if (events.length === 0 && result.recoveredFromFactory.length === 0) {
			console.log("[gap-backfill] ℹ️  No events found in gap range");
			const status = await getSystemStatus();
			await clearBackfillError();
			if (status.backfillLastErrorAt) {
				createAlert({
					type: "operational",
					severity: "low",
					code: "gap_backfill_recovered",
					message: "Gap Backfill iyileşti (gap range'de event yok)",
				}).catch((err) => console.error("[gap-backfill] Alert create error:", err));
			}
			return 0;
		}

		let added = 0;
		if (events.length > 0) {
			added = await addBatchFromBackfill(events, {
				onInserted: (e: ParsedEvent) => {
					emitNewEvents([e]);
					checkEventAlert(e).catch((err) => console.error("[gap-backfill] Event alert error:", err));
				},
			});
		}

		// Gap sırasında recover edilen (kaçırılmış ArtSenseCreated) kontratlar için creation → current backfill
		// Her kontrat arasında delay ile provider rate limit'e takılmamaya çalışıyoruz
		const newContractDelayMs = getNewContractBackfillDelayMs();
		for (let i = 0; i < result.recoveredFromFactory.length; i++) {
			if (i > 0 && newContractDelayMs > 0) await delay(newContractDelayMs);
			const r = result.recoveredFromFactory[i];
			const backfillAdded = await performBackfillForNewContract(r.address, r.blockNumber);
			if (backfillAdded !== null) added += backfillAdded;
		}

		console.log(`[gap-backfill] ✅ Gap backfill complete: ${added} new events added (${events.length} in range${result.recoveredFromFactory.length > 0 ? `, ${result.recoveredFromFactory.length} recovered contracts` : ""})`);

		// Başarılı olduğunda hatayı temizle
		const status = await getSystemStatus();
		await clearBackfillError();
		if (status.backfillLastErrorAt) {
			createAlert({
				type: "operational",
				severity: "low",
				code: "gap_backfill_recovered",
				message: `Gap Backfill iyileşti: ${added} event eklendi`,
				metadata: { added, totalInRange: events.length, recoveredFromFactory: result.recoveredFromFactory.length },
			}).catch((err) => console.error("[gap-backfill] Alert create error:", err));
		}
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
		createAlert({
			type: "operational",
			severity: "medium",
			code: "gap_backfill_error",
			message: "Gap Backfill başarısız",
			metadata: { error: errorMessage },
		}).catch((err) => console.error("[gap-backfill] Alert create error:", err));
		return null;
	}
}

/**
 * Yeni eklenen bir ArtSense kontratı için creation block (dahil) → current block backfill yapar.
 * Creation block dahildir: constructorda da event yayımlanabileceği için fromBlock inclusive kullanılır.
 * Factory webhook'tan ArtSenseCreated işlendikten sonra çağrılır.
 * @param contractAddress - Yeni kontrat adresi (0x...)
 * @param fromBlock - Creation block numarası (ArtSenseCreated'ın blockNumber'ı; bu block dahil edilir)
 * @returns Eklenen event sayısı veya hata durumunda null
 */
export async function performBackfillForNewContract(
	contractAddress: string,
	fromBlock: number,
): Promise<number | null> {
	try {
		const client = createPublicClient({
			chain: sepolia,
			transport: http(getRpcUrl()),
		});
		const toBlock = Number(await getBlockNumber(client));
		if (fromBlock > toBlock) {
			console.log("[gap-backfill] New contract backfill: fromBlock > current, skip");
			return 0;
		}
		const addr = contractAddress.toLowerCase().startsWith("0x")
			? (contractAddress as `0x${string}`)
			: (`0x${contractAddress}` as `0x${string}`);
		// Creation block dahil: constructor event'leri de alınır (fromBlock inclusive)
		console.log(`[gap-backfill] New contract backfill: ${addr} blocks ${fromBlock} → ${toBlock} (creation block ${fromBlock} included)`);
		const events = await fetchHistoricalEventsForAddress(addr, { fromBlock, toBlock });
		if (events.length === 0) {
			console.log("[gap-backfill] New contract backfill: no events in range");
			return 0;
		}
		const added = await addBatchFromBackfill(events, {
			onInserted: (e: ParsedEvent) => {
				emitNewEvents([e]);
				checkEventAlert(e).catch((err) => console.error("[gap-backfill] Event alert error:", err));
			},
		});
		console.log(`[gap-backfill] New contract backfill complete: ${added} events added for ${addr}`);
		return added;
	} catch (error) {
		console.error("[gap-backfill] New contract backfill failed:", error);
		return null;
	}
}
