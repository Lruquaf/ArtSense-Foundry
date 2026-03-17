/**
 * Decode contract revert data into human-readable messages.
 * Uses ArtSenseV3 (and common) ABI so custom errors show as clear text instead of hex.
 *
 * Error sources by flow:
 * - Single EOA: ArtSenseV3 custom errors (LatestDeployment.json ABI). When viem throws
 *   AbiErrorSignatureNotFoundError (e.g. thirdweb/estimateGas uses minimal ABI), we parse
 *   the selector from the message and resolve it via SELECTOR_TO_ERROR_NAME (from same ABI).
 * - EOA batch: EIP-5792/7702 wallet_sendCalls; revert can be from first failing call (ArtSenseV3)
 *   or from wallet/RPC. Same ArtSenseV3 selector map applies for contract reverts.
 * - Single Safe tx: execution goes through Safe's execTransaction; revert can be from Safe
 *   (GS0xx) or from inner call (ArtSenseV3). parseRevertReason in execution.ts + this module.
 * - Batch Safe tx: MultiSend; revert can be from Safe or from one of the inner ArtSense calls.
 *   Same decoding applies when we have revert data or selector-in-message.
 */

import { decodeErrorResult, decodeAbiParameters, keccak256, toBytes } from "viem";
import { ArtSenseV3ABI } from "@fragmented-art/contracts";

/** Error(string) selector (EIP-838) */
const ERROR_STRING_SELECTOR = "0x08c379a0";

/** ABI error item shape for building selector */
type AbiErrorItem = { type: string; name: string; inputs?: Array<{ type: string }> };

/**
 * Build canonical error signature for selector: "ErrorName(type1,type2,...)"
 */
function getErrorSignature(errorItem: AbiErrorItem): string {
	const params = (errorItem.inputs ?? []).map((i) => i.type).join(",");
	return `${errorItem.name}(${params})`;
}

/**
 * Compute 4-byte selector for an ABI error (first 4 bytes of keccak256(signature)).
 */
function getErrorSelector(signature: string): `0x${string}` {
	const hash = keccak256(toBytes(signature));
	return (`0x${hash.slice(2, 10)}`) as `0x${string}`;
}

/** Map: encoded error selector (0xXXXXXXXX) -> error name. Built from ArtSenseV3 ABI. */
const SELECTOR_TO_ERROR_NAME: Record<string, string> = (() => {
	const abi = ArtSenseV3ABI as readonly AbiErrorItem[];
	const map: Record<string, string> = {};
	for (const item of abi) {
		if (item.type !== "error" || !item.name) continue;
		try {
			const sig = getErrorSignature(item);
			const sel = getErrorSelector(sig);
			map[sel.toLowerCase()] = item.name;
		} catch {
			// skip invalid entries
		}
	}
	return map;
})();

/** User-friendly messages for known ArtSenseV3 / AccessControl / ERC721A errors */
const ERROR_MESSAGES: Record<string, string> = {
	// ArtSenseV3
	ArtSenseV3__ZeroAddress: "Invalid address: zero address is not allowed.",
	ArtSenseV3__InvalidPaymentTokenDecimals: "Payment token must have 6 decimals.",
	ArtSenseV3__MaxSupplyZero: "Maximum supply cannot be zero.",
	ArtSenseV3__SupplyMismatch: "Reserve + public supply must equal total supply.",
	ArtSenseV3__DueDateInPast: "Due date cannot be in the past.",
	ArtSenseV3__RefundFeeTooHigh: "Refund fee rate is too high.",
	ArtSenseV3__TierQuantityMismatch: "Tier quantities do not match public supply.",
	ArtSenseV3__ZeroQuantity: "Quantity must be greater than zero.",
	ArtSenseV3__ReserveExceeded: "Reserve quantity exceeded.",
	ArtSenseV3__SaleOff: "Sale is off.",
	ArtSenseV3__WalletLimitExceeded: "Wallet limit exceeded.",
	ArtSenseV3__AlreadyExcluded: "This wallet is already excluded.",
	ArtSenseV3__NotExcluded: "This wallet is not excluded.",
	ArtSenseV3__PublicSoldOut: "Public sale sold out.",
	ArtSenseV3__RefundEnded: "Refund period has ended.",
	ArtSenseV3__NotRefundable: "This token is not refundable (no sale price record or already refunded).",
	ArtSenseV3__InsufficientBalance: "Contract balance is insufficient.",
	ArtSenseV3__RefundOngoing: "Refund is in progress.",
	ArtSenseV3__ProceedsNotAvailableYet: "Proceeds not yet available (required after dueDate).",
	ArtSenseV3__ProceedsNotSet: "Proceeds per token not set.",
	ArtSenseV3__ProceedsAlreadyPaid: "Proceeds already paid for this token.",
	ArtSenseV3__RefundTransferOnly: "Transfer only allowed during refund flow.",
	ArtSenseV3__UntransferrableToken: "Token with paid proceeds cannot be transferred.",
	// AccessControl (OpenZeppelin)
	AccessControlUnauthorizedAccount: "You do not have the required role for this operation.",
	AccessControlBadConfirmation: "Access control confirmation is invalid.",
	// ERC721A / common
	URIQueryForNonexistentToken: "Token does not exist.",
	OwnerQueryForNonexistentToken: "Token does not exist.",
	ApprovalQueryForNonexistentToken: "Token does not exist.",
	MintToZeroAddress: "Cannot mint to zero address.",
	MintZeroQuantity: "Quantity cannot be zero.",
	BalanceQueryForZeroAddress: "Cannot query balance for zero address.",
	// Pausable
	EnforcedPause: "Contract is paused; operation cannot be performed at this time.",
	ExpectedPause: "Contract is not paused.",
	// SafeERC20
	SafeERC20FailedOperation: "Token transfer failed.",
};

/**
 * Extract raw revert data (hex string) from a thrown error.
 * Handles viem/thirdweb error shapes: .data, .cause?.data, .walk() for ContractFunctionRevertedError.
 */
export function getRevertDataFromError(error: unknown): `0x${string}` | null {
	if (!error || typeof error !== "object") return null;

	// Direct .data (viem ContractFunctionRevertedError, some wrappers)
	const data = (error as { data?: unknown }).data;
	if (typeof data === "string" && data.startsWith("0x") && data.length >= 10) {
		return data as `0x${string}`;
	}

	// Nested .cause (common in wrapped errors)
	let current: unknown = (error as { cause?: unknown }).cause;
	for (let i = 0; i < 5 && current && typeof current === "object"; i++) {
		const d = (current as { data?: unknown }).data;
		if (typeof d === "string" && d.startsWith("0x") && d.length >= 10) {
			return d as `0x${string}`;
		}
		current = (current as { cause?: unknown }).cause;
	}

	// BaseError.walk() for ContractFunctionRevertedError (viem)
	const walk = (error as { walk?: (fn: (e: unknown) => boolean) => unknown }).walk;
	if (typeof walk === "function") {
		try {
			const reverted = walk((e: unknown) => {
				const name = (e as { name?: string }).name;
				return name === "ContractFunctionRevertedError" || name === "AbiErrorSignatureNotFoundError";
			});
			if (reverted && typeof reverted === "object" && reverted !== null) {
				const d = (reverted as { data?: unknown }).data;
				if (typeof d === "string" && d.startsWith("0x")) return d as `0x${string}`;
			}
		} catch {
			// ignore
		}
	}

	return null;
}

/**
 * Decode revert data using ArtSenseV3 ABI (includes custom errors).
 * Falls back to Error(string) then returns null if decoding fails.
 */
export function decodeRevertData(data: `0x${string}`): { name: string; args?: Record<string, unknown> } | null {
	if (!data || data.length < 10) return null;

	try {
		const decoded = decodeErrorResult({
			abi: ArtSenseV3ABI as readonly unknown[],
			data,
		});
		const decodedArgs: Record<string, unknown> | undefined = Array.isArray(decoded.args)
			? Object.fromEntries(decoded.args.map((value, index) => [String(index), value]))
			: (decoded.args as unknown as Record<string, unknown> | undefined);
		return {
			name: decoded.errorName,
			args: decodedArgs,
		};
	} catch {
		// Fallback: Error(string) (EIP-838)
		if (data.startsWith(ERROR_STRING_SELECTOR) && data.length > 10) {
			try {
				const tail = (`0x${data.slice(10)}`) as `0x${string}`;
				const decoded = decodeAbiParameters([{ type: "string" }], tail);
				const message = decoded[0] as string;
				return message ? { name: "Error", args: { message } } : null;
			} catch {
				// ignore
			}
		}
	}
	return null;
}

/**
 * Format a decoded error into a single user-facing string.
 */
function formatDecodedError(decoded: { name: string; args?: Record<string, unknown> }): string {
	const friendly = ERROR_MESSAGES[decoded.name];
	if (friendly) return friendly;

	// Build a readable line for unknown errors
	const parts = [decoded.name];
	if (decoded.args && Object.keys(decoded.args).length > 0) {
		parts.push(
			Object.entries(decoded.args)
				.map(([k, v]) => {
					if (typeof v === "bigint") return `${k}=${v.toString()}`;
					if (typeof v === "string" && v.startsWith("0x") && v.length === 42) return `${k}=${v.slice(0, 10)}...`;
					return `${k}=${String(v)}`;
				})
				.join(", ")
		);
	}
	return parts.join("(") + (parts.length > 1 ? ")" : "");
}

/**
 * Main entry: normalize any contract/tx error into a user-friendly message.
 * Use this wherever we catch and display errors (useTxBuilder, useBatchTxBuilder, modals, etc.).
 */
/**
 * If the message is a decoded error name (e.g. "ArtSenseV3__TierQuantityMismatch contract: 0x... chainId: ..."),
 * return the user-friendly message so we don't show contract/chainId to the user.
 */
function tryFriendlyMessageFromDecodedName(message: string): string | null {
	const trimmed = message.trim();
	// Prefer friendly text for known errors
	for (const errorName of Object.keys(ERROR_MESSAGES)) {
		if (trimmed === errorName || trimmed.startsWith(errorName + " ") || trimmed.startsWith(errorName + "\n")) {
			return ERROR_MESSAGES[errorName];
		}
	}
	// Any other ABI error name: show only the name, strip " contract: 0x... chainId: ..."
	const knownNames = new Set(Object.values(SELECTOR_TO_ERROR_NAME));
	for (const errorName of knownNames) {
		if (trimmed === errorName || trimmed.startsWith(errorName + " ") || trimmed.startsWith(errorName + "\n")) {
			return ERROR_MESSAGES[errorName] ?? errorName;
		}
	}
	return null;
}

export function formatContractError(error: unknown): string {
	const msg = error instanceof Error ? error.message : String(error);

	// User rejection — keep short and clear
	if (
		msg.includes("rejected") ||
		msg.includes("denied") ||
		msg.includes("User rejected") ||
		msg.includes("user rejected")
	) {
		return msg;
	}

	// Decoded error from viem (e.g. "ArtSenseV3__TierQuantityMismatch contract: 0x... chainId: ...") → show friendly text only
	const friendlyFromName = tryFriendlyMessageFromDecodedName(msg);
	if (friendlyFromName) return friendlyFromName;

	// Try to get revert data and decode with our ABI
	const data = getRevertDataFromError(error);
	if (data) {
		const decoded = decodeRevertData(data);
		if (decoded) {
			return formatDecodedError(decoded);
		}
	}

	// Known viem/ABI decode failure — selector in message; resolve via ArtSenseV3 ABI map
	if (
		msg.includes("Encoded error signature") ||
		msg.includes("not found on ABI") ||
		msg.includes("decodeErrorResult") ||
		msg.includes("AbiErrorSignatureNotFoundError")
	) {
		const selectorMatch = msg.match(/Encoded error signature\s*["']?(0x[0-9a-fA-F]{8})["']?/);
		if (selectorMatch) {
			const selector = selectorMatch[1].toLowerCase();
			const errorName = SELECTOR_TO_ERROR_NAME[selector];
			if (errorName) {
				const friendly = ERROR_MESSAGES[errorName];
				if (friendly) return friendly;
				return formatDecodedError({ name: errorName });
			}
		}
		return "Transaction was rejected by the contract. Possible reasons: insufficient permissions, deadline passed, limit exceeded, or refund conditions not met. Check the transaction on Etherscan for details.";
	}

	// Timeout
	if (msg.includes("timeout") || msg.includes("Timeout")) {
		return "Transaction timed out. It may still be pending on-chain; check the status on Etherscan.";
	}

	// Insufficient funds
	if (msg.includes("insufficient funds") || msg.includes("exceeds balance")) {
		return "Insufficient wallet balance (gas or sent amount).";
	}

	// Generic fallback: cap length so UI doesn’t break
	if (msg.length > 400) {
		return msg.slice(0, 397) + "...";
	}
	return msg;
}
