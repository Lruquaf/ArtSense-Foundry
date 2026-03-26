import { randomBytes, randomUUID } from "crypto";
import { prisma } from "./client.js";
import type { AdminWallet } from "@prisma/client";

// ─── Types ───────────────────────────────────────────────────────────────────

export type { AdminWallet };

export interface AdminWalletRow {
	id: string;
	address: string;
	label: string;
	addedBy: string | null;
	isActive: boolean;
	deactivatedAt: Date | null;
	deactivatedBy: string | null;
	createdAt: Date;
	updatedAt: Date;
}

// ─── Admin Yönetimi ──────────────────────────────────────────────────────────

/** Tüm aktif admin cüzdanlarını döndürür. */
export async function getActiveAdmins(): Promise<AdminWalletRow[]> {
	return prisma.adminWallet.findMany({
		where: { isActive: true },
		orderBy: { createdAt: "asc" },
	});
}

/** Adrese göre admin kaydını döndürür (aktif veya pasif). */
export async function getAdminByAddress(
	address: string,
): Promise<AdminWalletRow | null> {
	return prisma.adminWallet.findUnique({
		where: { address: address.toLowerCase() },
	});
}

/**
 * Verilen adres aktif bir admin mi?
 * Her auth kontrolünde çağrılır – revocation için kritik.
 */
export async function isActiveAdmin(address: string): Promise<boolean> {
	const admin = await prisma.adminWallet.findFirst({
		where: {
			address: address.toLowerCase(),
			isActive: true,
		},
		select: { id: true },
	});
	return admin !== null;
}

/** Aktif admin sayısını döndürür (son admin koruması için). */
export async function getActiveAdminCount(): Promise<number> {
	return prisma.adminWallet.count({
		where: { isActive: true },
	});
}

/**
 * Yeni admin cüzdan ekler.
 * @param address - Ethereum adresi (lowercase'e çevrilir)
 * @param label   - Görünen isim (örn. "Yavuz - Signer 1")
 * @param addedBy - Ekleyen admin adresi (bootstrap için null)
 */
export async function addAdminWallet(
	address: string,
	label: string,
	addedBy: string | null = null,
): Promise<AdminWalletRow> {
	return prisma.adminWallet.create({
		data: {
			address: address.toLowerCase(),
			label,
			addedBy: addedBy ? addedBy.toLowerCase() : null,
			isActive: true,
		},
	});
}

/**
 * Admin'i deaktive eder (DB'den silmez, isActive=false yapar).
 * Anında session revocation: sonraki isActiveAdmin() çağrısı false döner.
 */
export async function deactivateAdminWallet(
	address: string,
	deactivatedBy: string,
): Promise<AdminWalletRow> {
	return prisma.adminWallet.update({
		where: { address: address.toLowerCase() },
		data: {
			isActive: false,
			deactivatedAt: new Date(),
			deactivatedBy: deactivatedBy.toLowerCase(),
		},
	});
}

// ─── SIWE Nonce Yönetimi ─────────────────────────────────────────────────────

const NONCE_TTL_MS = 5 * 60 * 1000; // 5 dakika

/**
 * Verilen adres için tek kullanımlık SIWE nonce üretir ve DB'ye kaydeder.
 * @returns Üretilen nonce string'i
 */
export async function createSiweNonce(address: string): Promise<string> {
	const nonce = randomBytes(16).toString("hex");
	const expiresAt = new Date(Date.now() + NONCE_TTL_MS);

	await prisma.siweNonce.create({
		data: {
			address: address.toLowerCase(),
			nonce,
			expiresAt,
		},
	});

	return nonce;
}

/**
 * Nonce'u doğrular ve tek seferlik garantisi için DB'den siler.
 * @returns true → nonce geçerli ve tüketildi; false → geçersiz veya süresi dolmuş
 */
export async function consumeSiweNonce(
	address: string,
	nonce: string,
): Promise<boolean> {
	const record = await prisma.siweNonce.findFirst({
		where: {
			address: address.toLowerCase(),
			nonce,
			expiresAt: { gt: new Date() },
			usedAt: null,
		},
	});

	if (!record) return false;

	// Tekrar kullanımı engellemek için usedAt'i işaretle ve sil
	await prisma.siweNonce.delete({
		where: { id: record.id },
	});

	return true;
}

/**
 * Süresi dolmuş nonce kayıtlarını temizler.
 * Worker'da cron job ile düzenli çağrılır (10 dakikada bir).
 */
export async function cleanExpiredNonces(): Promise<void> {
	await prisma.siweNonce.deleteMany({
		where: { expiresAt: { lt: new Date() } },
	});
}

// ─── Bootstrap ───────────────────────────────────────────────────────────────

/**
 * Hiç aktif admin yoksa INITIAL_ADMIN_ADDRESS env var'dan ilk admini ekler.
 * Uygulama başlangıcında çağrılabilir.
 * @returns true → bootstrap yapıldı; false → zaten admin var
 */
export async function bootstrapInitialAdmin(): Promise<boolean> {
	const count = await getActiveAdminCount();
	if (count > 0) return false;

	const address = process.env.INITIAL_ADMIN_ADDRESS;
	if (!address) {
		console.warn(
			"[auth] Hiç admin yok ve INITIAL_ADMIN_ADDRESS env var tanımlı değil! " +
				"İlk admini seed ile ekleyin: pnpm db:seed",
		);
		return false;
	}

	const label =
		process.env.INITIAL_ADMIN_LABEL ?? "Bootstrap Admin";

	await addAdminWallet(address, label, null);
	console.log(
		`[auth] Bootstrap: İlk admin eklendi → ${address} (${label}). ` +
			"INITIAL_ADMIN_ADDRESS env var'ını kaldırabilirsiniz.",
	);
	return true;
}
