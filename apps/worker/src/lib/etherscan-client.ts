/**
 * Etherscan / Blockscout uyumlu verify API istemcisi.
 * chainId → endpoint + API key eşlemesi @fragmented-art/contracts EXPLORER_CONFIG'den alınır.
 * Rate limit: Etherscan free tier dakikada 5 istek; worker bu limiti job batch size ile aşmaz.
 */

import { getExplorerConfig } from "@fragmented-art/contracts";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ScanNetworkConfig {
	apiUrl: string;
	apiKeyEnvVar: string;
}

/** verifysourcecode gönderimi için parametreler */
export interface VerifyParams {
	contractAddress: string;
	sourceCode: string;
	codeFormat: "solidity-single-file" | "solidity-standard-json-input";
	contractName: string;
	compilerVersion: string;
	optimizationUsed: 0 | 1;
	runs: number;
	constructorArguments: string; // 0x'siz hex
	evmVersion?: string;
	licenseType?: string;
	/** viaIR compiler flag – Etherscan API'si destekler (viaIR=1) */
	viaIR?: boolean;
}

export type SubmitOutcome =
	| { ok: true; guid: string }
	| { ok: false; alreadyVerified: true }
	| { ok: false; alreadyVerified: false; error: string; transient: boolean };

export type PollOutcome =
	| { status: "pass" }
	| { status: "pending" }
	| { status: "fail"; error: string; transient: boolean };

// ---------------------------------------------------------------------------
// Network registry (merkezi EXPLORER_CONFIG'den)
// ---------------------------------------------------------------------------

function getNetworkConfig(chainId: number): ScanNetworkConfig {
	const cfg = getExplorerConfig(chainId);
	return { apiUrl: cfg.apiUrl, apiKeyEnvVar: cfg.apiKeyEnvVar };
}

function getApiKey(cfg: ScanNetworkConfig): string {
	const key = process.env[cfg.apiKeyEnvVar];
	if (!key) {
		throw new Error(
			`[etherscan-client] Missing env var: ${cfg.apiKeyEnvVar}`,
		);
	}
	return key;
}

// ---------------------------------------------------------------------------
// Rate limit detection
// ---------------------------------------------------------------------------

function isRateLimitResponse(result: string | undefined): boolean {
	if (!result) return false;
	const lower = result.toLowerCase();
	return lower.includes("rate limit") || lower.includes("max rate");
}

function isTransientError(message: string): boolean {
	const lower = message.toLowerCase();
	return (
		lower.includes("rate limit") ||
		lower.includes("max rate") ||
		lower.includes("timeout") ||
		lower.includes("econnreset") ||
		lower.includes("fetch failed") ||
		lower.includes("network") ||
		lower.includes("503") ||
		lower.includes("502")
	);
}

function isPermanentError(message: string): boolean {
	const lower = message.toLowerCase();
	return (
		lower.includes("bytecode does not match") ||
		lower.includes("invalid constructor") ||
		lower.includes("does not match") ||
		lower.includes("mismatch")
	);
}

// ---------------------------------------------------------------------------
// Core API calls
// ---------------------------------------------------------------------------

/**
 * Etherscan verifysourcecode endpoint'ine POST gönderir.
 * Başarılı olursa guid döner.
 * "Already verified" durumu ayrı bir ok=false dalıyla işaretlenir.
 */
export async function submitVerification(
	chainId: number,
	params: VerifyParams,
): Promise<SubmitOutcome> {
	const cfg = getNetworkConfig(chainId);
	const apiKey = getApiKey(cfg);

	const body = new URLSearchParams({
		module: "contract",
		action: "verifysourcecode",
		apikey: apiKey,
		contractaddress: params.contractAddress,
		sourceCode: params.sourceCode,
		codeformat: params.codeFormat,
		contractname: params.contractName,
		compilerversion: params.compilerVersion,
		optimizationUsed: String(params.optimizationUsed),
		runs: String(params.runs),
		constructorArguements: params.constructorArguments, // Etherscan'ın typo'su
		...(params.evmVersion ? { evmversion: params.evmVersion } : {}),
		...(params.licenseType ? { licenseType: params.licenseType } : {}),
		...(params.viaIR ? { viaIR: "1" } : {}),
	});

	let json: { status: string; message: string; result: string };

	// V2: chainid URL query parametresi olarak gönderilmeli
	const postUrl = new URL(cfg.apiUrl);
	postUrl.searchParams.set("chainid", String(chainId));

	try {
		const res = await fetch(postUrl.toString(), {
			method: "POST",
			headers: { "Content-Type": "application/x-www-form-urlencoded" },
			body: body.toString(),
			signal: AbortSignal.timeout(30_000),
		});
		json = await res.json() as typeof json;
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		return { ok: false, alreadyVerified: false, error: msg, transient: true };
	}

	console.log("[etherscan-client] verifysourcecode response:", {
		status: json.status,
		message: json.message,
		result: json.result?.substring(0, 80),
	});

	// Rate limit
	if (isRateLimitResponse(json.result)) {
		return {
			ok: false,
			alreadyVerified: false,
			error: json.result,
			transient: true,
		};
	}

	// Already verified – success variant
	if (
		json.result?.toLowerCase().includes("already verified") ||
		json.message?.toLowerCase().includes("already verified")
	) {
		return { ok: false, alreadyVerified: true };
	}

	// API error (status "0")
	if (json.status !== "1") {
		const msg = json.result || json.message || "Unknown Etherscan error";
		return {
			ok: false,
			alreadyVerified: false,
			error: msg,
			transient: !isPermanentError(msg),
		};
	}

	return { ok: true, guid: json.result };
}

/**
 * Etherscan checkverifystatus endpoint'ini poll eder.
 */
export async function checkVerificationStatus(
	chainId: number,
	guid: string,
): Promise<PollOutcome> {
	const cfg = getNetworkConfig(chainId);
	const apiKey = getApiKey(cfg);

	const url = new URL(cfg.apiUrl);
	url.searchParams.set("chainid", String(chainId));
	url.searchParams.set("module", "contract");
	url.searchParams.set("action", "checkverifystatus");
	url.searchParams.set("guid", guid);
	url.searchParams.set("apikey", apiKey);

	let json: { status: string; message: string; result: string };

	try {
		const res = await fetch(url.toString(), {
			signal: AbortSignal.timeout(15_000),
		});
		json = await res.json() as typeof json;
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		return { status: "fail", error: msg, transient: true };
	}

	console.log("[etherscan-client] checkverifystatus response:", {
		status: json.status,
		message: json.message,
		result: json.result?.substring(0, 80),
	});

	const result = (json.result ?? "").toLowerCase();

	if (result.includes("pass") || result.includes("verified")) {
		return { status: "pass" };
	}
	if (result.includes("pending") || result.includes("in queue")) {
		return { status: "pending" };
	}
	if (isRateLimitResponse(json.result)) {
		return { status: "fail", error: json.result, transient: true };
	}

	const errMsg = json.result || json.message || "Verification failed";
	return {
		status: "fail",
		error: errMsg,
		transient: !isPermanentError(errMsg),
	};
}

/**
 * Etherscan'da zaten verified mi? (getabi endpoint ile hızlı kontrol)
 * Verify job başlamadan önce opsiyonel pre-check.
 */
export async function isAlreadyVerified(
	chainId: number,
	contractAddress: string,
): Promise<boolean> {
	const cfg = getNetworkConfig(chainId);
	const apiKey = getApiKey(cfg);

	const url = new URL(cfg.apiUrl);
	url.searchParams.set("chainid", String(chainId));
	url.searchParams.set("module", "contract");
	url.searchParams.set("action", "getabi");
	url.searchParams.set("address", contractAddress);
	url.searchParams.set("apikey", apiKey);

	try {
		const res = await fetch(url.toString(), { signal: AbortSignal.timeout(10_000) });
		const json = await res.json() as { status: string };
		return json.status === "1";
	} catch {
		return false;
	}
}
