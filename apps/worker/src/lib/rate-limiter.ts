/**
 * Rate Limiter Presetleri – E-02
 *
 * express-rate-limit ile DoS saldırılarına karşı koruma.
 * Her preset dev ve prod için ayrı limitler içerir.
 *
 * Neden iki ortam?
 *  - Dev: HMR ile sayfa yenileme, test script'leri, manuel keşif → yüksek istek sayısı normal.
 *  - Prod: Yalnızca dashboard'dan gelen istekler beklenir → sıkı limitler.
 *
 * SSE endpoint'leri için özel not:
 *  - SSE bağlantıları uzun ömürlüdür (sayfa kapanana kadar açık kalır).
 *  - Rate limiter yeni bağlantı kurma girişimlerini sınırlar; mevcut bağlantıları kesmez.
 *  - Dev'de sseLimiter atlanır; HMR/hot-reload sürekli reconnect tetikler.
 */

import { rateLimit, type Options } from "express-rate-limit";

const IS_PROD = process.env.NODE_ENV === "production";

const SHARED_OPTIONS: Partial<Options> = {
	standardHeaders: true,   // RateLimit-* header'ları (RFC 6585 draft)
	legacyHeaders: false,     // X-RateLimit-* header'ları devre dışı
	// IP başlıkları proxy arkasında güvenilir şekilde okunabilmeli; gerekirse trustProxy ekleyin.
};

/**
 * Korumasız okuma endpoint'leri için genel limiter.
 * Uygulama: /api/events, /api/alerts, /api/known-contracts
 *
 * Dev:  600 istek/dk (test ve geliştirme kolaylığı)
 * Prod: 120 istek/dk per IP (~2/sn; dashboard normal kullanımda 5–10/dk yapar)
 */
export const readLimiter = rateLimit({
	...SHARED_OPTIONS,
	windowMs: 60 * 1000,
	max: IS_PROD ? 120 : 600,
	message: { error: "Too many requests. Please slow down." },
});

/**
 * SSE bağlantı limiti — sadece stream endpoint'leri için.
 * Uygulama: /api/events/stream, /api/alerts/stream
 *
 * Dev:  Atlanır (skip: true) — HMR ve hot-reload tekrar bağlanma döngüleri için.
 * Prod: 5 dakikada 15 yeni bağlantı per IP.
 *       Normal kullanım: sayfa yüklenince 2 bağlantı (events + alerts), nadiren yeniden bağlanır.
 */
export const sseLimiter = rateLimit({
	...SHARED_OPTIONS,
	windowMs: 5 * 60 * 1000,
	max: 15,
	message: { error: "Too many SSE connection attempts. Please wait before reconnecting." },
	skip: () => !IS_PROD,
});

/**
 * Health endpoint limiti — monitoring araçları için.
 * Uygulama: /api/health (public)
 *
 * Dev:  600 istek/dk
 * Prod: 30 istek/dk per IP.
 *       UptimeRobot/Pingdom genellikle 1/dk istek gönderir; bu limit geniş bir marj bırakır.
 */
export const healthLimiter = rateLimit({
	...SHARED_OPTIONS,
	windowMs: 60 * 1000,
	max: IS_PROD ? 30 : 600,
	message: { error: "Too many requests to health endpoint." },
});
