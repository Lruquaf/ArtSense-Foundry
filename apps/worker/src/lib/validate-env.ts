/**
 * Worker Startup Env Doğrulaması – E-07 + BUL-009
 *
 * Worker başlamadan önce kritik yapılandırma değişkenlerini doğrular.
 * Eksik veya geçersiz değer varsa net bir hata mesajıyla process.exit(1) çağırır.
 * Bu sayede "sessiz yanlış konfigürasyon" riski ortadan kalkar.
 *
 * Kurallar:
 *  - Her ortamda zorunlu: DATABASE_URL, JWT_SECRET, ALCHEMY_API_KEY, THIRDWEB_CLIENT_ID
 *  - Yalnızca production'da zorunlu: CORS_ORIGIN (BUL-009)
 *  - JWT_SECRET < 32 karakter: her ortamda hata (kriptografik güvensizlik)
 */

const IS_PROD = process.env.NODE_ENV === "production";

interface EnvCheck {
	/** Ortam değişkeni adı */
	key: string;
	/** Kullanıcıya gösterilecek açıklama */
	description: string;
	/** Her ortamda zorunlu */
	required?: boolean;
	/** Yalnızca production'da zorunlu */
	productionRequired?: boolean;
	/** Ek doğrulama; hata varsa mesaj döner */
	validate?: (value: string) => string | undefined;
}

const CHECKS: EnvCheck[] = [
	{
		key: "DATABASE_URL",
		description: "PostgreSQL bağlantı dizesi (örn: postgresql://user:pass@host:5432/db)",
		required: true,
	},
	{
		key: "JWT_SECRET",
		description: "JWT imzalama anahtarı — en az 32 karakter. Üretmek için: openssl rand -hex 64",
		required: true,
		validate: (v) =>
			v.length < 32
				? `Minimum 32 karakter gerekli (mevcut: ${v.length} karakter). Üretmek için: openssl rand -hex 64`
				: undefined,
	},
	{
		key: "ALCHEMY_API_KEY",
		description: "Alchemy RPC API anahtarı (backfill, event decode)",
		required: true,
	},
	{
		key: "THIRDWEB_CLIENT_ID",
		description: "Thirdweb istemci kimliği",
		required: true,
	},
	{
		// BUL-009: Ayarlanmazsa prod'da CORS_ORIGIN='http://localhost:5173' kalır → tüm dashboard
		// API çağrıları 403 ile reddedilir.
		key: "CORS_ORIGIN",
		description:
			"Dashboard CORS origin — production'da zorunlu (örn: https://dashboard.artsense.xyz)",
		productionRequired: true,
	},
];

export function validateEnv(): void {
	const errors: string[] = [];

	for (const check of CHECKS) {
		const isRequired = check.required || (check.productionRequired && IS_PROD);
		const value = process.env[check.key];

		if (isRequired && !value?.trim()) {
			errors.push(`  ✗ ${check.key} — ${check.description}`);
			continue;
		}

		if (value?.trim() && check.validate) {
			const validationError = check.validate(value.trim());
			if (validationError) {
				errors.push(`  ✗ ${check.key} — ${validationError}`);
			}
		}
	}

	// NODE_ENV kontrolü: belirtilmemişse uyar (production davranışları aktif olmayabilir)
	if (!process.env.NODE_ENV) {
		console.warn(
			"[validate-env] ⚠️  NODE_ENV ayarlanmamış. Production davranışları (güvenlik başlıkları, " +
			"hata gizleme, rate limit) aktif olmayabilir. NODE_ENV=production önerilir.",
		);
	}

	// BUL-009: Dev'de CORS_ORIGIN yoksa bilgilendirici uyarı (hata değil)
	if (!IS_PROD && !process.env.CORS_ORIGIN) {
		console.warn(
			"[validate-env] ℹ️  CORS_ORIGIN ayarlanmamış — geliştirme ortamında 'http://localhost:5173' " +
			"varsayılanı kullanılıyor. Production'da CORS_ORIGIN zorunludur.",
		);
	}

	if (errors.length > 0) {
		console.error(
			`\n[validate-env] ❌ Kritik yapılandırma hatası — worker başlatılamıyor ` +
			`(${errors.length} eksik/geçersiz değişken):\n`,
		);
		for (const err of errors) {
			console.error(err);
		}
		console.error(
			"\nYukarıdaki değişkenleri apps/worker/.env.local veya infra/.env dosyasına ekleyin.\n",
		);
		process.exit(1);
	}

	const env = IS_PROD ? "production" : (process.env.NODE_ENV ?? "unknown");
	console.log(`[validate-env] ✅ Env doğrulaması geçti (${env})`);
}
