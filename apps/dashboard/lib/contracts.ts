import latestDeployment from "../../../foundry/LatestDeployment.json";

type Networks = (typeof latestDeployment)["networks"];
type SupportedNetwork = keyof Networks;

const DEFAULT_NETWORK: SupportedNetwork = "sepolia";

function getNetworkConfig(network: SupportedNetwork = DEFAULT_NETWORK) {
	const config = latestDeployment.networks[network];

	if (!config) {
		throw new Error(`Network config not found in LatestDeployment.json for: ${network}`);
	}

	return config;
}

export function getFactoryAddress(network: SupportedNetwork = DEFAULT_NETWORK): string {
	const config = getNetworkConfig(network);
	const address = config.ArtSenseFactory?.address;

	if (!address) {
		throw new Error(`ArtSenseFactory address not found in LatestDeployment.json for network: ${network}`);
	}

	return address;
}

export function getFactoryAbi(network: SupportedNetwork = DEFAULT_NETWORK): any[] {
	const config = getNetworkConfig(network);
	const abi = config.ArtSenseFactory?.abi;

	if (!abi) {
		throw new Error(`ArtSenseFactory ABI not found in LatestDeployment.json for network: ${network}`);
	}

	return abi as any[];
}

