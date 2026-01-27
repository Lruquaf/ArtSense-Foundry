// packages/contracts/src/contracts.ts
import { getContract } from "thirdweb";
import { ArtSenseV2ABI } from "./abi.js";
import { ARTSENSE_V2_SEPOLIA_ADDRESS } from "./addresses.js";
import { getSepoliaAlchemyChain } from "./chains.js";
export function getArtSenseV2Contract(opts) {
    const chain = getSepoliaAlchemyChain(opts.alchemyApiKey);
    return getContract({
        client: opts.client,
        chain,
        address: (opts.address ?? ARTSENSE_V2_SEPOLIA_ADDRESS),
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
];
export function getErc20Contract(opts) {
    const chain = getSepoliaAlchemyChain(opts.alchemyApiKey);
    return getContract({
        client: opts.client,
        chain,
        address: opts.token,
        abi: ERC20_MIN_ABI,
    });
}
