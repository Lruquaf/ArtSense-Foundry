/**
 * Prisma Seed – İlk Admin Bootstrap
 *
 * Kullanım:
 *   pnpm db:seed
 *
 * Gerekli env var:
 *   INITIAL_ADMIN_ADDRESS=0x...  (Ethereum adresi)
 *
 * İsteğe bağlı env var:
 *   INITIAL_ADMIN_LABEL="Yavuz - Signer 1"
 *
 * Seed tamamlandıktan sonra INITIAL_ADMIN_ADDRESS'i .env'den kaldırabilirsiniz.
 * Admin yönetimi artık /settings/admin-wallets sayfasından yapılır.
 */

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
	const address = process.env.INITIAL_ADMIN_ADDRESS;

	if (!address) {
		console.error(
			"❌ INITIAL_ADMIN_ADDRESS env var tanımlı değil.\n" +
				"   .env.local veya infra/.env dosyasına ekleyin:\n" +
				"   INITIAL_ADMIN_ADDRESS=0xYourEthereumAddress",
		);
		process.exit(1);
	}

	// Basit Ethereum adres formatı doğrulama
	if (!/^0x[0-9a-fA-F]{40}$/.test(address)) {
		console.error(`❌ Geçersiz Ethereum adresi: ${address}`);
		process.exit(1);
	}

	const normalizedAddress = address.toLowerCase();
	const label = process.env.INITIAL_ADMIN_LABEL ?? "Bootstrap Admin";

	// Zaten aktif admin var mı?
	const existing = await prisma.adminWallet.findFirst({
		where: { isActive: true },
	});

	if (existing) {
		console.log(
			`ℹ️  Zaten ${await prisma.adminWallet.count({ where: { isActive: true } })} aktif admin mevcut. Seed atlandı.`,
		);
		console.log(
			"   Admin yönetimi için: /settings/admin-wallets sayfasını kullanın.",
		);
		return;
	}

	// Aynı adres daha önce deaktive edilmiş olabilir
	const deactivated = await prisma.adminWallet.findUnique({
		where: { address: normalizedAddress },
	});

	if (deactivated) {
		// Yeniden aktive et
		await prisma.adminWallet.update({
			where: { address: normalizedAddress },
			data: {
				isActive: true,
				label,
				deactivatedAt: null,
				deactivatedBy: null,
			},
		});
		console.log(`✅ Admin yeniden aktive edildi: ${normalizedAddress} (${label})`);
	} else {
		// Yeni admin ekle (addedBy = null → bootstrap)
		await prisma.adminWallet.create({
			data: {
				address: normalizedAddress,
				label,
				addedBy: null,
				isActive: true,
			},
		});
		console.log(`✅ İlk admin eklendi: ${normalizedAddress} (${label})`);
	}

	console.log(
		"\n⚠️  Güvenlik hatırlatıcısı: INITIAL_ADMIN_ADDRESS env var'ını\n" +
			"   seed tamamlandıktan sonra .env dosyanızdan kaldırın.\n",
	);
}

main()
	.catch((err) => {
		console.error("❌ Seed hatası:", err);
		process.exit(1);
	})
	.finally(async () => {
		await prisma.$disconnect();
	});
