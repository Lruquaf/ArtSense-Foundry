import { isSafeOwner } from "./owners-cache";

/**
 * Runtime owner doğrulaması:
 * Static env signer listesi yerine Safe TX Service owner listesi esas alınır.
 */
export async function assertSafeOwnerOrThrow(params: {
	signerAddress: string;
	safeAddress: string;
	chainId?: number;
}): Promise<void> {
	const ok = await isSafeOwner(
		params.signerAddress,
		params.safeAddress,
		params.chainId,
	);
	if (!ok) {
		throw new Error(
			`Address ${params.signerAddress} is not a Safe owner for ${params.safeAddress}`,
		);
	}
}
