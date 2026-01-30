#!/usr/bin/env node
/**
 * update-latest-deployment.js
 *
 * Reads Foundry broadcast outputs and compiled contract ABIs, then writes
 * LatestDeployment.json at repo root.
 *
 * Broadcast paths (from repo root):
 *   broadcast/DeployArtSenseV2Optimized.s.sol/<chainId>/run-latest.json
 *   broadcast/DeployUSDCMock.s.sol/<chainId>/run-latest.json
 *
 * ABI paths (after forge build):
 *   out/ArtSenseV2Optimized.sol/ArtSenseV2.json  -> .abi
 *   out/USDCMock.sol/USDCMock.json              -> .abi
 *
 * Output: LatestDeployment.json
 *   - networks: { sepolia, anvil, mainnet } -> { chainId, ArtSenseV2, USDCMock }
 *   - address / abi at top level for backward compat (first available network)
 */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

const CHAIN_TO_NET = {
  31337: "anvil",
  11155111: "sepolia",
  1: "mainnet",
};

const DEPLOY_ART = "DeployArtSenseV2Optimized.s.sol";
const DEPLOY_USDC = "DeployUSDCMock.s.sol";

function readJson(p) {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch (e) {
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

function collectNetwork(chainId) {
  const net = CHAIN_TO_NET[chainId];
  if (!net) return null;

  const broadcastDir = path.join(ROOT, "broadcast");
  const artPath = path.join(broadcastDir, DEPLOY_ART, String(chainId), "run-latest.json");
  const usdcPath = path.join(broadcastDir, DEPLOY_USDC, String(chainId), "run-latest.json");

  const artAddress = getCreateAddress(artPath, "ArtSenseV2");
  const usdcAddress = getCreateAddress(usdcPath, "USDCMock");

  if (!artAddress && !usdcAddress) return null;

  const outDir = path.join(ROOT, "out");
  const artAbi = getAbi(path.join(outDir, "ArtSenseV2Optimized.sol", "ArtSenseV2.json"));
  const usdcAbi = getAbi(path.join(outDir, "USDCMock.sol", "USDCMock.json"));

  return {
    chainId,
    ArtSenseV2: artAddress
      ? { address: artAddress, abi: artAbi || [] }
      : null,
    USDCMock: usdcAddress
      ? { address: usdcAddress, abi: usdcAbi || [] }
      : null,
  };
}

function main() {
  const networks = {};
  for (const chainId of [11155111, 31337, 1]) {
    const net = CHAIN_TO_NET[chainId];
    const data = collectNetwork(chainId);
    if (data) networks[net] = data;
  }

  // Backward compat: top-level address + abi from first available (prefer sepolia)
  let firstArt = null;
  let firstUsdc = null;
  for (const net of ["sepolia", "anvil", "mainnet"]) {
    const n = networks[net];
    if (!n) continue;
    if (!firstArt && n.ArtSenseV2) firstArt = n.ArtSenseV2;
    if (!firstUsdc && n.USDCMock) firstUsdc = n.USDCMock;
    if (firstArt && firstUsdc) break;
  }

  const out = {
    networks,
    address: {
      ArtSenseV2: firstArt ? firstArt.address : null,
      USDCMock: firstUsdc ? firstUsdc.address : null,
    },
    abi: {
      ArtSenseV2: firstArt ? firstArt.abi : [],
      USDCMock: firstUsdc ? firstUsdc.abi : [],
    },
  };

  const outPath = path.join(ROOT, "LatestDeployment.json");
  fs.writeFileSync(outPath, JSON.stringify(out, null, "\t"), "utf8");
  console.log("Wrote", outPath);
}

main();
