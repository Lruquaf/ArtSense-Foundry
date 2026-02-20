/**
 * Safe Module Public Exports
 * 
 * Central export point for all Safe-related functionality
 */

// Config
export { SAFE_CONFIG, getSafeAddress, isSafeConfigured, getSafeSigners, isSafeSigner } from "./config";

// Detection
export { isSafeWallet, getSafeAddressForAddress } from "./detection";
// Note: isSafeSigner is exported from config, not detection, to avoid naming conflict

// Client
export { getSafeSDK, getEthersSigner, canInitializeSafeSDK } from "./client";

// Service
export { getSafeService, getSafeServiceReadOnly } from "./service";

// Proposal
export { proposeSafeTransaction } from "./proposal";

// Signing
export { signSafeTransaction } from "./signing";

// Execution
export { executeSafeTransaction } from "./execution";

// Validation
export { isSafeDeployed, validateSafeConfiguration } from "./validation";

// Browser Signer (for Safe signing in browser)
export { getBrowserEthersSigner, getBrowserEthereumProvider } from "./browser-signer";
