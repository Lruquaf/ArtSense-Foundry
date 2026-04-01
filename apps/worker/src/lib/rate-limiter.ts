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
 * SSE: Yeni bağlantı başına IP rate limit uygulanmıyor. JWT korumalı stream'ler ve
 * sse-emitter içindeki MAX_SSE_CONNECTIONS (eşzamanlı slot) yeterli; admin panelinde
 * az sayıda yetkili kullanıcı için per-IP SSE rate limit 429 üretiyordu.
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
