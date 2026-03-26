import "dotenv/config";
import { startServer } from "./server.js";
import { runBackfill, getBackfillStatus } from "./lib/backfill.js";
import { createAlert } from "./lib/alert.js";
import { syncKnownContractsFromFactory } from "./lib/sync-known-contracts.js";
import { acquireBackfillLock, releaseBackfillLock } from "./lib/backfill-lock.js";
import { startVerifyWorker } from "./lib/verify-worker.js";
import { getFactoryAddress } from "./lib/config.js";
import { cleanExpiredNonces, bootstrapInitialAdmin } from "@fragmented-art/db";

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

function isNetworkError(e: unknown): boolean {
	const msg = e instanceof Error ? e.message : String(e);
	const cause = e instanceof Error ? e.cause : null;
	const causeMsg = cause instanceof Error ? cause.message : String(cause ?? "");
	return (
		msg.includes("fetch failed") ||
		msg.includes("EAI_AGAIN") ||
		msg.includes("ECONNREFUSED") ||
		msg.includes("ENOTFOUND") ||
		causeMsg.includes("EAI_AGAIN") ||
		causeMsg.includes("fetch failed")
	);
}

async function runSyncKnownContracts(): Promise<void> {
	console.log("[worker] 🔄 sync-known-contracts (Factory'dan kontrat listesi)...");
	await syncKnownContractsFromFactory();
	console.log("[worker] ✅ sync-known-contracts tamamlandı");
}

const clientId = process.env.THIRDWEB_CLIENT_ID;
const alchemyKey = process.env.ALCHEMY_API_KEY;

if (!clientId) throw new Error("Missing THIRDWEB_CLIENT_ID");
if (!alchemyKey) throw new Error("Missing ALCHEMY_API_KEY");

// 4.4: Factory adresi (worker sağlık bildirimi için)
function getFactoryAddressForLog(): string {
	return getFactoryAddress() ?? "(not configured)";
}

const interval = Number(process.env.POLL_INTERVAL_MS ?? "30000");

/** 4.4: Worker düzgün çalışıyor bildirimi + Factory adresi + backfill durumu */
async function tick() {
	const factoryAddr = getFactoryAddressForLog();
	const bf = getBackfillStatus();
	let bfStr: string;
	if (bf.isRunning) {
		bfStr = "Backfill: running...";
	} else if (bf.lastRunAt && bf.lastRunSummary) {
		const ago = Math.round((Date.now() - new Date(bf.lastRunAt).getTime()) / 60000);
		bfStr = `Backfill: ${ago}m ago (${bf.lastRunSummary.processed} entities, ${bf.lastRunSummary.eventsAdded} events)`;
	} else {
		bfStr = "Backfill: never run";
	}
	console.log(`[worker] ✓ Running | Factory: ${factoryAddr} | ${bfStr}`);
}

async function main() {
	const factoryAddr = getFactoryAddressForLog();
	console.log(`[worker] starting. interval=${interval}ms | Factory: ${factoryAddr}`);

	// Auth bootstrap: Hiç admin yoksa INITIAL_ADMIN_ADDRESS'ten ilk admini ekle
	try {
		await bootstrapInitialAdmin();
	} catch (e) {
		console.error("[worker] bootstrap admin error:", e);
	}

	// Start API server (webhook, events, backfill)
	await startServer();

	// SIWE nonce temizleme cron – 10 dakikada bir süresi dolmuş kayıtları sil
	setInterval(() => {
		cleanExpiredNonces().catch((e) =>
			console.error("[worker] cleanExpiredNonces error:", e),
		);
	}, 10 * 60 * 1000);

	// 4.2C: Factory'dan KnownContract name/symbol senkronu (başlangıçta bir kez).
	// Gap backfill için sync tamamlanmalı; backfill sync sonrası çalışır.
	try {
		console.log("[worker] 📍 Startup: sync-known-contracts başlatılıyor...");
		await runSyncKnownContracts();
		console.log("[worker] ✅ sync-known-contracts tamamlandı");
	} catch (e) {
		console.error("[worker] sync-known-contracts error", e);
		// sync-known-contracts başlangıç hatası için operasyonel medium alert
		createAlert({
			type: "operational",
			severity: "medium",
			code: "sync_known_contracts_failed",
			message: "sync-known-contracts başlangıç senkronu başarısız",
			metadata: {
				stage: "initial",
				error: e instanceof Error ? e.message : String(e),
			},
		}).catch((err) => console.error("[worker] sync_known_contracts_failed alert error:", err));
		if (isNetworkError(e)) {
			console.log("[worker] 🔄 Network error – retrying sync in 30s...");
			await delay(30_000);
			try {
				await runSyncKnownContracts();
				console.log("[worker] ✅ Sync retry succeeded");
				// Başarılı retry için recovered alert
				createAlert({
					type: "operational",
					severity: "low",
					code: "sync_known_contracts_recovered",
					message: "sync-known-contracts network hatasından sonra toparlandı",
					metadata: {
						stage: "retry",
					},
				}).catch((err) =>
					console.error("[worker] sync_known_contracts_recovered alert error:", err),
				);
			} catch (e2) {
				console.error("[worker] sync retry error", e2);
				createAlert({
					type: "operational",
					severity: "medium",
					code: "sync_known_contracts_failed",
					message: "sync-known-contracts retry de başarısız oldu",
					metadata: {
						stage: "retry",
						error: e2 instanceof Error ? e2.message : String(e2),
					},
				}).catch((err) =>
					console.error("[worker] sync_known_contracts_failed(retry) alert error:", err),
				);
			}
		}
	}

	// 4.4: Worker sağlık bildirimi (düzgün çalışıyor + Factory adresi + backfill durumu)
	await tick();
	setInterval(() => {
		tick().catch((e) => console.error("[worker] tick error", e));
	}, interval);

	// Etherscan verify worker – her 60 saniyede bir pending job'ları işler
	const verifyIntervalMs = process.env.VERIFY_WORKER_INTERVAL_MS
		? parseInt(process.env.VERIFY_WORKER_INTERVAL_MS, 10)
		: 60_000;
	startVerifyWorker(verifyIntervalMs);

	// Birleşik backfill: startup + periyodik cron
	// BACKFILL_FULL_INTERVAL_MS: 24h (86400000) veya 12h (43200000)
	const FULL_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 saat
	const BACKFILL_FULL_INTERVAL_MS = process.env.BACKFILL_FULL_INTERVAL_MS
		? parseInt(process.env.BACKFILL_FULL_INTERVAL_MS, 10)
		: FULL_INTERVAL_MS;

	console.log(
		`[worker] 📅 Backfill cron scheduled: every ${BACKFILL_FULL_INTERVAL_MS / 1000 / 60} minutes`,
	);

	// Startup: sync tamamlandıktan sonra gap backfill (2 sn kısa delay)
	setTimeout(() => {
		console.log("[worker] 🔄 Running startup backfill...");
		if (!acquireBackfillLock()) {
			console.log("[worker] ⏭️ Skipping startup backfill (another backfill in progress)");
			return;
		}
		runBackfill({ trigger: "startup" })
			.then(({ processed, eventsAdded }) => {
				console.log(
					`[worker] ✅ Startup backfill complete: ${processed} entities, ${eventsAdded} events added`,
				);
			})
			.catch((e) => console.error("[worker] ❌ Startup backfill error", e))
			.finally(() => releaseBackfillLock());
	}, 2000); // 2 sn (sync zaten tamamlandı)

	// Periyodik tam toparlayıcı (12 veya 24 saatte bir)
	setInterval(() => {
		console.log("[worker] 🔄 Running scheduled backfill...");
		if (!acquireBackfillLock()) {
			console.log("[worker] ⏭️ Skipping scheduled backfill (another backfill in progress)");
			return;
		}
		runBackfill({ trigger: "cron" })
			.then(({ processed, eventsAdded }) => {
				console.log(
					`[worker] ✅ Scheduled backfill complete: ${processed} entities, ${eventsAdded} events added`,
				);
			})
			.catch((e) => console.error("[worker] ❌ Scheduled backfill error", e))
			.finally(() => releaseBackfillLock());
	}, BACKFILL_FULL_INTERVAL_MS);
}

main().catch((e) => {
	console.error("[worker] fatal", e);
	process.exit(1);
});
