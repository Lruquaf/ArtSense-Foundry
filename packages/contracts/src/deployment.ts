// packages/contracts/src/deployment.ts
/**
 * LatestDeployment.json'dan contract adres ve ABI bilgilerini okur.
 * Tek kaynak olarak LatestDeployment.json kullanılır.
 */
import deploymentJson from "../../../foundry/LatestDeployment.json" with { type: "json" };

export type NetworkName = "sepolia" | "mainnet" | "anvil";

export interface ContractDeployment {
	address: string;
	abi: readonly unknown[];
}

export interface NetworkDeployment {
	chainId: number;
	ArtSenseV3: ContractDeployment | null;
	ArtSenseFactory?: ContractDeployment | null;
	USDCMock?: ContractDeployment | null;
}

export interface DeploymentConfig {
	networks: {
		[K in NetworkName]?: NetworkDeployment;
	};
}

const deployment = deploymentJson as DeploymentConfig;

/**
 * Belirtilen network için ArtSenseV3 deployment bilgilerini döner.
 * @param network - Network adı (sepolia, mainnet, anvil)
 * @returns Contract deployment bilgileri veya null
 */
export function getArtSenseV3Deployment(
	network: NetworkName = "sepolia",
): ContractDeployment | null {
	const networkData = deployment.networks[network];
	if (!networkData) {
		console.warn(`[deployment] Network ${network} not found in LatestDeployment.json`);
		return null;
	}

	const contract = networkData.ArtSenseV3;
	if (!contract) {
		console.warn(
			`[deployment] ArtSenseV3 not found for network ${network} in LatestDeployment.json`,
		);
		return null;
	}

	return {
		address: contract.address,
		abi: contract.abi,
	};
}

/**
 * Belirtilen network için chain ID'yi döner.
 */
export function getChainId(network: NetworkName = "sepolia"): number | null {
	const networkData = deployment.networks[network];
	return networkData?.chainId ?? null;
}

/**
 * Belirtilen network için ArtSenseV3 adresini döner.
 */
export function getArtSenseV3Address(
	network: NetworkName = "sepolia",
): `0x${string}` | null {
	const deployment = getArtSenseV3Deployment(network);
	if (!deployment) return null;
	return deployment.address as `0x${string}`;
}

/**
 * Belirtilen network için ArtSenseV3 ABI'sini döner.
 */
export function getArtSenseV3ABI(network: NetworkName = "sepolia"): readonly unknown[] | null {
	const deployment = getArtSenseV3Deployment(network);
	if (!deployment) return null;
	return deployment.abi;
}

/**
 * Belirtilen network için ArtSenseFactory deployment bilgilerini döner.
 * Kontrat listesi (getAllArtSense) için Factory kullanılır.
 */
export function getArtSenseFactoryDeployment(
	network: NetworkName = "sepolia",
): ContractDeployment | null {
	const networkData = deployment.networks[network];
	if (!networkData?.ArtSenseFactory) return null;
	return {
		address: networkData.ArtSenseFactory.address,
		abi: networkData.ArtSenseFactory.abi,
	};
}

/**
 * Belirtilen network için ArtSenseFactory adresini döner.
 */
export function getArtSenseFactoryAddress(
	network: NetworkName = "sepolia",
): `0x${string}` | null {
	const d = getArtSenseFactoryDeployment(network);
	if (!d) return null;
	return d.address as `0x${string}`;
}

/**
 * Belirtilen network için ArtSenseFactory ABI'sini döner.
 * Factory webhook handler'da ArtSenseCreated event'ini decode etmek için kullanılır.
 * Kaynak: LatestDeployment.json (getArtSenseV3ABI ile aynı yapı).
 *
 * @example
 * import { getArtSenseFactoryABI } from "@fragmented-art/contracts";
 * import { decodeEventLog } from "viem";
 *
 * const factoryABI = getArtSenseFactoryABI("sepolia");
 * const decoded = decodeEventLog({ abi: factoryABI, data: log.data, topics: log.topics });
 * if (decoded.eventName === "ArtSenseCreated") {
 *   const newAddress = decoded.args.artsense;
 * }
 */
export function getArtSenseFactoryABI(network: NetworkName = "sepolia"): readonly unknown[] | null {
	const d = getArtSenseFactoryDeployment(network);
	if (!d) return null;
	return d.abi;
}
