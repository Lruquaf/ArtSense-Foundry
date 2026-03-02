import "dotenv/config";
import { getArtSenseFactoryAddress } from "@fragmented-art/contracts";
import { startServer } from "./server.js";
import { performGapBackfill } from "./lib/gap-backfill.js";
import { syncKnownContractsFromFactory } from "./lib/sync-known-contracts.js";

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
import { acquireBackfillLock, releaseBackfillLock } from "./lib/backfill-lock.js";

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
	const envAddr = process.env.ART_SENSE_FACTORY_ADDRESS;
	if (envAddr) return envAddr;
	const fromDeployment = getArtSenseFactoryAddress("sepolia");
	return fromDeployment ?? "(not configured)";
}

const interval = Number(process.env.POLL_INTERVAL_MS ?? "15000");

/** 4.4: Worker düzgün çalışıyor bildirimi + Factory adresi */
async function tick() {
	const factoryAddr = getFactoryAddressForLog();
	console.log(`[worker] ✓ Running | Factory: ${factoryAddr}`);
}

async function main() {
	const factoryAddr = getFactoryAddressForLog();
	console.log(`[worker] starting. interval=${interval}ms | Factory: ${factoryAddr}`);

	// Start API server (webhook, events, backfill)
	await startServer();

	// 4.2C: Factory'dan KnownContract name/symbol senkronu (başlangıçta bir kez).
	// Factory ArtSenseCreated backfill otomatik çalışmaz; isteğe bağlı "Zincirden yükle" ile yapılır.
	(async () => {
		try {
			console.log("[worker] 📍 Startup: sync-known-contracts başlatılıyor...");
			await runSyncKnownContracts();
		} catch (e) {
			console.error("[worker] sync-known-contracts error", e);
			if (isNetworkError(e)) {
				console.log("[worker] 🔄 Network error – retrying sync in 30s...");
				await delay(30_000);
				try {
					await runSyncKnownContracts();
					console.log("[worker] ✅ Sync retry succeeded");
				} catch (e2) {
					console.error("[worker] sync retry error", e2);
				}
			}
		}
	})();

	// 4.4: Worker sağlık bildirimi (düzgün çalışıyor + Factory adresi)
	await tick();
	setInterval(() => {
		tick().catch((e) => console.error("[worker] tick error", e));
	}, interval);

	// Günlük gap backfill cron job
	// Her 24 saatte bir çalışır (günlük kontrol)
	const DAILY_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 saat
	const GAP_BACKFILL_INTERVAL_MS = process.env.GAP_BACKFILL_INTERVAL_MS
		? parseInt(process.env.GAP_BACKFILL_INTERVAL_MS, 10)
		: DAILY_INTERVAL_MS;

	console.log(`[worker] 📅 Gap backfill cron job scheduled: every ${GAP_BACKFILL_INTERVAL_MS / 1000 / 60} minutes`);

	// İlk çalıştırma: 1 dakika sonra (sadece gap backfill)
	setTimeout(() => {
		console.log("[worker] 🔄 Running initial gap backfill...");
		if (!acquireBackfillLock()) {
			console.log("[worker] ⏭️ Skipping initial backfill (another backfill in progress)");
			return;
		}
		performGapBackfill()
			.then((added) => {
				if (added !== null) {
					console.log(`[worker] ✅ Initial gap backfill complete: ${added} ArtSense events added`);
				}
			})
			.catch((e) => console.error("[worker] ❌ Initial backfill error", e))
			.finally(() => releaseBackfillLock());
	}, 60 * 1000); // 1 dakika

	// Periyodik çalıştırma (sadece gap backfill)
	setInterval(() => {
		console.log("[worker] 🔄 Running scheduled gap backfill...");
		if (!acquireBackfillLock()) {
			console.log("[worker] ⏭️ Skipping scheduled backfill (another backfill in progress)");
			return;
		}
		performGapBackfill()
			.then((added) => {
				if (added !== null) {
					console.log(`[worker] ✅ Scheduled gap backfill complete: ${added} events added`);
				}
			})
			.catch((e) => console.error("[worker] ❌ Scheduled backfill error", e))
			.finally(() => releaseBackfillLock());
	}, GAP_BACKFILL_INTERVAL_MS);
}

main().catch((e) => {
	console.error("[worker] fatal", e);
	process.exit(1);
});
