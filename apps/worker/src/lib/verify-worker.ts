/**
 * Verify Worker – VerifyJob tablosundaki job'ları işler.
 *
 * Her çalışmada:
 *   1. PENDING / FAILED_TRANSIENT (nextRetryAt geçmiş) job'ları al.
 *   2. SUBMITTED / POLLING job'ları al (guid var, poll edilecek).
 *   3. Her job için:
 *      a. PENDING / FAILED_TRANSIENT → constructor args encode → Etherscan submit
 *      b. SUBMITTED / POLLING       → Etherscan status poll
 *   4. Sonucu DB'ye yaz; başarıda KnownContract da güncellenir.
 *
 * Verifier loop startVerifyWorker() ile başlatılır; index.ts'den çağrılır.
 */

import { encodeAbiParameters, keccak256 } from "viem";
import { decodeFunctionData, type Abi } from "viem";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve, dirname } from "node:path";
import {
	getPendingVerifyJobs,
	updateVerifyJobStatus,
	getConstructorArgsForJob,
	createDeployIntent,
	type VerifyJobRow,
	type VerifyStatus,
} from "@fragmented-art/db";
import { getArtSenseFactoryABI, getExplorerBaseUrl } from "@fragmented-art/contracts";
import {
	submitVerification,
	checkVerificationStatus,
	isAlreadyVerified,
} from "./etherscan-client.js";
import { createAlert } from "./alert.js";
import { getWorkerNetwork } from "./config.js";
import {
	fetchTransactionFromEtherscan,
	fetchCodeFromEtherscan,
} from "./etherscan-logs-client.js";

// ---------------------------------------------------------------------------
// Template yükleme
// ---------------------------------------------------------------------------

interface ImmutableRef {
	/** Deployed bytecode içindeki immutable değerin başlangıç byte ofseti */
	start: number;
	/** Immutable değerin byte uzunluğu (genellikle 32) */
	length: number;
}

interface VerifyTemplate {
	contractName: string;
	compilerVersion: string;
	optimizationUsed: 0 | 1;
	runs: number;
	viaIR: boolean;
	evmVersion: string;
	licenseType: string;
	codeFormat: "solidity-single-file" | "solidity-standard-json-input";
	sourceCode: string;
	/**
	 * keccak256 of the runtime bytecode with immutable positions zeroed.
	 * Matches forge artifact deployedBytecode.object (which has zeros at immutable slots).
	 * Use maskImmutables() before comparing against deployed bytecode.
	 */
	deployedBytecodeHash: string;
	/**
	 * Byte positions of immutable variables in the deployed bytecode.
	 * Extracted from forge artifact deployedBytecode.immutableReferences.
	 * Required to normalize deployed bytecode before hash comparison.
	 */
	immutableReferences?: ImmutableRef[];
	constructorAbi: Array<{
		type: string;
		inputs: Array<{ name: string; type: string; components?: unknown[] }>;
	}>;
}

const __dirname = dirname(fileURLToPath(import.meta.url));

const templateCache = new Map<string, VerifyTemplate>();

function loadTemplate(templateName: string): VerifyTemplate {
	if (templateCache.has(templateName)) {
		return templateCache.get(templateName)!;
	}
	const templatePath = resolve(
		__dirname,
		"../../../../packages/contracts/verify-templates",
		`${templateName}.json`,
	);
	const raw = readFileSync(templatePath, "utf-8");
	const tpl = JSON.parse(raw) as VerifyTemplate;
	templateCache.set(templateName, tpl);
	console.log(`[verify-worker] Template loaded: ${templateName} (${tpl.compilerVersion})`);
	return tpl;
}

// ---------------------------------------------------------------------------
// Constructor args encoding
// ---------------------------------------------------------------------------

type RawArgs = Record<string, unknown>;

/**
 * constructorArgsRaw (JSON) + template'deki constructorAbi → hex string (0x'siz).
 * Etherscan'ın "constructorArguments" alanına gider.
 */
function encodeConstructorArgs(rawArgs: RawArgs, template: VerifyTemplate): string {
	const ctorEntry = template.constructorAbi.find((x) => x.type === "constructor");
	if (!ctorEntry) {
		throw new Error("[verify-worker] Template has no constructor ABI entry");
	}

	const paramDef = ctorEntry.inputs[0];
	if (!paramDef || paramDef.type !== "tuple") {
		throw new Error("[verify-worker] Expected single tuple constructor param");
	}

	// JSON'daki string sayıları BigInt'e çevir (uint/int türleri için)
	const components = (paramDef.components ?? []) as Array<{ name: string; type: string }>;
	const tupleValue: Record<string, unknown> = {};
	for (const comp of components) {
		const val = rawArgs[comp.name];
		if (val === undefined || val === null) {
			throw new Error(`[verify-worker] Missing constructor arg: ${comp.name}`);
		}
		if (comp.type.startsWith("uint") || comp.type.startsWith("int")) {
			tupleValue[comp.name] = BigInt(String(val));
		} else if (comp.type === "address[]") {
			const arr = Array.isArray(val) ? val : String(val).split(",").map((s) => s.trim()).filter(Boolean);
			tupleValue[comp.name] = arr;
		} else {
			tupleValue[comp.name] = val;
		}
	}

	const encoded = encodeAbiParameters(
		[{ name: "p", type: "tuple", components: components as Parameters<typeof encodeAbiParameters>[0] }],
		[tupleValue],
	);

	// 0x prefix'ini kaldır
	return encoded.startsWith("0x") ? encoded.slice(2) : encoded;
}

// ---------------------------------------------------------------------------
// Tx input decode (backfill: constructor args yoksa)
// ---------------------------------------------------------------------------

/**
 * Gnosis Safe execTransaction selector.
 * Safe üzerinden deploy edilmiş kontratların outer tx'i bu selector ile başlar.
 * Outer tx decode edilip inner `data` alanı çıkartılır, sonra Factory ABI ile decode edilir.
 */
const SAFE_EXEC_TX_SELECTOR = "0x6a761202";

const SAFE_EXEC_TX_ABI = [
	{
		name: "execTransaction",
		type: "function",
		stateMutability: "payable",
		inputs: [
			{ name: "to", type: "address" },
			{ name: "value", type: "uint256" },
			{ name: "data", type: "bytes" },
			{ name: "operation", type: "uint8" },
			{ name: "safeTxGas", type: "uint256" },
			{ name: "baseGas", type: "uint256" },
			{ name: "gasPrice", type: "uint256" },
			{ name: "gasToken", type: "address" },
			{ name: "refundReceiver", type: "address" },
			{ name: "signatures", type: "bytes" },
		],
		outputs: [{ name: "success", type: "bool" }],
	},
] as const;

/**
 * Factory tx hash'inden InitParams struct'ını decode eder.
 * Backfill senaryosunda constructorArgsRaw yokken kullanılır.
 * Etherscan proxy eth_getTransactionByHash — createPublicClient/getTransaction kaldırıldı.
 *
 * Safe multisig desteği: tx Gnosis Safe execTransaction ise inner `data` alanı
 * çıkartılır ve Factory ABI ile decode edilir.
 */
async function decodeConstructorArgsFromTx(
	txHash: string,
	chainId: number,
): Promise<RawArgs | null> {
	const factoryABI = getArtSenseFactoryABI(getWorkerNetwork());
	if (!factoryABI) {
		console.warn("[verify-worker] Factory ABI not available; cannot decode tx");
		return null;
	}

	try {
		const tx = await fetchTransactionFromEtherscan(chainId, txHash);
		if (!tx?.input) return null;

		let callData = tx.input as `0x${string}`;

		// Gnosis Safe multisig üzerinden deploy: execTransaction inner data'sını çıkart
		if (callData.startsWith(SAFE_EXEC_TX_SELECTOR)) {
			console.log(`[verify-worker] Safe multisig tx detected (${SAFE_EXEC_TX_SELECTOR}); extracting inner call data…`);
			const safeDecoded = decodeFunctionData({
				abi: SAFE_EXEC_TX_ABI as Abi,
				data: callData,
			});
			const innerData = (safeDecoded.args as unknown[])[2] as `0x${string}`;
			if (!innerData || innerData === "0x") {
				console.warn("[verify-worker] Safe tx inner data is empty; cannot decode constructor args");
				return null;
			}
			callData = innerData;
		}

		const decoded = decodeFunctionData({
			abi: factoryABI as Abi,
			data: callData,
		});

		// createArtSense(InitParams p) → decoded.args[0] = InitParams struct
		const initParams = (decoded.args as unknown[])[0] as Record<string, unknown>;
		if (!initParams) return null;

		// BigInt → string (JSON-safe)
		const raw: RawArgs = {};
		for (const [k, v] of Object.entries(initParams)) {
			raw[k] = typeof v === "bigint" ? v.toString() : v;
		}
		return raw;
	} catch (err) {
		console.warn("[verify-worker] decodeConstructorArgsFromTx failed:", err instanceof Error ? err.message : err);
		return null;
	}
}

// ---------------------------------------------------------------------------
// Bytecode verification (opsiyonel guard)
// ---------------------------------------------------------------------------

/**
 * Deployed bytecode'daki immutable pozisyonlarını sıfırlar.
 * Forge artifact'ta bu pozisyonlar zaten 0x00…00'dır; deployed bytecode'da ise
 * constructor'dan gelen gerçek değerler (MAX_SUPPLY vb.) bulunur.
 * Karşılaştırma öncesi her ikisi de aynı "maskelenmiş" forma getirilir.
 */
function maskImmutables(hexCode: string, refs: ImmutableRef[]): string {
	if (refs.length === 0) return hexCode;
	const prefix = hexCode.startsWith("0x") ? "0x" : "";
	const hex = hexCode.startsWith("0x") ? hexCode.slice(2) : hexCode;
	const buf = Buffer.from(hex, "hex");
	for (const { start, length } of refs) {
		buf.fill(0, start, start + length);
	}
	return prefix + buf.toString("hex");
}

/**
 * Deployed bytecode hash'ini Etherscan proxy üzerinden doğrular.
 * Etherscan proxy eth_getCode — createPublicClient/client.getCode kaldırıldı.
 *
 * immutableReferences: ArtSenseV3 gibi immutable state variable'ları olan
 * kontratlar için her deployment farklı bytecode üretir (MAX_SUPPLY vb. baked-in).
 * Bu nedenle karşılaştırma öncesi immutable pozisyonları sıfırlanır (maskImmutables).
 * deployedBytecodeHash, forge artifact bytecode'unun (sıfırlı immutable'larla) hash'idir.
 */
async function verifyBytecodeHash(
	artSenseAddress: string,
	template: VerifyTemplate,
	chainId: number,
): Promise<boolean> {
	try {
		const code = await fetchCodeFromEtherscan(chainId, artSenseAddress);
		if (!code) return false;

		const refs = template.immutableReferences ?? [];
		const maskedCode = maskImmutables(code, refs);
		const actualHash = keccak256(maskedCode as `0x${string}`);

		if (actualHash !== template.deployedBytecodeHash) {
			console.warn(
				`[verify-worker] Bytecode mismatch for ${artSenseAddress}: expected ${template.deployedBytecodeHash}, got ${actualHash}${refs.length > 0 ? ` (${refs.length} immutable positions masked)` : ""}`,
			);
			return false;
		}
		return true;
	} catch (err) {
		console.warn("[verify-worker] verifyBytecodeHash failed:", err instanceof Error ? err.message : err);
		return false;
	}
}

// ---------------------------------------------------------------------------
// Backoff
// ---------------------------------------------------------------------------

const BACKOFF_SCHEDULE_MS = [
	30_000,         // retryCount 1 → 30s
	2 * 60_000,     // retryCount 2 → 2m
	10 * 60_000,    // retryCount 3 → 10m
	30 * 60_000,    // retryCount 4 → 30m
];

function nextRetryAt(retryCount: number): Date | null {
	const idx = Math.min(retryCount - 1, BACKOFF_SCHEDULE_MS.length - 1);
	const ms = BACKOFF_SCHEDULE_MS[idx] ?? BACKOFF_SCHEDULE_MS.at(-1)!;
	return new Date(Date.now() + ms);
}

const MAX_RETRIES = BACKOFF_SCHEDULE_MS.length + 1; // 5

// ---------------------------------------------------------------------------
// Job processing
// ---------------------------------------------------------------------------

async function processJob(job: VerifyJobRow): Promise<void> {
	const { id, chainId, artSenseAddress, artSenseTemplate, txHash, status, etherscanGuid, retryCount } = job;
	const logPrefix = `[verify-worker] ${artSenseAddress.slice(0, 10)}...`;

	// --- SUBMITTED / POLLING: sadece Etherscan poll ---
	if ((status === "SUBMITTED" || status === "POLLING") && etherscanGuid) {
		console.log(`${logPrefix} Polling guid: ${etherscanGuid}`);
		const pollResult = await checkVerificationStatus(chainId, etherscanGuid);

		if (pollResult.status === "pass") {
			const etherscanUrl = etherscanUrl_(chainId, artSenseAddress);
			console.log(`${logPrefix} ✅ Verified! ${etherscanUrl}`);
			await updateVerifyJobStatus(id, { status: "VERIFIED", etherscanUrl });
		} else if (pollResult.status === "pending") {
			console.log(`${logPrefix} Still pending in queue…`);
			await updateVerifyJobStatus(id, {
				status: "POLLING",
				nextRetryAt: new Date(Date.now() + 30_000),
			});
		} else {
			// fail
			const newRetry = retryCount + 1;
			if (!pollResult.transient || newRetry >= MAX_RETRIES) {
				console.error(`${logPrefix} ❌ Permanent failure: ${pollResult.error}`);
				await updateVerifyJobStatus(id, { status: "FAILED_PERMANENT", lastError: pollResult.error });
				createAlert({
					type: "operational",
					severity: "high",
					code: "verify_failed_permanent",
					message: `Etherscan verify kalıcı başarısız: ${artSenseAddress}`,
					metadata: { chainId, artSenseAddress, template: artSenseTemplate, error: pollResult.error },
				}).catch((err) => console.error("[verify-worker] createAlert error:", err));
			} else {
				console.warn(`${logPrefix} ⚠️  Transient poll error (retry ${newRetry}): ${pollResult.error}`);
				await updateVerifyJobStatus(id, {
					status: "FAILED_TRANSIENT",
					lastError: pollResult.error,
					nextRetryAt: nextRetryAt(newRetry),
				});
			}
		}
		return;
	}

	// --- PENDING / FAILED_TRANSIENT: submit ---

	// 0. Pre-check: zaten verify edilmiş mi?
	const alreadyDone = await isAlreadyVerified(chainId, artSenseAddress);
	if (alreadyDone) {
		console.log(`${logPrefix} Already verified on Etherscan (pre-check).`);
		await updateVerifyJobStatus(id, {
			status: "ALREADY_VERIFIED",
			etherscanUrl: etherscanUrl_(chainId, artSenseAddress),
		});
		return;
	}

	// 1. Template yükle
	let template: VerifyTemplate;
	try {
		template = loadTemplate(artSenseTemplate);
	} catch (err) {
		console.error(`${logPrefix} ❌ Cannot load template '${artSenseTemplate}':`, err);
		await updateVerifyJobStatus(id, {
			status: "FAILED_PERMANENT",
			lastError: `Template not found: ${artSenseTemplate}`,
		});
		return;
	}

	// 2. Constructor args al / decode et
	let rawArgs: RawArgs | null = null;

	if (job.deployIntentId) {
		rawArgs = await getConstructorArgsForJob(job.deployIntentId);
	}

	if (!rawArgs) {
		console.log(`${logPrefix} No DeployIntent; decoding from tx ${txHash}…`);
		rawArgs = await decodeConstructorArgsFromTx(txHash, chainId);

		if (rawArgs) {
			// Backfill için DeployIntent kaydet ve job'a bağla
			const intentId = await createDeployIntent({
				chainId,
				artSenseTemplate,
				constructorArgsRaw: rawArgs,
				txHash,
				artSenseAddress,
				source: "backfill",
			});
			console.log(`${logPrefix} Created backfill DeployIntent: ${intentId}`);
		}
	}

	if (!rawArgs) {
		const newRetry = retryCount + 1;
		if (newRetry >= MAX_RETRIES) {
			const lastError = "Cannot decode constructor args from tx";
			console.error(`${logPrefix} ❌ Cannot get constructor args after ${newRetry} attempts`);
			await updateVerifyJobStatus(id, { status: "FAILED_PERMANENT", lastError });
			createAlert({
				type: "operational",
				severity: "high",
				code: "verify_failed_permanent",
				message: `Etherscan verify kalıcı başarısız: ${artSenseAddress}`,
				metadata: { chainId, artSenseAddress, template: artSenseTemplate, error: lastError },
			}).catch((err) => console.error("[verify-worker] createAlert error:", err));
		} else {
			await updateVerifyJobStatus(id, {
				status: "FAILED_TRANSIENT",
				lastError: "Constructor args decode failed; will retry",
				nextRetryAt: nextRetryAt(newRetry),
			});
		}
		return;
	}

	// 3. Constructor args encode
	let constructorArguments: string;
	try {
		constructorArguments = encodeConstructorArgs(rawArgs, template);
	} catch (err) {
		console.error(`${logPrefix} ❌ Encoding error:`, err);
		await updateVerifyJobStatus(id, {
			status: "FAILED_PERMANENT",
			lastError: err instanceof Error ? err.message : String(err),
		});
		return;
	}

	// 4. Bytecode hash check (opsiyonel – mismatch varsa erken çık)
	const bytecodeOk = await verifyBytecodeHash(artSenseAddress, template, chainId);
	if (!bytecodeOk) {
		const lastError = "Deployed bytecode hash does not match template. Check compiler settings or template version.";
		console.error(`${logPrefix} ❌ Bytecode hash mismatch; wrong template or contract. Skipping verify.`);
		await updateVerifyJobStatus(id, { status: "FAILED_PERMANENT", lastError });
		createAlert({
			type: "operational",
			severity: "high",
			code: "verify_failed_permanent",
			message: `Etherscan verify kalıcı başarısız (bytecode mismatch): ${artSenseAddress}`,
			metadata: { chainId, artSenseAddress, template: artSenseTemplate, error: lastError },
		}).catch((err) => console.error("[verify-worker] createAlert error:", err));
		return;
	}

	// 5. Etherscan'a gönder
	console.log(`${logPrefix} Submitting to Etherscan (chain ${chainId})…`);
	const submitResult = await submitVerification(chainId, {
		contractAddress: artSenseAddress,
		sourceCode: template.sourceCode,
		codeFormat: template.codeFormat,
		contractName: template.contractName,
		compilerVersion: template.compilerVersion,
		optimizationUsed: template.optimizationUsed,
		runs: template.runs,
		constructorArguments,
		evmVersion: template.evmVersion,
		licenseType: template.licenseType,
		viaIR: template.viaIR,
	});

	if (!submitResult.ok && submitResult.alreadyVerified) {
		console.log(`${logPrefix} Already verified (Etherscan response).`);
		await updateVerifyJobStatus(id, {
			status: "ALREADY_VERIFIED",
			etherscanUrl: etherscanUrl_(chainId, artSenseAddress),
		});
		return;
	}

	if (!submitResult.ok) {
		const newRetry = retryCount + 1;
		if (!submitResult.transient || newRetry >= MAX_RETRIES) {
			console.error(`${logPrefix} ❌ Submit permanent failure: ${submitResult.error}`);
			await updateVerifyJobStatus(id, {
				status: "FAILED_PERMANENT",
				lastError: submitResult.error,
			});
			createAlert({
				type: "operational",
				severity: "high",
				code: "verify_failed_permanent",
				message: `Etherscan verify kalıcı başarısız (submit): ${artSenseAddress}`,
				metadata: { chainId, artSenseAddress, template: artSenseTemplate, error: submitResult.error },
			}).catch((err) => console.error("[verify-worker] createAlert error:", err));
		} else {
			console.warn(`${logPrefix} ⚠️  Submit transient error (retry ${newRetry}): ${submitResult.error}`);
			await updateVerifyJobStatus(id, {
				status: "FAILED_TRANSIENT",
				lastError: submitResult.error,
				nextRetryAt: nextRetryAt(newRetry),
			});
		}
		return;
	}

	// 6. guid kaydedildi; polling bekleniyor
	console.log(`${logPrefix} Submitted. guid: ${submitResult.guid}. Polling next run.`);
	await updateVerifyJobStatus(id, {
		status: "SUBMITTED",
		etherscanGuid: submitResult.guid,
		nextRetryAt: new Date(Date.now() + 30_000),
	});
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function etherscanUrl_(chainId: number, address: string): string {
	const base = getExplorerBaseUrl(chainId);
	return `${base}/address/${address}#code`;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

let verifyWorkerRunning = false;

export async function runVerifyWorkerOnce(): Promise<void> {
	if (verifyWorkerRunning) {
		console.log("[verify-worker] Previous run still in progress; skipping");
		return;
	}
	verifyWorkerRunning = true;
	try {
		const jobs = await getPendingVerifyJobs(5);
		if (jobs.length === 0) return;

		console.log(`[verify-worker] Processing ${jobs.length} job(s)…`);
		for (const job of jobs) {
			try {
				await processJob(job);
			} catch (err) {
				console.error(`[verify-worker] Unexpected error for job ${job.id}:`, err);
				await updateVerifyJobStatus(job.id, {
					status: "FAILED_TRANSIENT",
					lastError: err instanceof Error ? err.message : String(err),
					nextRetryAt: nextRetryAt((job.retryCount ?? 0) + 1),
				}).catch(() => {});
			}
		}
	} finally {
		verifyWorkerRunning = false;
	}
}

/**
 * Verify worker'ı periyodik çalıştırır.
 * index.ts'den çağrılır; interval varsayılan 60 saniye.
 */
export function startVerifyWorker(intervalMs = 60_000): void {
	console.log(`[verify-worker] Started (interval: ${intervalMs / 1000}s)`);

	// İlk çalıştırma 10 saniye gecikme (startup sırası için)
	setTimeout(() => {
		runVerifyWorkerOnce().catch((e) =>
			console.error("[verify-worker] Initial run error:", e),
		);
	}, 10_000);

	setInterval(() => {
		runVerifyWorkerOnce().catch((e) =>
			console.error("[verify-worker] Interval run error:", e),
		);
	}, intervalMs);
}
