/**
 * ArtSenseV1Deployment.json'dan ArtSenseV1 kontrat adres, ABI ve deploy blok bilgilerini okur.
 * Tek kaynak olarak foundry/ArtSenseV1Deployment.json kullanılır — env variable yoktur.
 * Adres veya ABI değiştirilmesi gerekirse JSON dosyası manuel güncellenir; worker yeniden başlatılır.
 */
import artSenseV1DeploymentJson from "../../../foundry/ArtSenseV1Deployment.json" with { type: "json" };

/** ArtSenseV1 yalnızca Sepolia ve Mainnet'te desteklenir */
export type V1NetworkName = "sepolia" | "mainnet";

export interface V1ContractDeployment {
	address: string;
	abi: readonly unknown[];
	deploymentBlock: number;
}

interface V1NetworkDeployment {
	chainId: number;
	ArtSenseV1: V1ContractDeployment | null;
}

interface V1DeploymentConfig {
	networks: {
		[K in V1NetworkName]?: V1NetworkDeployment;
	};
}

const v1Deployment = artSenseV1DeploymentJson as unknown as V1DeploymentConfig;

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

/**
 * Belirtilen network için ArtSenseV1 deployment bilgilerini döner.
 * JSON'da `address` sıfır adres ise veya kayıt yoksa null döner.
 */
export function getArtSenseV1Deployment(network: V1NetworkName = "sepolia"): V1ContractDeployment | null {
	const networkData = v1Deployment.networks[network];
	if (!networkData?.ArtSenseV1) return null;
	return networkData.ArtSenseV1;
}

/**
 * Belirtilen network için ArtSenseV1 adresini döner.
 * Adres konfigüre edilmemişse (sıfır adres veya boş) null döner.
 */
export function getArtSenseV1Address(network: V1NetworkName = "sepolia"): `0x${string}` | null {
	const d = getArtSenseV1Deployment(network);
	if (!d?.address || d.address === ZERO_ADDRESS) return null;
	return d.address as `0x${string}`;
}

/**
 * Belirtilen network için ArtSenseV1 ABI'sini döner.
 * ABI boşsa null döner (konfigüre edilmemiş).
 */
export function getArtSenseV1ABI(network: V1NetworkName = "sepolia"): readonly unknown[] | null {
	const d = getArtSenseV1Deployment(network);
	if (!d?.abi?.length) return null;
	return d.abi;
}

/**
 * Belirtilen network için ArtSenseV1'in deploy edildiği blok numarasını döner.
 * Backfill başlangıç bloğu olarak kullanılır.
 * JSON'da tanımlanmamışsa 0 döner.
 */
export function getArtSenseV1DeploymentBlock(network: V1NetworkName = "sepolia"): number {
	const d = getArtSenseV1Deployment(network);
	return d?.deploymentBlock ?? 0;
}
