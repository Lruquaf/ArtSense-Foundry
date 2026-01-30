#!/usr/bin/env node
/**
 * Broadcast çıktılarından LatestDeployment.json günceller.
 * Sepolia ve Mainnet (ve varsa Anvil) için ayrı alanlar; her ağda ArtSenseV2 ve USDCMock adres + ABI.
 *
 * Kullanım: foundry/ dizininden:
 *   node scripts/update-latest-deployment.js
 * veya: make update-latest-deployment
 *
 * Gerekli: forge build yapılmış olmalı (out/ içinde artifact'lar), deploy sonrası broadcast/ içinde run-latest.json.
 */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

const CHAIN_IDS = {
  sepolia: 11155111,
  mainnet: 1,
  anvil: 31337,
};

const DEPLOY_SCRIPTS = {
  ArtSenseV2: {
    broadcastDir: "DeployArtSenseV2Optimized.s.sol",
    contractName: "ArtSenseV2",
    artifactPath: "out/ArtSenseV2Optimized.sol/ArtSenseV2.json",
  },
  USDCMock: {
    broadcastDir: "DeployUSDCMock.s.sol",
    contractName: "USDCMock",
    artifactPath: "out/USDCMock.sol/USDCMock.json",
  },
};

function getCreateAddress(broadcastPath) {
  if (!fs.existsSync(broadcastPath)) return null;
  const raw = fs.readFileSync(broadcastPath, "utf8");
  const data = JSON.parse(raw);
  const createTx = (data.transactions || []).find(
    (t) => t.transactionType === "CREATE" && t.contractAddress
  );
  return createTx ? createTx.contractAddress : null;
}

function getAbi(artifactPath) {
  const fullPath = path.join(ROOT, artifactPath);
  if (!fs.existsSync(fullPath)) return null;
  const raw = fs.readFileSync(fullPath, "utf8");
  const artifact = JSON.parse(raw);
  return artifact.abi || null;
}

function main() {
  const abis = {};
  for (const [key, config] of Object.entries(DEPLOY_SCRIPTS)) {
    abis[key] = getAbi(config.artifactPath);
    if (!abis[key]) console.warn(`[update-latest-deployment] ABI not found: ${config.artifactPath}`);
  }

  const output = {};

  for (const [networkName, chainId] of Object.entries(CHAIN_IDS)) {
    const chainIdStr = String(chainId);
    const contracts = {};

    for (const [contractKey, config] of Object.entries(DEPLOY_SCRIPTS)) {
      const runLatestPath = path.join(
        ROOT,
        "broadcast",
        config.broadcastDir,
        chainIdStr,
        "run-latest.json"
      );
      const address = getCreateAddress(runLatestPath);
      if (address && abis[contractKey]) {
        contracts[contractKey] = { address, abi: abis[contractKey] };
      } else {
        contracts[contractKey] = null;
      }
    }

    output[networkName] = {
      chainId,
      ...contracts,
    };
  }

  const outPath = path.join(ROOT, "LatestDeployment.json");
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2), "utf8");
  console.log("[update-latest-deployment] Written:", outPath);
}

main();
