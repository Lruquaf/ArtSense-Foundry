// packages/contracts/src/contracts.ts
import { getContract, type ThirdwebClient } from "thirdweb";
import { ArtSenseV2ABI } from "./abi.js";
import { ARTSENSE_V2_SEPOLIA_ADDRESS, SEPOLIA_CHAIN_ID } from "./addresses.js";
import { getSepoliaAlchemyChain } from "./chains.js";

export type HexAddress = `0x${string}`;

export function getArtSenseV2Contract(opts: {
	client: ThirdwebClient;
	alchemyApiKey: string;
	address?: HexAddress;
}) {
	const chain = getSepoliaAlchemyChain(opts.alchemyApiKey);

	return getContract({
		client: opts.client,
		chain,
		address: (opts.address ?? ARTSENSE_V2_SEPOLIA_ADDRESS) as HexAddress,
		abi: ArtSenseV2ABI,
	});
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
}) {
	const chain = getSepoliaAlchemyChain(opts.alchemyApiKey);
	return getContract({
		client: opts.client,
		chain,
		address: opts.token,
		abi: ERC20_MIN_ABI,
	});
}
