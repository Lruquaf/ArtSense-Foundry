/**
 * Safe Transaction Service Wrapper
 *
 * Wrapper for Safe Transaction Service API interactions.
 * Safe API Kit v4 uses chainId + txServiceUrl (no EthersAdapter).
 */

import SafeApiKit from "@safe-global/api-kit";
import { SAFE_CONFIG } from "./config";

let _safeService: SafeApiKit | null = null;

/**
 * Get Safe Transaction Service instance
 *
 * Safe API Kit v4 constructor: { chainId, txServiceUrl }
 */
export function getSafeService(): SafeApiKit {
	if (!_safeService) {
		_safeService = new SafeApiKit({
			chainId: BigInt(SAFE_CONFIG.CHAIN_ID),
			txServiceUrl: SAFE_CONFIG.TX_SERVICE_URL,
			...(SAFE_CONFIG.API_KEY && { apiKey: SAFE_CONFIG.API_KEY }),
		});
	}
	return _safeService;
}

/**
 * Get Safe Transaction Service instance (read-only)
 *
 * Same as getSafeService - API Kit v4 does not require signer for reads.
 */
export function getSafeServiceReadOnly(): SafeApiKit {
	return getSafeService();
}
