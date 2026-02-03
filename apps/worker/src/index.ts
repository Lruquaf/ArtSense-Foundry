import "dotenv/config";
import { createThirdwebClient, readContract } from "thirdweb";
import {
	getArtSenseV2Contract,
	ARTSENSE_V2_SEPOLIA_ADDRESS,
} from "@fragmented-art/contracts";
import { startServer } from "./server.js";

const clientId = process.env.THIRDWEB_CLIENT_ID;
const alchemyKey = process.env.ALCHEMY_API_KEY;

if (!clientId) throw new Error("Missing THIRDWEB_CLIENT_ID");
if (!alchemyKey) throw new Error("Missing ALCHEMY_API_KEY");

const client = createThirdwebClient({ clientId });

const address =
	(process.env.CONTRACT_ADDRESS as `0x${string}` | undefined) ??
	(ARTSENSE_V2_SEPOLIA_ADDRESS as `0x${string}`);

const contract = getArtSenseV2Contract({
	client,
	alchemyApiKey: alchemyKey,
	address,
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
}

main().catch((e) => {
	console.error("[worker] fatal", e);
	process.exit(1);
});
