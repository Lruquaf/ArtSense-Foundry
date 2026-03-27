import express, { json, text } from "express";
import cors from "cors";
import webhookRoutes from "./routes/webhook.js";
import eventsRoutes from "./routes/events.js";
import alertsRoutes from "./routes/alerts.js";
import { publicRouter as healthPublicRoutes, detailRouter as healthDetailRoutes } from "./routes/health.js";
import auditLogRoutes from "./routes/audit-log.js";
import knownContractsRoutes from "./routes/known-contracts.js";
import deployIntentsRoutes from "./routes/deploy-intents.js";
import addressBookRoutes from "./routes/address-book.js";
import artSenseV1Routes from "./routes/artsense-v1.js";
import authRoutes from "./routes/auth.js";
import { jwtAuthMiddleware } from "./middleware/auth.js";
import { readLimiter, sseLimiter, healthLimiter } from "./lib/rate-limiter.js";

const IS_PROD = process.env.NODE_ENV === "production";

const app = express();
const PORT = Number(process.env.PORT ?? 3000);

// Webhook endpoint'i için özel CORS ayarı (tüm origin'lere izin ver - webhook'lar server-to-server)
// Bu middleware'i route'lardan ÖNCE tanımlamalıyız
app.use("/api/webhook", cors({ origin: "*" }));

// CORS middleware – BUL-009: production'da CORS_ORIGIN zorunlu (validate-env'de kontrol edilir).
// Dev fallback: localhost:5173. Production'da CORS_ORIGIN ayarlanmazsa tüm dashboard
// API çağrıları 403 ile reddedilir. validate-env.ts bu durumda process.exit(1) verir.
app.use(
	cors({
		origin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
		credentials: true,
	}),
);

// Root: dev'de endpoint listesi, prod'da minimal yanıt (bilgi ifşasını önle)
app.get("/", (_req, res) => {
	if (IS_PROD) {
		return res.json({ service: "worker", status: "ok", timestamp: new Date().toISOString() });
	}
	res.json({
		service: "worker",
		status: "ok",
		timestamp: new Date().toISOString(),
		endpoints: {
			webhookArtsense: "POST /api/webhook/artsense",
			webhookArtsenseV1: "POST /api/webhook/artsense-v1",
			webhookFactory: "POST /api/webhook/factory",
			events: "GET /api/events",
			eventsStream: "GET /api/events/stream (SSE)",
			eventsStats: "GET /api/events/stats",
			backfill: "POST /api/events/backfill",
			knownContracts: "GET /api/known-contracts",
			verifyReset: "POST /api/known-contracts/:address/verify-reset",
			alerts: "GET /api/alerts",
			alertsStream: "GET /api/alerts/stream (SSE)",
			health: "GET /api/health",
			healthDetail: "GET /api/health/detail (JWT zorunlu)",
			deployIntents: "POST /api/deploy-intents",
			artSenseV1Status: "GET /api/artsense-v1/status",
			artSenseV1StatusRefresh: "POST /api/artsense-v1/status/refresh",
		},
	});
});

// Webhook: Alchemy → Worker (HMAC-SHA256 imza doğrulama, JWT UYGULANMAZ)
// E-10: Webhook payload'ları çok sayıda log içerebilir → 2 MB limit
app.use("/api/webhook", text({ type: "*/*", limit: "2mb" }), webhookRoutes);

// Health detail: JWT korumalı tam detay (önce kayıt – Express sıra bazlı eşleştirir)
app.use("/api/health/detail", jwtAuthMiddleware, healthDetailRoutes);
// Health public: monitoring araçları için minimal yanıt, JWT gerektirmez
// E-02: healthLimiter — prod'da 30/dk (monitoring araçları için yeterli)
app.use("/api/health", healthLimiter, healthPublicRoutes);

// Auth: admin yönetim rotaları (JWT korumalı)
// E-10: API body'leri 512 KB sınırı (bellek DoS önlemi)
app.use("/api/auth", jwtAuthMiddleware, json({ limit: "512kb" }), authRoutes);

// ─── JWT korumalı yazma/yönetim endpoint'leri ────────────────────────────────
// Dashboard BFF proxy'leri cookie'den JWT alıp Authorization header olarak iletir.

// Audit Log API (POST/PATCH: dashboard BFF üzerinden, JWT zorunlu)
app.use("/api/audit-log", jwtAuthMiddleware, json({ limit: "512kb" }), auditLogRoutes);

// Deploy Intents (POST: factory sayfası BFF üzerinden, JWT zorunlu)
app.use("/api/deploy-intents", jwtAuthMiddleware, json({ limit: "512kb" }), deployIntentsRoutes);

// Address Book (GET/POST/PATCH/DELETE: settings BFF üzerinden, JWT zorunlu)
app.use("/api/address-book", jwtAuthMiddleware, json({ limit: "512kb" }), addressBookRoutes);

// ArtSenseV1 – on-chain status paneli (JWT zorunlu)
app.use("/api/artsense-v1", jwtAuthMiddleware, artSenseV1Routes);

// ─── BFF proxy üzerinden JWT korumalı endpoint'ler ───────────────────────────
// BUL-002 + BUL-010: Dashboard BFF proxy (/api/worker/*) artık tüm bu rotalar için
// Authorization: Bearer <token> header'ını ekliyor. Worker jwtAuthMiddleware her
// isteği doğrular + isActiveAdmin DB kontrolü yapar.
//
// Güvenlik katmanları:
//  1. Dashboard middleware.ts → JWT cookie imza doğrulama (edge, hızlı)
//  2. BFF proxy route → cookie'den token al, Bearer olarak ilet
//  3. jwtAuthMiddleware (burada) → Bearer token doğrulama + DB revocation kontrolü
//
// E-02: Rate limiting hâlâ etkin (DoS koruması).
// SSE stream endpoint'leri (uzun ömürlü bağlantı) için ayrı sseLimiter uygulanır:
// dev'de atlanır (HMR reconnect döngüsü), prod'da 5dk'da max 15 yeni bağlantı/IP.

// Events SSE stream – sseLimiter (daha spesifik path, önce kayıt)
// jwtAuthMiddleware genel /api/events kaydında çalışır; stream path da kapsamda.
app.use("/api/events/stream", sseLimiter);
// Events API (tüm alt yollar: GET, POST /backfill, GET /stats) – JWT korumalı
app.use("/api/events", readLimiter, jwtAuthMiddleware, eventsRoutes);

// Alerts SSE stream – sseLimiter
app.use("/api/alerts/stream", sseLimiter);
// Alerts API (GET, PATCH /:id/read, PATCH /read-all) – JWT korumalı
app.use("/api/alerts", readLimiter, jwtAuthMiddleware, alertsRoutes);

// Known contracts (GET /, POST /:address/verify-reset) – JWT korumalı
app.use("/api/known-contracts", readLimiter, jwtAuthMiddleware, knownContractsRoutes);

// Error handler – BUL-014: production'da iç hata mesajı ifşa edilmez
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
	console.error("[server] ❌ Unhandled error:", err);
	console.error("[server] Error stack:", err.stack);
	res.status(500).json({
		error: "Internal server error",
		// Dev: hata mesajı gösterilir (debug kolaylığı). Prod: gizlenir (DB/path/schema sızdırılmaz).
		...(IS_PROD ? {} : { message: err.message }),
		timestamp: new Date().toISOString(),
	});
});

// 404 handler
app.use((_req: express.Request, res: express.Response) => {
	res.status(404).json({
		error: "Not found",
		message: "The requested endpoint does not exist",
		timestamp: new Date().toISOString(),
	});
});

export function startServer(): Promise<void> {
	return new Promise((resolve) => {
		app.listen(PORT, () => {
			console.log(`[worker] 🚀 API listening on port ${PORT}`);
			resolve();
		});
	});
}
