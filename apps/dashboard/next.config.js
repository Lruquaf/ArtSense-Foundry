import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isDev = process.env.NODE_ENV === "development";

// Build time'da NEXT_PUBLIC_APP_URL'e bak.
// Docker dev ortamında next build NODE_ENV=production ile çalışır ama uygulama
// HTTP localhost'ta serve edilir. upgrade-insecure-requests ve HSTS HTTP bağlantılarını
// HTTPS'e yükseltir → sunucu HTTP'de olduğundan "Failed to fetch" hatası alınır.
// Bu yüzden NODE_ENV değil, gerçek origin protokolüne bakıyoruz.
const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:5173";
const isHttpOrigin = appUrl.startsWith("http://");

// Worker API URL'i build-time'da CSP'ye gömülür (NEXT_PUBLIC_ prefix ile bundle'a girer)
const workerApiUrl = process.env.NEXT_PUBLIC_API_URL ?? "";

/**
 * Güvenlik HTTP Başlıkları – BUL-005
 *
 * Dev (NODE_ENV=development):
 *  - HSTS YOK  → localhost HTTP'yi bozmaz
 *  - CSP gevşek → webpack HMR (unsafe-eval), hot style injection (unsafe-inline) çalışır
 *  - connect-src: tüm localhost portları + ws/wss
 *
 * Prod (NODE_ENV=production):
 *  - Tam HSTS (2 yıl, preload)
 *  - Sıkı CSP; unsafe-eval yok, upgrade-insecure-requests var
 *  - connect-src: yalnızca bilinen harici servisler
 *
 * NOT: Content-Security-Policy burada başlangıç noktasıdır.
 * 'unsafe-inline' script-src için Next.js inline hydration script'leri nedeniyle
 * şimdilik gereklidir. Tam sertleştirme için nonce tabanlı CSP uygulanmalıdır.
 */
function buildSecurityHeaders() {
	// ─── Her iki ortamda da uygulanan başlıklar ─────────────────────────────
	const common = [
		{ key: "X-Content-Type-Options", value: "nosniff" },
		{ key: "X-Frame-Options", value: "DENY" },
		{ key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
		{ key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
	];

	// ─── CSP direktifleri ────────────────────────────────────────────────────
	const csp = isDev
		? [
				// Dev: webpack HMR için unsafe-eval + unsafe-inline zorunlu
				"default-src 'self'",
				"script-src 'self' 'unsafe-eval' 'unsafe-inline'",
				"style-src 'self' 'unsafe-inline'",
				"img-src 'self' data: blob: https:",
				"font-src 'self' data:",
				// Tüm localhost portlarına + WS (HMR) izin ver
				"connect-src 'self' http://localhost:* ws://localhost:* wss://localhost:* https: wss:",
				"frame-src 'none'",
				"object-src 'none'",
				"base-uri 'self'",
			]
		: [
				// Prod: unsafe-eval yok; yalnızca bilinen domain'lere izin
				"default-src 'self'",
				// Next.js inline hydration script'leri nedeniyle 'unsafe-inline' şimdilik gerekli
				"script-src 'self' 'unsafe-inline'",
				"style-src 'self' 'unsafe-inline'",
				"img-src 'self' data: blob: https:",
				"font-src 'self' data: https://fonts.gstatic.com",
				[
					"connect-src 'self'",
					// Worker API (build-time'da embed; BFF proxy tamamlandığında kaldırılabilir)
					workerApiUrl,
					// Alchemy RPC & Notify
					"https://*.alchemyapi.io",
					"wss://*.alchemyapi.io",
					"https://*.alchemy.com",
					"wss://*.alchemy.com",
					// Thirdweb SDK
					"https://*.thirdweb.com",
					// WalletConnect relay
					"wss://relay.walletconnect.com",
					"wss://relay.walletconnect.org",
					"https://explorer-api.walletconnect.com",
					// Safe Global API (Safe TX proxy)
					"https://*.safe.global",
				]
					.filter(Boolean)
					.join(" "),
				"frame-src 'none'",
				"object-src 'none'",
				"base-uri 'self'",
				"form-action 'self'",
				// HTTPS üzerinden gelmeyen istekleri otomatik yükselt.
				// HTTP origin'lerde (Docker dev localhost) atlanır: bu direktif
				// /api/... isteklerini https://localhost'a yükseltir → "Failed to fetch".
				...(!isHttpOrigin ? ["upgrade-insecure-requests"] : []),
			];

	const headers = [
		...common,
		{ key: "Content-Security-Policy", value: csp.join("; ") },
	];

	// ─── Yalnızca gerçek HTTPS prod'da HSTS ─────────────────────────────────
	// HTTP origin'lerde (Docker dev localhost) HSTS gönderilmez: tarayıcı
	// localhost'u HTTPS-only olarak önbelleğe alır → sonraki istekler HTTPS'e
	// yükseltilir → sunucu HTTP'de olduğundan bağlantı kesilir.
	if (!isDev && !isHttpOrigin) {
		headers.push({
			key: "Strict-Transport-Security",
			value: "max-age=63072000; includeSubDomains; preload",
		});
	}

	return headers;
}

/** @type {import('next').NextConfig} */
const nextConfig = {
	output: "standalone",
	outputFileTracingRoot: path.join(__dirname, "../../"),
	transpilePackages: ["@fragmented-art/contracts"],
	serverExternalPackages: ["@fragmented-art/db", "@prisma/client", "prisma"],
	experimental: {
		optimizePackageImports: ["thirdweb", "viem", "ethers", "@tanstack/react-query"],
		// Webhook proxy: worker express text limit 2mb ile uyumlu büyük POST gövdeleri
		serverActions: {
			bodySizeLimit: "3mb",
		},
	},
	// Güvenlik HTTP başlıkları – BUL-005 (dev/prod ayrımlı)
	async headers() {
		return [
			{
				source: "/(.*)",
				headers: buildSecurityHeaders(),
			},
		];
	},

	// Allow runtime environment variables in Docker
	// NEXT_PUBLIC_CONTRACT_ADDRESS removed - using LatestDeployment.json instead
	env: {
		NEXT_PUBLIC_THIRDWEB_CLIENT_ID:
			process.env.NEXT_PUBLIC_THIRDWEB_CLIENT_ID,
		NEXT_PUBLIC_ALCHEMY_API_KEY: process.env.NEXT_PUBLIC_ALCHEMY_API_KEY,
		// NEXT_PUBLIC_CONTRACT_ADDRESS removed - LatestDeployment.json is the single source of truth
	},
	webpack: (config, { isServer, webpack }) => {
		// @fragmented-art/contracts içindeki JSON importları pnpm symlink nedeniyle
		// .pnpm store'un gerçek yolundan resolve edilir ve kırılır.
		// NormalModuleReplacementPlugin ile bu importları mutlak yola yönlendiriyoruz.
		config.plugins.push(
			new webpack.NormalModuleReplacementPlugin(
				/[/\\]foundry[/\\]LatestDeployment\.json/,
				path.resolve(__dirname, "../../foundry/LatestDeployment.json")
			),
			new webpack.NormalModuleReplacementPlugin(
				/[/\\]foundry[/\\]ArtSenseV1Deployment\.json/,
				path.resolve(__dirname, "../../foundry/ArtSenseV1Deployment.json")
			)
		);

		// pino-pretty is Node-only (WalletConnect/thirdweb); stub for browser
		if (!isServer) {
			config.resolve.alias = {
				...config.resolve.alias,
				"pino-pretty": path.resolve(__dirname, "./webpack-pino-pretty-stub.js"),
			};
			config.plugins.push(
				new webpack.NormalModuleReplacementPlugin(
					/^pino-pretty$/,
					path.resolve(__dirname, "./webpack-pino-pretty-stub.js")
				)
			);
		}

		// Dev watch invalidation'i daralt:
		// - worker/build çıktıları dashboard'ı gereksiz yere tekrar derletmesin
		// - tsbuildinfo churn'i HMR compile dalgaları üretmesin
		config.watchOptions = {
			...(config.watchOptions || {}),
			ignored: [
				"**/.git/**",
				"**/node_modules/**",
				"**/.next/**",
				"**/dist/**",
				"**/*.tsbuildinfo",
				"**/apps/worker/**",
				"**/infra/**",
			],
		};
		return config;
	},
};

export default nextConfig;
