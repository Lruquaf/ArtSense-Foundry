// packages/contracts/src/contracts.ts
import { getContract, type ThirdwebClient } from "thirdweb";
import { getArtSenseV3ABIForNetwork, ArtSenseV3ABI } from "./abi.js";
import { getArtSenseV3AddressForNetwork } from "./addresses.js";
import { getAlchemyChain } from "./chains.js";
import {
	getArtSenseFactoryAddress,
	getArtSenseFactoryABI,
	type NetworkName,
} from "./deployment.js";

export type HexAddress = `0x${string}`;

/**
 * ArtSenseV3 contract instance'ı oluşturur.
 * LatestDeployment.json'dan ABI ve adres bilgilerini kullanır.
 */
export function getArtSenseV3Contract(opts: {
	client: ThirdwebClient;
	alchemyApiKey: string;
	address?: HexAddress;
	network?: NetworkName;
}) {
	const network = opts.network ?? "sepolia";
	const chain = getAlchemyChain(network as "sepolia" | "mainnet", opts.alchemyApiKey);

	const abi = getArtSenseV3ABIForNetwork(network);
	const address =
		(opts.address ?? getArtSenseV3AddressForNetwork(network)) as HexAddress;

	return getContract({
		client: opts.client,
		chain,
		address,
		abi,
	});
}

// Backward compatibility - V2 referanslarını V3'e yönlendir
export function getArtSenseV2Contract(opts: {
	client: ThirdwebClient;
	alchemyApiKey: string;
	address?: HexAddress;
	network?: NetworkName;
}) {
	return getArtSenseV3Contract(opts);
}

/**
 * Minimal ERC20 contract wrapper (symbol/decimals/balanceOf için).
 * ABI’yı ayrıca taşımak istersen burada minimal abi ekleyebilirsin.
 */
export const ERC20_MIN_ABI = [
	{
		type: "function",
		name: "symbol",
		stateMutability: "view",
		inputs: [],
		outputs: [{ name: "", type: "string" }],
	},
	{
		type: "function",
		name: "decimals",
		stateMutability: "view",
		inputs: [],
		outputs: [{ name: "", type: "uint8" }],
	},
	{
		type: "function",
		name: "balanceOf",
		stateMutability: "view",
		inputs: [{ name: "owner", type: "address" }],
		outputs: [{ name: "", type: "uint256" }],
	},
] as const;

export function getErc20Contract(opts: {
	client: ThirdwebClient;
	alchemyApiKey: string;
	token: HexAddress;
	network?: NetworkName;
}) {
	const network = opts.network ?? "sepolia";
	const chain = getAlchemyChain(network as "sepolia" | "mainnet", opts.alchemyApiKey);
	return getContract({
		client: opts.client,
		chain,
		address: opts.token,
		abi: ERC20_MIN_ABI,
	});
}

/**
 * ArtSenseFactory contract instance'ı oluşturur.
 * getAllArtSense() ile kontrat listesi alınır.
 */
export function getArtSenseFactoryContract(opts: {
	client: ThirdwebClient;
	alchemyApiKey: string;
	address?: HexAddress;
	network?: NetworkName;
}) {
	const network = opts.network ?? "sepolia";
	const chain = getAlchemyChain(network as "sepolia" | "mainnet", opts.alchemyApiKey);
	const abi = getArtSenseFactoryABI(network);
	const address = (opts.address ?? getArtSenseFactoryAddress(network)) as HexAddress;
	if (!abi || !address) {
		throw new Error(`ArtSenseFactory not found for network: ${network}`);
	}
	return getContract({
		client: opts.client,
		chain,
		address,
		abi: abi as any,
	});
}
