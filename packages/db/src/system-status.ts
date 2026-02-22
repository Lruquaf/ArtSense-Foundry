import { prisma } from "./client.js";

/**
 * SystemStatus - Webhook ve backfill hata durumlarını takip eder
 * Tek satırlık tablo (id = "default")
 */

export interface SystemStatusData {
	webhookLastErrorAt: Date | null;
	webhookLastError: string | null;
	backfillLastErrorAt: Date | null;
	backfillLastError: string | null;
}

/**
 * SystemStatus'u alır veya varsayılan değerlerle oluşturur
 */
export async function getSystemStatus(): Promise<SystemStatusData> {
	const status = await prisma.systemStatus.findUnique({
		where: { id: "default" },
	});

	if (!status) {
		// İlk kez çağrılıyorsa oluştur
		const created = await prisma.systemStatus.create({
			data: {
				id: "default",
				webhookLastErrorAt: null,
				webhookLastError: null,
				backfillLastErrorAt: null,
				backfillLastError: null,
			},
		});
		return {
			webhookLastErrorAt: created.webhookLastErrorAt,
			webhookLastError: created.webhookLastError,
			backfillLastErrorAt: created.backfillLastErrorAt,
			backfillLastError: created.backfillLastError,
		};
	}

	return {
		webhookLastErrorAt: status.webhookLastErrorAt,
		webhookLastError: status.webhookLastError,
		backfillLastErrorAt: status.backfillLastErrorAt,
		backfillLastError: status.backfillLastError,
	};
}

/**
 * Webhook hatası kaydedilir
 */
export async function setWebhookError(
	errorMessage?: string,
	errorAt: Date = new Date(),
): Promise<void> {
	await prisma.systemStatus.upsert({
		where: { id: "default" },
		update: {
			webhookLastErrorAt: errorAt,
			webhookLastError: errorMessage ?? null,
		},
		create: {
			id: "default",
			webhookLastErrorAt: errorAt,
			webhookLastError: errorMessage ?? null,
			backfillLastErrorAt: null,
			backfillLastError: null,
		},
	});
}

/**
 * Webhook başarılı olduğunda hatayı temizle
 */
export async function clearWebhookError(): Promise<void> {
	await prisma.systemStatus.upsert({
		where: { id: "default" },
		update: {
			webhookLastErrorAt: null,
			webhookLastError: null,
		},
		create: {
			id: "default",
			webhookLastErrorAt: null,
			webhookLastError: null,
			backfillLastErrorAt: null,
			backfillLastError: null,
		},
	});
}

/**
 * Backfill hatası kaydedilir
 */
export async function setBackfillError(
	errorMessage?: string,
	errorAt: Date = new Date(),
): Promise<void> {
	await prisma.systemStatus.upsert({
		where: { id: "default" },
		update: {
			backfillLastErrorAt: errorAt,
			backfillLastError: errorMessage ?? null,
		},
		create: {
			id: "default",
			webhookLastErrorAt: null,
			webhookLastError: null,
			backfillLastErrorAt: errorAt,
			backfillLastError: errorMessage ?? null,
		},
	});
}

/**
 * Backfill başarılı olduğunda hatayı temizle
 */
export async function clearBackfillError(): Promise<void> {
	await prisma.systemStatus.upsert({
		where: { id: "default" },
		update: {
			backfillLastErrorAt: null,
			backfillLastError: null,
		},
		create: {
			id: "default",
			webhookLastErrorAt: null,
			webhookLastError: null,
			backfillLastErrorAt: null,
			backfillLastError: null,
		},
	});
}
