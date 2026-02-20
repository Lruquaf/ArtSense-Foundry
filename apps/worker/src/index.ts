import "dotenv/config";
import { createThirdwebClient, readContract } from "thirdweb";
import { getArtSenseV3Contract } from "@fragmented-art/contracts";
import { startServer } from "./server.js";
import { performGapBackfill } from "./lib/gap-backfill.js";
import { getContractAddress } from "./lib/get-contract-address.js";
import { SubgraphPoller } from "./lib/subgraph-poller.js";

const clientId = process.env.THIRDWEB_CLIENT_ID;
const alchemyKey = process.env.ALCHEMY_API_KEY;

if (!clientId) throw new Error("Missing THIRDWEB_CLIENT_ID");
if (!alchemyKey) throw new Error("Missing ALCHEMY_API_KEY");

const client = createThirdwebClient({ clientId });

// Kontrat adresini al - GÜVENİLİR YÖNTEM (runtime'da LatestDeployment.json'dan direkt okur)
const contractAddress = getContractAddress();

const contract = getArtSenseV3Contract({
	client,
	alchemyApiKey: alchemyKey,
	address: contractAddress,
});

const interval = Number(process.env.POLL_INTERVAL_MS ?? "15000");

async function tick() {
	const totalSupply = await readContract({
		contract,
		method: "function totalSupply() view returns (uint256)",
		params: [],
	});
	const saleEnabled = await readContract({
		contract,
		method: "function saleEnabled() view returns (bool)",
		params: [],
	});
	const dueDate = await readContract({
		contract,
		method: "function dueDate() view returns (uint256)",
		params: [],
	});
	console.log(
		`[worker] totalSupply=${totalSupply.toString()} saleEnabled=${saleEnabled} dueDate=${dueDate.toString()}`,
	);
}

async function main() {
	console.log(`[worker] starting. interval=${interval}ms contract=${contract.address}`);

	// Start API server (webhook, events, backfill)
	await startServer();

	// Optional: background polling (contract state)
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

	// İlk çalıştırma: 1 dakika sonra (server başladıktan sonra)
	setTimeout(() => {
		console.log("[worker] 🔄 Running initial gap backfill check...");
		performGapBackfill()
			.then((added) => {
				if (added !== null) {
					console.log(`[worker] ✅ Initial gap backfill complete: ${added} events added`);
				}
			})
			.catch((e) => console.error("[worker] ❌ Initial gap backfill error", e));
	}, 60 * 1000); // 1 dakika

	// Periyodik çalıştırma
	setInterval(() => {
		console.log("[worker] 🔄 Running scheduled gap backfill check...");
		performGapBackfill()
			.then((added) => {
				if (added !== null) {
					console.log(`[worker] ✅ Scheduled gap backfill complete: ${added} events added`);
				}
			})
			.catch((e) => console.error("[worker] ❌ Scheduled gap backfill error", e));
	}, GAP_BACKFILL_INTERVAL_MS);

	// Subgraph poller (eğer SUBGRAPH_URL varsa)
	const subgraphUrl = process.env.SUBGRAPH_URL;
	if (subgraphUrl) {
		console.log("[worker] 🚀 Starting subgraph-based event processor...");
		
		const poller = new SubgraphPoller({
			subgraphUrl,
			pollIntervalMs: Number(process.env.SUBGRAPH_POLL_INTERVAL_MS ?? "5000"), // 5 saniye
			batchSize: Number(process.env.SUBGRAPH_BATCH_SIZE ?? "1000"),
			apiKey: process.env.SUBGRAPH_API_KEY,
		});

		await poller.initialize();
		poller.start();

		// Graceful shutdown
		process.on("SIGTERM", () => {
			console.log("[worker] SIGTERM received, stopping subgraph poller...");
			poller.stop();
		});

		process.on("SIGINT", () => {
			console.log("[worker] SIGINT received, stopping subgraph poller...");
			poller.stop();
		});
	} else {
		console.log("[worker] ⚠️  SUBGRAPH_URL not set, subgraph poller disabled");
	}
}

main().catch((e) => {
	console.error("[worker] fatal", e);
	process.exit(1);
});
