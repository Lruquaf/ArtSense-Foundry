// packages/contracts/src/abi.ts
import artsenseJson from "../../../foundry/out/ArtSenseV2Optimized.sol/ArtSenseV2.json" with { type: "json" };

// Foundry artifact formatında abi alanı vardır.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const ArtSenseV2ABI = (artsenseJson as any).abi as any;
