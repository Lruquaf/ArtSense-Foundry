/**
 * Safe Transaction Execution
 *
 * Executes Safe multisig transactions on-chain after threshold is reached.
 */

import { ethers } from "ethers";
import { getSafeAddress } from "./config";
import { getSafeSDK, getSafeCurrentNonce } from "./client";
import { getSafeService } from "./service";
import { getBrowserEthereumProvider, getChainIdFromWallet } from "./browser-signer";
import { SAFE_CONFIG } from "./config";
import { getSafeMetadataWithCache } from "../hooks/useFunctionAccessGuard";
import type { Wallet } from "thirdweb/wallets";
import { formatContractError } from "../tx-builder/decode-revert";

/**
 * Execute a Safe transaction
 *
 * 1. Fetches transaction from Safe Transaction Service
 * 2. Validates threshold is met
 * 3. Creates Safe transaction object
 * 4. Executes transaction on-chain
 *
 * @param signerAddress - Address of the executor (must be a Safe owner)
 * @param safeTxHash - Safe transaction hash to execute
 * @param wallet - Optional Thirdweb wallet instance. If provided, uses its provider and chain.
 * @param chainId - Optional chain ID. If provided, uses this instead of detecting from wallet.
 * @returns On-chain transaction hash
 * @throws Error if transaction not found, threshold not met, or execution fails
 */
export async function executeSafeTransaction(
	signerAddress: string,
	safeTxHash: string,
	wallet?: Wallet,
	chainId?: number
): Promise<string> {
	const safeAddress = getSafeAddress();
	if (!safeAddress) {
		throw new Error("Safe address not configured. Set NEXT_PUBLIC_SAFE_ADDRESS");
	}

	// Validate signer
	const isValidSigner = SAFE_CONFIG.SIGNERS.some(
		(signer) => signer.toLowerCase() === signerAddress.toLowerCase()
	);
	if (!isValidSigner) {
		throw new Error(
			`Address ${signerAddress} is not a valid Safe signer. Must be one of: ${SAFE_CONFIG.SIGNERS.join(", ")}`
		);
	}

	// Normalize to EIP-55 checksum so Safe contract owner comparison matches (avoids GS013)
	const signerAddressChecksummed = ethers.getAddress(signerAddress);

	// Get chain ID from wallet or use provided chainId
	const actualChainId = await getChainIdFromWallet(wallet, chainId);

	const provider = getBrowserEthereumProvider(wallet);
	const safeSdk = await getSafeSDK(provider, signerAddressChecksummed, actualChainId);
	const safeService = getSafeService();

	// Fetch transaction from Safe Transaction Service
	const tx = await safeService.getTransaction(safeTxHash);

	if (!tx) {
		throw new Error(`Transaction not found: ${safeTxHash}`);
	}

	// Check if already executed
	if (tx.isExecuted) {
		throw new Error("Transaction already executed");
	}

	// Safe executes in strict nonce order: only the proposal with nonce === Safe's current nonce can be executed.
	// Otherwise the contract verifies signatures against the wrong hash and fails with GS013.
	const txNonce = typeof (tx as any).nonce === "string" ? parseInt((tx as any).nonce, 10) : Number((tx as any).nonce ?? 0);
	const currentNonce = await getSafeCurrentNonce();
	if (txNonce !== currentNonce) {
		throw new Error(
			`This proposal (nonce ${txNonce}) cannot be executed yet. The Safe must execute in order: the next proposal in line has nonce ${currentNonce}. Execute that one first, or remove/delete out-of-order proposals.`
		);
	}

	// K-2: Validate threshold from API
	const { threshold } = await getSafeMetadataWithCache(safeAddress);
	const confirmations = tx.confirmations ?? [];
	if (confirmations.length < threshold) {
		throw new Error(
			`Not enough signatures. Need ${threshold}, have ${confirmations.length}`
		);
	}

	// Diagnostic: log transaction fields and confirmation signatures to debug GS013
	console.group("[executeSafeTransaction] GS013 diagnostics");
	console.log("safeTxHash:", safeTxHash);
	console.log("tx.nonce:", (tx as any).nonce, "→ txNonce:", txNonce, "| currentNonce:", currentNonce);
	console.log("tx.to:", tx.to, "| tx.value:", tx.value);
	const txDataStr = (tx.data as string) ?? "0x";
	console.log("tx.data length (bytes):", txDataStr.length > 2 ? (txDataStr.length - 2) / 2 : 0, "| prefix:", txDataStr.slice(0, 10));
	console.log("tx.safeTxGas:", tx.safeTxGas, "| tx.baseGas:", tx.baseGas, "| tx.gasPrice:", tx.gasPrice);
	console.log("tx.gasToken:", tx.gasToken, "| tx.refundReceiver:", tx.refundReceiver);
	console.log("confirmations count:", confirmations.length);
	for (const c of confirmations) {
		const sigHex = (c.signature ?? "").startsWith("0x") ? (c.signature ?? "").slice(2) : (c.signature ?? "");
		console.log("  confirmation owner:", c.owner, "| sig bytes:", sigHex.length / 2, "| sig[0..4]:", sigHex.slice(0, 8), "| sig[-2..]:", sigHex.slice(-2));
	}
	console.groupEnd();

	// Safe contract expects signatures in ascending order by owner address (GS013/GS026 otherwise).
	// Always build combined signatures from confirmations in owner order; do not trust API's pre-encoded
	// order (it may be submission order).
	const combinedSignatures = buildCombinedSignaturesFromConfirmations(confirmations);
	if (combinedSignatures) {
		try {
			const hash = await executeViaSafeContract(
				provider,
				safeAddress,
				tx,
				combinedSignatures,
			);
			return hash;
		} catch (directError) {
			const reason = parseRevertReason(directError) || formatContractError(directError);
			const isUserRejection =
				directError instanceof Error &&
				(directError.message.toLowerCase().includes("user rejected") ||
					directError.message.toLowerCase().includes("user denied") ||
					directError.message.toLowerCase().includes("rejected by user") ||
					(directError as any)?.code === 4001);
			if (isUserRejection) {
				throw new Error("Transaction rejected by user in MetaMask");
			}
			// If Safe reports invalid owner / signature ordering issues (GS013 / GS025),
			// fall back to Protocol Kit path below, which reconstructs the transaction
			// and signatures in a more robust way.
			if (
				reason &&
				(reason.includes("Invalid owner provided") ||
					reason.includes("Invalid signature provided"))
			) {
				console.warn(
					"[executeSafeTransaction] execTransaction revert with owner/signature error, falling back to Protocol Kit path:",
					reason,
				);
			} else if (reason) {
				throw new Error(reason);
			} else {
				console.warn("[executeSafeTransaction] Path1 failed without decoded reason, falling back to Protocol Kit path:", directError);
			}
		}
	}

	// Path 2: Build transaction via Protocol Kit and add signatures from confirmations.
	const transactions = (tx as any).transactions ?? [
		{
			to: tx.to ?? "",
			value: tx.value ?? "0",
			data: tx.data ?? "0x",
			operation: tx.operation ?? 0,
		},
	];

	const safeTransaction = await safeSdk.createTransaction({
		transactions,
		options: {
			safeTxGas: typeof tx.safeTxGas === "string" ? tx.safeTxGas : String(tx.safeTxGas ?? 0),
			baseGas: typeof tx.baseGas === "string" ? tx.baseGas : String(tx.baseGas ?? 0),
			gasPrice: typeof tx.gasPrice === "string" ? tx.gasPrice : String(tx.gasPrice ?? 0),
			gasToken: tx.gasToken ?? "0x0000000000000000000000000000000000000000",
			refundReceiver: tx.refundReceiver ?? "0x0000000000000000000000000000000000000000",
			nonce: typeof tx.nonce === "string" ? parseInt(tx.nonce, 10) : (tx.nonce ?? 0),
		},
	});

	const calculatedTxHash = await safeSdk.getTransactionHash(safeTransaction);
	console.log("[executeSafeTransaction] Path2 hash check — stored:", safeTxHash, "| calculated:", calculatedTxHash, "| match:", calculatedTxHash === safeTxHash);
	if (calculatedTxHash !== safeTxHash) {
		throw new Error(
			`Transaction hash mismatch. Expected ${safeTxHash}, got ${calculatedTxHash}. This usually means transaction parameters don't match.`
		);
	}

	// Add signatures: Safe expects owners in ascending order and EOA sig = 65 bytes (r,s,v).
	if (confirmations.length > 0) {
		const { EthSafeSignature } = await import("@safe-global/protocol-kit");
		const sortedConfirmations = [...confirmations].sort((a, b) => {
			const addrA = a.owner.toLowerCase();
			const addrB = b.owner.toLowerCase();
			return addrA < addrB ? -1 : addrA > addrB ? 1 : 0;
		});

		for (const confirmation of sortedConfirmations) {
			if (confirmation.signature) {
				const ownerChecksummed = ethers.getAddress(confirmation.owner);
				const sigHex = confirmation.signature.startsWith("0x") ? confirmation.signature.slice(2) : confirmation.signature;
				const sigBytes = sigHex.length / 2;
				const eoaSig = sigBytes === 65 ? confirmation.signature : sigBytes === 66 ? "0x" + sigHex.slice(2) : confirmation.signature;
				safeTransaction.addSignature(new EthSafeSignature(ownerChecksummed, eoaSig));
			}
		}
	}

	// Path 2 execution helper that accepts an optional gasLimit override.
	// First attempt uses Protocol Kit's built-in gas estimation.
	// If that estimation returns GS013 (false-positive from RPC simulation of complex txs),
	// we retry once with a generous fixed gas limit to bypass estimation entirely.
	const runExecuteTransaction = async (gasLimitOverride?: bigint): Promise<string> => {
		try {
			const options = gasLimitOverride !== undefined ? { gasLimit: gasLimitOverride } : undefined;
			const txResponse = await safeSdk.executeTransaction(safeTransaction, options);
			return txResponse.hash;
		} catch (execError: unknown) {
			const err = execError as { message?: string; code?: number; reason?: string; data?: unknown };
			const errorMessage = err?.message || err?.reason || String(execError);
			const errorCode = err?.code;

			console.error("[executeSafeTransaction] Path2 executeTransaction error:", {
				message: errorMessage,
				code: errorCode,
				data: err?.data,
				raw: execError,
				gasLimitOverride: gasLimitOverride?.toString() ?? "auto (estimation)",
			});

			const isUserRejection =
				Number(errorCode) === 4001 ||
				errorMessage?.toLowerCase().includes("user rejected") ||
				errorMessage?.toLowerCase().includes("user denied") ||
				errorMessage?.toLowerCase().includes("rejected") ||
				errorMessage?.toLowerCase().includes("denied");

			if (isUserRejection) {
				throw new Error("Transaction rejected by user in MetaMask");
			}

			const revertReason = parseRevertReason(execError) || formatContractError(execError);
			if (revertReason) {
				throw new Error(revertReason);
			}
			throw execError;
		}
	};

	try {
		return await runExecuteTransaction();
	} catch (firstErr: unknown) {
		const firstReason = parseRevertReason(firstErr);
		// If the first attempt failed at gas estimation (GS013 / "Invalid owner" false-positive from
		// RPC simulation), retry with a fixed gas limit to bypass the estimation step.
		const isEstimationGS013 =
			firstReason?.includes("Invalid owner") ||
			firstReason?.includes("Invalid signature") ||
			(firstErr instanceof Error && (firstErr.message.includes("GS013") || firstErr.message.includes("GS026")));
		if (isEstimationGS013) {
			console.warn(
				"[executeSafeTransaction] Path2 first attempt failed with signature-like error; retrying with fixed 3M gasLimit to bypass estimation:",
				firstReason,
			);
			return await runExecuteTransaction(BigInt(3_000_000));
		}
		throw firstErr;
	}
}

/**
 * Call Safe contract's execTransaction directly with pre-encoded signatures from the API.
 * Bypasses Protocol Kit's conversion of confirmations → signatures.
 *
 * Gas estimation is attempted first; if it fails (e.g. Alchemy simulation returns GS013
 * as a false-positive for complex transactions like factory deployments), we fall back to
 * a generous fixed gas limit so MetaMask can still submit the transaction and let the
 * actual on-chain execution determine success/failure.
 */
async function executeViaSafeContract(
	provider: import("ethers").Eip1193Provider,
	safeAddress: string,
	tx: Record<string, unknown>,
	signaturesHex: string,
): Promise<string> {
	const ethersProvider = new ethers.BrowserProvider(provider);
	const signer = await ethersProvider.getSigner();

	const to = (tx.to as string) ?? "";
	const value = BigInt((tx.value as string) ?? "0");
	const data = (tx.data as string) ?? "0x";
	const operation = Number((tx.operation as number) ?? 0);
	const safeTxGas = BigInt((tx.safeTxGas as string) ?? "0");
	const baseGas = BigInt((tx.baseGas as string) ?? "0");
	const gasPrice = BigInt((tx.gasPrice as string) ?? "0");
	const gasToken = (tx.gasToken as string) ?? "0x0000000000000000000000000000000000000000";
	const refundReceiver = (tx.refundReceiver as string) ?? "0x0000000000000000000000000000000000000000";

	const iface = new ethers.Interface([
		"function execTransaction(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, bytes signatures) payable returns (bool success)",
	]);
	const calldata = iface.encodeFunctionData("execTransaction", [
		to,
		value,
		data,
		operation,
		safeTxGas,
		baseGas,
		gasPrice,
		gasToken,
		refundReceiver,
		signaturesHex as `0x${string}`,
	]);

	// Attempt gas estimation; on failure (e.g. Alchemy simulation GS013 false-positive),
	// fall back to a high fixed limit to allow MetaMask to submit the real transaction.
	let gasLimit: bigint;
	try {
		const estimated = await ethersProvider.estimateGas({
			from: await signer.getAddress(),
			to: safeAddress,
			data: calldata,
			value: 0n,
		});
		gasLimit = (estimated * 130n) / 100n; // 30% buffer
		console.log("[executeViaSafeContract] Gas estimate succeeded:", estimated.toString(), "→ using:", gasLimit.toString());
	} catch (estimateErr: unknown) {
		// Estimation failed (common for complex inner txs like factory deployments when
		// the RPC simulation engine gives a false GS013). Use a generous fallback limit.
		console.warn("[executeViaSafeContract] Gas estimation failed, using fallback 3M limit:", estimateErr);
		gasLimit = BigInt(3_000_000);
	}

	const txResponse = await signer.sendTransaction({
		to: safeAddress as `0x${string}`,
		data: calldata as `0x${string}`,
		value: 0n,
		gasLimit,
	});
	const receipt = await txResponse.wait();
	if (!receipt) {
		throw new Error("Execution transaction failed: no receipt returned");
	}
	if (receipt.status === 0) {
		throw new Error("Transaction reverted on-chain (Safe execTransaction failed — check Safe's ExecutionFailure event for details)");
	}
	if (!receipt.hash) {
		throw new Error("Execution transaction failed: no hash in receipt");
	}
	return receipt.hash;
}

/**
 * Build combined signatures hex for Safe execTransaction from confirmations.
 * Safe contract requires signatures in ascending order by owner address; API may return in submission order.
 * Each EOA signature must be 65 bytes (r, s, v).
 */
function buildCombinedSignaturesFromConfirmations(
	confirmations: Array<{ owner: string; signature?: string | null }>
): string | null {
	const withSig = confirmations.filter((c) => c.signature && c.signature.length > 0);
	if (withSig.length === 0) return null;

	const sorted = [...withSig].sort((a, b) => {
		const addrA = a.owner.toLowerCase();
		const addrB = b.owner.toLowerCase();
		return addrA < addrB ? -1 : addrA > addrB ? 1 : 0;
	});

	let combined = "";
	for (const c of sorted) {
		const sig = c.signature!;
		const hex = sig.startsWith("0x") ? sig.slice(2) : sig;
		const byteLength = hex.length / 2;
		// Safe expects EOA: 65 bytes (r: 32, s: 32, v: 1)
		if (byteLength === 65) {
			combined += hex;
		} else if (byteLength === 64) {
			// Compact format without v; use v = 27 (EIP-155 often 27/28)
			combined += hex + "1b";
		} else if (byteLength === 66) {
			// Extra leading byte (e.g. 0x00), use last 65 bytes
			combined += hex.slice(2, 132);
		} else {
			combined += hex.padEnd(130, "0").slice(0, 130);
		}
	}
	return combined ? `0x${combined}` : null;
}

/**
 * Parse revert reason from various error formats
 */
function parseRevertReason(error: unknown): string | null {
	if (!error) return null;

	// Check for ContractFunctionExecutionError (viem)
	if (
		error &&
		typeof error === "object" &&
		"reason" in error &&
		typeof (error as any).reason === "string"
	) {
		const reason = (error as any).reason;
		// Check for Safe error codes
		if (reason.includes("GS013")) {
			return "Invalid owner provided. Signature verification failed.";
		}
		if (reason.includes("GS026")) {
			return "Invalid signature provided.";
		}
		if (reason.includes("GS020")) {
			return "Not enough valid signatures to execute transaction.";
		}
		if (reason.includes("GS021")) {
			return "Signatures data too short.";
		}
		if (reason.includes("GS025")) {
			return "Invalid owner provided in signatures.";
		}
		return reason;
	}

	// Check for revert data in error
	if (
		error &&
		typeof error === "object" &&
		"data" in error &&
		typeof (error as any).data === "string"
	) {
		const data = (error as any).data;
		// Try to decode revert reason from data
		if (data.startsWith("0x08c379a0")) {
			// Error(string) selector
			try {
				const { ethers } = require("ethers");
				const decoded = ethers.AbiCoder.defaultAbiCoder().decode(
					["string"],
					"0x" + data.slice(10)
				);
				return decoded[0];
			} catch {
				// Ignore decode errors
			}
		}
	}

	// Check for message in error
	if (error instanceof Error) {
		const message = error.message;
		// Check for Safe error codes in message
		if (message.includes("GS013")) {
			return "Invalid owner provided. Signature verification failed.";
		}
		if (message.includes("GS026")) {
			return "Invalid signature provided.";
		}
		if (message.includes("GS020")) {
			return "Not enough valid signatures to execute transaction.";
		}
		if (message.includes("GS021")) {
			return "Signatures data too short.";
		}
		if (message.includes("GS025")) {
			return "Invalid owner provided in signatures.";
		}
		if (message.includes("execution reverted")) {
			// Extract revert reason if available
			const match = message.match(/execution reverted[:\s]+"?([^"]+)"?/i);
			if (match && match[1]) {
				return match[1];
			}
		}
	}

	return null;
}
