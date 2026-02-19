#!/usr/bin/env node
/**
 * update-latest-deployment.js (V3, factory-aware)
 *
 * Writes LatestDeployment.json with ONLY:
 *   { networks: { sepolia, anvil, mainnet } }
 *
 * For ArtSenseV3 address:
 *   - If factory exists, queries factory.count() and getByIndex(count-1) via RPC
 *   - Fallback: tries CREATE address from DeployArtSenseV3 broadcast (if you still have it)
 */

const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const ROOT = path.resolve(__dirname, "..");

const CHAIN_TO_NET = {
	31337: "anvil",
	11155111: "sepolia",
	1: "mainnet",
};

// ---------- CONFIG ----------
const DEPLOY_ART = "DeployArtSenseV3.s.sol";
const DEPLOY_FACTORY = "DeployArtSenseFactory.s.sol";
const DEPLOY_USDC = "DeployUSDCMock.s.sol";

const ART_CONTRACT_NAME = "ArtSenseV3";
const FACTORY_CONTRACT_NAME = "ArtSenseFactory";
const USDC_CONTRACT_NAME = "USDCMock";

const ART_OUT_JSON = ["ArtSenseV3.sol", "ArtSenseV3.json"];
const FACTORY_OUT_JSON = ["ArtSenseFactory.sol", "ArtSenseFactory.json"];
const USDC_OUT_JSON = ["USDCMock.sol", "USDCMock.json"];

// If you want RPC reading per network, provide URLs via env:
// ANVIL_RPC_URL, SEPOLIA_RPC_URL, MAINNET_RPC_URL
const RPC_ENV_BY_NET = {
	anvil: "ANVIL_RPC_URL",
	sepolia: "SEPOLIA_RPC_URL",
	mainnet: "MAINNET_RPC_URL",
};

// Minimal ABI for factory state reads
const FACTORY_VIEW_ABI = [
	"function count() view returns (uint256)",
	"function getByIndex(uint256 i) view returns (tuple(address artsense,string name,string symbol,uint64 deployedAt))",
];
// ---------------------------

function readJson(p) {
	try {
		return JSON.parse(fs.readFileSync(p, "utf8"));
	} catch {
		return null;
	}
}

function getCreateAddress(broadcastPath, contractName) {
	const data = readJson(broadcastPath);
	if (!data || !Array.isArray(data.transactions)) return null;
	const createTx = data.transactions.find(
		(t) => t.transactionType === "CREATE" && t.contractName === contractName
	);
	return createTx ? createTx.contractAddress : null;
}

function getAbi(outPath) {
	const data = readJson(outPath);
	if (!data || !data.abi) return null;
	return data.abi;
}

async function isContract(provider, addr) {
	if (!addr || addr === ethers.ZeroAddress) return false;
	const code = await provider.getCode(addr);
	return code && code !== "0x";
}

async function getLatestArtSenseFromFactory(provider, factoryAddress) {
	const factory = new ethers.Contract(
		factoryAddress,
		FACTORY_VIEW_ABI,
		provider
	);
	const c = await factory.count();
	if (c === 0n) return null;
	const last = await factory.getByIndex(c - 1n);
	return last?.artsense || null;
}

function getRpcUrlForNet(net) {
	const k = RPC_ENV_BY_NET[net];
	if (!k) return null;
	return process.env[k] || null;
}

async function collectNetwork(chainId) {
	const net = CHAIN_TO_NET[chainId];
	if (!net) return null;

	const broadcastDir = path.join(ROOT, "broadcast");
	const outDir = path.join(ROOT, "out");

	const artDeployPath = path.join(
		broadcastDir,
		DEPLOY_ART,
		String(chainId),
		"run-latest.json"
	);
	const factoryPath = path.join(
		broadcastDir,
		DEPLOY_FACTORY,
		String(chainId),
		"run-latest.json"
	);
	const usdcPath = path.join(
		broadcastDir,
		DEPLOY_USDC,
		String(chainId),
		"run-latest.json"
	);

	const factoryAddress = getCreateAddress(factoryPath, FACTORY_CONTRACT_NAME);
	const usdcAddress = getCreateAddress(usdcPath, USDC_CONTRACT_NAME);

	const artAbi = getAbi(path.join(outDir, ...ART_OUT_JSON)) || [];
	const factoryAbi = getAbi(path.join(outDir, ...FACTORY_OUT_JSON)) || [];
	const usdcAbi = getAbi(path.join(outDir, ...USDC_OUT_JSON)) || [];

	// Try to resolve ArtSenseV3 address:
	// 1) from factory onchain state (best)
	// 2) fallback to broadcast CREATE (direct deploy)
	let artAddress = null;

	const rpcUrl = getRpcUrlForNet(net);
	if (rpcUrl && factoryAddress) {
		const provider = new ethers.JsonRpcProvider(rpcUrl);
		if (await isContract(provider, factoryAddress)) {
			const fromFactory = await getLatestArtSenseFromFactory(
				provider,
				factoryAddress
			);
			if (fromFactory && (await isContract(provider, fromFactory))) {
				artAddress = fromFactory;
			}
		}
	}

	if (!artAddress) {
		// fallback: direct deploy create tx (if you have such a script)
		artAddress = getCreateAddress(artDeployPath, ART_CONTRACT_NAME);
	}

	// If nothing found, skip
	if (!artAddress && !factoryAddress && !usdcAddress) return null;

	return {
		chainId,
		ArtSenseV3: artAddress ? { address: artAddress, abi: artAbi } : null,
		ArtSenseFactory: factoryAddress
			? { address: factoryAddress, abi: factoryAbi }
			: null,
		USDCMock: usdcAddress ? { address: usdcAddress, abi: usdcAbi } : null,
	};
}

async function main() {
	const networks = {};

	for (const chainId of [11155111, 31337, 1]) {
		const net = CHAIN_TO_NET[chainId];
		const data = await collectNetwork(chainId);
		if (data) networks[net] = data;
	}

	const out = { networks };

	const outPath = path.join(ROOT, "LatestDeployment.json");
	fs.writeFileSync(outPath, JSON.stringify(out, null, "\t"), "utf8");
	console.log("Wrote", outPath);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
