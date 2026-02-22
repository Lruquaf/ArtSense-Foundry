/**
 * Contract adresini LatestDeployment.json'dan alır
 * ENV VAR KULLANMAZ - Sadece LatestDeployment.json tek kaynak
 */
import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export function getContractAddress(): `0x${string}` {
	// LatestDeployment.json'dan direkt oku
	// foundry/ klasörü root'ta (foundry/LatestDeployment.json)
	// Docker container içinde process.cwd() = /repo olmalı
	// Dev modda veya farklı durumlarda __dirname'den root'a çık
	
	let repoRoot = process.cwd();
	let deploymentPath = join(repoRoot, "foundry", "LatestDeployment.json");
	
	// Dosyayı bulamazsak, __dirname'den root'a çıkmayı dene
	try {
		readFileSync(deploymentPath, "utf-8");
	} catch {
		// Dosya bulunamadı, __dirname'den root'a çık
		// apps/worker/src/lib -> ../../../../ -> root
		// apps/worker/dist/lib -> ../../../../ -> root
		repoRoot = join(__dirname, "../../../../");
		deploymentPath = join(repoRoot, "foundry", "LatestDeployment.json");
	}
	
	try {
		const fileContent = readFileSync(deploymentPath, "utf-8");
		const deploymentJson = JSON.parse(fileContent);
		const address = deploymentJson?.networks?.sepolia?.ArtSenseV3?.address;
		
		if (address && typeof address === "string" && address.trim().length > 0) {
			const addr = address.trim();
			console.log(`[get-contract-address] ✅ Contract address from LatestDeployment.json: ${addr}`);
			return addr as `0x${string}`;
		}
		
		throw new Error(
			`ArtSenseV3 address not found in LatestDeployment.json structure.\n` +
			`  Path: ${deploymentPath}\n` +
			`  Check: deploymentJson.networks.sepolia.ArtSenseV3.address`
		);
	} catch (error) {
		if (error instanceof Error && error.message.includes("ArtSenseV3 address")) {
			throw error;
		}
		
		throw new Error(
			`Failed to read contract address from LatestDeployment.json!\n` +
			`  Path: ${deploymentPath}\n` +
			`  Error: ${error instanceof Error ? error.message : String(error)}\n` +
			`  Ensure LatestDeployment.json exists at ${deploymentPath}`
		);
	}
}
