import type { Wallet } from "thirdweb/wallets";
import { encodeFunctionData, getAddress } from "viem";
import { getFactoryAddress, getFactoryAbi } from "@/lib/contracts";
import { getBrowserEthereumProvider } from "@/lib/safe/browser-signer";
import { getSafeSDK } from "@/lib/safe/client";
import { getSafeAddress } from "@/lib/safe/config";
import type { FactoryInitFormValues } from "@/components/factory/FactoryInitForm";

const TOKEN_DECIMALS = 6; // ArtSenseV3 payment token (e.g. USDC)

/**
 * Ondalıklı string fiyat değerini token raw birimine çevirir.
 * Float aritmetiği kullanmaz; string'i doğrudan ayrıştırır.
 * Örnek: "1.5" → 1_500_000n, "0.001" → 1_000n (TOKEN_DECIMALS=6)
 */
function parseTokenAmountToRaw(value: string): bigint {
	const trimmed = value.trim();
	if (!trimmed) return 0n;

	// Negatif veya NaN kontrolü
	if (!/^\d+(\.\d*)?$/.test(trimmed)) return 0n;

	const dotIndex = trimmed.indexOf(".");
	if (dotIndex === -1) {
		// Tam sayı – doğrudan 10^6 ile çarp
		return BigInt(trimmed) * BigInt(10 ** TOKEN_DECIMALS);
	}

	const intPart = trimmed.slice(0, dotIndex) || "0";
	// Kesir kısmını TOKEN_DECIMALS uzunluğuna kes veya sıfırla doldur
	const fracRaw = trimmed.slice(dotIndex + 1);
	const fracPadded = fracRaw.slice(0, TOKEN_DECIMALS).padEnd(TOKEN_DECIMALS, "0");

	return BigInt(intPart) * BigInt(10 ** TOKEN_DECIMALS) + BigInt(fracPadded);
}

// Reuse helpers from Safe proposal module
import {
	normalizeSafeTransactionDataForApi,
	proposeTransactionDirect,
} from "@/lib/safe/proposal";

export function buildInitParams(values: FactoryInitFormValues) {
	const operators = values.operators
		.split(",")
		.map((s) => s.trim())
		.filter(Boolean);

	return {
		name: values.name,
		symbol: values.symbol,
		baseTokenURI: values.baseTokenURI || "",
		finalTokenURI: values.finalTokenURI || "",
		contractURI: values.contractURI || "",
		multisigAdmin: values.multisigAdmin,
		operators,
		paymentToken: values.paymentToken,
		maxSupply: BigInt(values.maxSupply),
		reserveSupply: BigInt(values.reserveSupply),
		publicSupply: BigInt(values.publicSupply),
		dueDate: BigInt(values.dueDate),
		refundFeeBps: BigInt(values.refundFeeBps),
		maxPerWallet: BigInt(values.maxPerWallet),
		preSaleQty: BigInt(values.preSaleQty),
		openSaleQty: BigInt(values.openSaleQty),
		preSalePrice: parseTokenAmountToRaw(values.preSalePrice),
		openSalePrice: parseTokenAmountToRaw(values.openSalePrice),
	} as const;
}

export async function proposeFactoryCreateArtSense(
	initValues: FactoryInitFormValues,
	signerAddress: string,
	wallet?: Wallet,
	chainId?: number,
): Promise<string> {
	// getFactoryAddress() returns a plain string from LatestDeployment.json which may be lowercase.
	// Safe Transaction Service API rejects non-checksummed (EIP-55) addresses with 422.
	const factoryAddress = getAddress(getFactoryAddress());
	const abi = getFactoryAbi();

	const initParams = buildInitParams(initValues);

	const data = encodeFunctionData({
		abi,
		functionName: "createArtSense",
		args: [initParams],
	});

	const provider = getBrowserEthereumProvider(wallet);
	const safeSdk = await getSafeSDK(provider, signerAddress, chainId);

	const safeTransactionData = {
		to: factoryAddress,
		value: "0",
		data,
		operation: 0,
	};

	const safeTransaction = await safeSdk.createTransaction({
		transactions: [safeTransactionData],
	});

	// Get Safe transaction hash
	const safeTxHash = await safeSdk.getTransactionHash(safeTransaction);

	// Normalize transaction data for Safe Transaction Service
	const rawData = safeTransaction.data as unknown as Record<string, unknown>;
	const transactionDataForService = normalizeSafeTransactionDataForApi(rawData);

	const safeAddress = getSafeAddress();
	if (!safeAddress) {
		throw new Error("Safe address not configured. Set NEXT_PUBLIC_SAFE_ADDRESS");
	}

	// Sign the Safe transaction (EIP-712) — same flow as Actions → proposeSafeTransaction
	let signedSafeTransaction;
	try {
		signedSafeTransaction = await safeSdk.signTransaction(safeTransaction);
	} catch (error: any) {
		const errorMessage = error?.message || error?.reason || String(error);
		const errorCode = error?.code || error?.error?.code;
		const isUserRejection =
			errorCode === 4001 ||
			errorCode === "4001" ||
			errorMessage?.toLowerCase().includes("user rejected") ||
			errorMessage?.toLowerCase().includes("user denied") ||
			errorMessage?.toLowerCase().includes("rejected") ||
			errorMessage?.toLowerCase().includes("denied") ||
			errorMessage?.toLowerCase().includes("user cancelled") ||
			errorMessage?.toLowerCase().includes("user canceled");
		if (isUserRejection) {
			throw new Error("Transaction rejected by user in MetaMask");
		}
		throw error;
	}

	// Strict signature extraction — no fallback to avoid sender/signature mismatch (causes GS013 on execute)
	const signatureObj = signedSafeTransaction.getSignature(signerAddress);
	if (!signatureObj?.data || typeof signatureObj.data !== "string") {
		throw new Error("Could not get signature hex from signed transaction");
	}
	const signatureHex = signatureObj.data;

	await proposeTransactionDirect(
		safeAddress,
		transactionDataForService,
		safeTxHash,
		signerAddress,
		signatureHex,
		"ArtSenseV3 Factory",
	);

	return safeTxHash;
}

