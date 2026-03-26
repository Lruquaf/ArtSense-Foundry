import { prisma } from "./client.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type VerifyStatus =
	| "PENDING"
	| "SUBMITTED"
	| "POLLING"
	| "VERIFIED"
	| "ALREADY_VERIFIED"
	| "FAILED_TRANSIENT"
	| "FAILED_PERMANENT";

export interface VerifyJobRow {
	id: string;
	chainId: number;
	artSenseAddress: string;
	artSenseTemplate: string;
	txHash: string;
	status: string;
	etherscanGuid: string | null;
	retryCount: number;
	deployIntentId: string | null;
}

// ---------------------------------------------------------------------------
// DeployIntent
// ---------------------------------------------------------------------------

export interface CreateDeployIntentInput {
	chainId: number;
	artSenseTemplate: string;
	constructorArgsRaw: Record<string, unknown>;
	/** Safe proposal hash – form akışında dolar, backfill'de null */
	safeTxHash?: string;
	/** On-chain execute tx hash – sonradan linkDeployIntentToTx ile dolar */
	txHash?: string;
	artSenseAddress?: string;
	/** "form" = factory/page.tsx formu, "backfill" = tx decode */
	source?: "form" | "backfill";
}

/** Yeni bir DeployIntent kaydı oluşturur; oluşturulan kaydın id'sini döner. */
export async function createDeployIntent(
	input: CreateDeployIntentInput,
): Promise<string> {
	const intent = await prisma.deployIntent.create({
		data: {
			chainId: input.chainId,
			artSenseTemplate: input.artSenseTemplate,
			constructorArgsRaw: input.constructorArgsRaw as object,
			safeTxHash: input.safeTxHash ?? null,
			txHash: input.txHash?.toLowerCase() ?? null,
			artSenseAddress: input.artSenseAddress?.toLowerCase() ?? null,
			source: input.source ?? "form",
		},
	});
	return intent.id;
}

/**
 * Mevcut DeployIntent'e on-chain txHash ve/veya artSenseAddress ekler.
 * ArtSenseCreated event'i geldiğinde çağrılır.
 */
export async function linkDeployIntentToTx(
	intentId: string,
	updates: { txHash?: string; artSenseAddress?: string },
): Promise<void> {
	await prisma.deployIntent.update({
		where: { id: intentId },
		data: {
			txHash: updates.txHash?.toLowerCase(),
			artSenseAddress: updates.artSenseAddress?.toLowerCase(),
		},
	});
}

/**
 * txHash üzerinden DeployIntent'i bul.
 * Webhook handler'ın ArtSenseCreated event'ini aldığında çağrılır.
 */
export async function findDeployIntentByTxHash(txHash: string): Promise<{
	id: string;
	constructorArgsRaw: unknown;
	artSenseTemplate: string;
} | null> {
	return prisma.deployIntent.findFirst({
		where: { txHash: txHash.toLowerCase() },
		select: { id: true, constructorArgsRaw: true, artSenseTemplate: true },
	});
}

/**
 * safeTxHash üzerinden DeployIntent'i bul.
 * Safe execute tx'i on-chain'e düştükten sonra eşleştirme için kullanılır.
 */
export async function findDeployIntentBySafeTxHash(safeTxHash: string): Promise<{
	id: string;
	constructorArgsRaw: unknown;
	artSenseTemplate: string;
} | null> {
	return prisma.deployIntent.findFirst({
		where: { safeTxHash: safeTxHash.toLowerCase() },
		select: { id: true, constructorArgsRaw: true, artSenseTemplate: true },
	});
}

// ---------------------------------------------------------------------------
// VerifyJob
// ---------------------------------------------------------------------------

/**
 * Yeni bir VerifyJob oluşturur.
 * (chainId, artSenseAddress) çifti üzerinde UNIQUE constraint var;
 * aynı kontrat için tekrar çağrılırsa { created: false } döner.
 */
export async function enqueueVerifyJob(input: {
	chainId: number;
	artSenseAddress: string;
	artSenseTemplate: string;
	txHash: string;
	deployIntentId?: string;
}): Promise<{ created: boolean }> {
	try {
		await prisma.verifyJob.create({
			data: {
				chainId: input.chainId,
				artSenseAddress: input.artSenseAddress.toLowerCase(),
				artSenseTemplate: input.artSenseTemplate,
				txHash: input.txHash.toLowerCase(),
				status: "PENDING" satisfies VerifyStatus,
				deployIntentId: input.deployIntentId ?? null,
			},
		});
		return { created: true };
	} catch (err: unknown) {
		const msg = err instanceof Error ? err.message : String(err);
		if (msg.includes("Unique constraint") || msg.includes("unique constraint")) {
			return { created: false };
		}
		throw err;
	}
}

/**
 * Worker'ın işleyeceği job'ları döner.
 * PENDING ve FAILED_TRANSIENT için nextRetryAt kontrolü yapılır.
 * SUBMITTED ve POLLING'ler (guid var, poll edilecek) de dahildir.
 */
export async function getPendingVerifyJobs(limit = 5): Promise<VerifyJobRow[]> {
	const now = new Date();
	return prisma.verifyJob.findMany({
		where: {
			status: { in: ["PENDING", "FAILED_TRANSIENT", "SUBMITTED", "POLLING"] },
			OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
		},
		orderBy: { createdAt: "asc" },
		take: limit,
		select: {
			id: true,
			chainId: true,
			artSenseAddress: true,
			artSenseTemplate: true,
			txHash: true,
			status: true,
			etherscanGuid: true,
			retryCount: true,
			deployIntentId: true,
		},
	});
}

/**
 * DeployIntent'ten constructor args'ı getir.
 */
export async function getConstructorArgsForJob(
	deployIntentId: string,
): Promise<Record<string, unknown> | null> {
	const intent = await prisma.deployIntent.findUnique({
		where: { id: deployIntentId },
		select: { constructorArgsRaw: true },
	});
	if (!intent) return null;
	return intent.constructorArgsRaw as Record<string, unknown>;
}

/**
 * VerifyJob durumunu günceller.
 * VERIFIED veya ALREADY_VERIFIED olduğunda KnownContract tablosu da atomik olarak güncellenir.
 */
export async function updateVerifyJobStatus(
	jobId: string,
	update: {
		status: VerifyStatus;
		etherscanGuid?: string;
		/** Verify başarılıysa Etherscan URL'i */
		etherscanUrl?: string;
		lastError?: string;
		nextRetryAt?: Date | null;
	},
): Promise<void> {
	const isSuccess =
		update.status === "VERIFIED" || update.status === "ALREADY_VERIFIED";

	if (isSuccess && update.etherscanUrl) {
		// Atomik güncelleme: job + known_contracts
		const job = await prisma.verifyJob.findUnique({
			where: { id: jobId },
			select: { artSenseAddress: true, retryCount: true },
		});
		await prisma.$transaction([
			prisma.verifyJob.update({
				where: { id: jobId },
				data: {
					status: update.status,
					etherscanGuid: update.etherscanGuid,
					etherscanUrl: update.etherscanUrl,
					lastError: null,
					nextRetryAt: null,
				},
			}),
			...(job
				? [
						prisma.knownContract.updateMany({
							where: { address: job.artSenseAddress },
							data: {
								verificationStatus: update.status,
								etherscanUrl: update.etherscanUrl,
							},
						}),
					]
				: []),
		]);
	} else {
		const currentJob = await prisma.verifyJob.findUnique({
			where: { id: jobId },
			select: { retryCount: true },
		});
		await prisma.verifyJob.update({
			where: { id: jobId },
			data: {
				status: update.status,
				etherscanGuid: update.etherscanGuid ?? undefined,
				etherscanUrl: update.etherscanUrl ?? undefined,
				lastError: update.lastError ?? null,
				retryCount:
					update.status === "FAILED_TRANSIENT"
						? (currentJob?.retryCount ?? 0) + 1
						: undefined,
				nextRetryAt: update.nextRetryAt ?? undefined,
			},
		});
	}
}

/**
 * FAILED_PERMANENT veya herhangi bir statüdeki VerifyJob'u PENDING'e sıfırlar.
 * Yanlış template / bytecode mismatch gibi hatalar düzeltildikten sonra
 * manual retry için kullanılır.
 *
 * @returns Güncellenen kayıt sayısı (0 = job bulunamadı)
 */
export async function resetVerifyJob(
	chainId: number,
	artSenseAddress: string,
): Promise<number> {
	const result = await prisma.verifyJob.updateMany({
		where: {
			chainId,
			artSenseAddress: artSenseAddress.toLowerCase(),
		},
		data: {
			status: "PENDING" satisfies VerifyStatus,
			retryCount: 0,
			etherscanGuid: null,
			lastError: null,
			nextRetryAt: null,
		},
	});
	return result.count;
}

/** Belirli bir kontrat için VerifyJob durumunu döner (frontend için). */
export async function getVerifyJobStatus(
	chainId: number,
	artSenseAddress: string,
): Promise<{ status: string; etherscanUrl: string | null } | null> {
	return prisma.verifyJob.findUnique({
		where: {
			chainId_artSenseAddress: {
				chainId,
				artSenseAddress: artSenseAddress.toLowerCase(),
			},
		},
		select: { status: true, etherscanUrl: true },
	});
}
