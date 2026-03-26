import express, { json, text } from "express";
import cors from "cors";
import webhookRoutes from "./routes/webhook.js";
import eventsRoutes from "./routes/events.js";
import alertsRoutes from "./routes/alerts.js";
import healthRoutes from "./routes/health.js";
import auditLogRoutes from "./routes/audit-log.js";
import knownContractsRoutes from "./routes/known-contracts.js";
import deployIntentsRoutes from "./routes/deploy-intents.js";
import addressBookRoutes from "./routes/address-book.js";
import artSenseV1Routes from "./routes/artsense-v1.js";
import authRoutes from "./routes/auth.js";
import { jwtAuthMiddleware } from "./middleware/auth.js";

const app = express();
const PORT = Number(process.env.PORT ?? 3000);

// Webhook endpoint'i için özel CORS ayarı (tüm origin'lere izin ver - webhook'lar server-to-server)
// Bu middleware'i route'lardan ÖNCE tanımlamalıyız
app.use("/api/webhook", cors({ origin: "*" }));

// CORS middleware - allow requests from dashboard (localhost:5173)
app.use(
	cors({
		origin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
		credentials: true,
	}),
);

// Health / root
app.get("/", (_req, res) => {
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
			deployIntents: "POST /api/deploy-intents",
			artSenseV1Status: "GET /api/artsense-v1/status",
			artSenseV1StatusRefresh: "POST /api/artsense-v1/status/refresh",
		},
	});
});

// Webhook: Alchemy → Worker (HMAC-SHA256 imza doğrulama, JWT UYGULANMAZ)
app.use("/api/webhook", text({ type: "*/*" }), webhookRoutes);

// Health: public endpoint (temel status bilgisi)
app.use("/api/health", healthRoutes);

// Auth: admin yönetim rotaları (JWT korumalı)
app.use("/api/auth", jwtAuthMiddleware, json(), authRoutes);

// ─── JWT korumalı yazma/yönetim endpoint'leri ────────────────────────────────
// Dashboard BFF proxy'leri cookie'den JWT alıp Authorization header olarak iletir.

// Audit Log API (POST/PATCH: dashboard BFF üzerinden, JWT zorunlu)
app.use("/api/audit-log", jwtAuthMiddleware, json(), auditLogRoutes);

// Deploy Intents (POST: factory sayfası BFF üzerinden, JWT zorunlu)
app.use("/api/deploy-intents", jwtAuthMiddleware, json(), deployIntentsRoutes);

// Address Book (GET/POST/PATCH/DELETE: settings BFF üzerinden, JWT zorunlu)
app.use("/api/address-book", jwtAuthMiddleware, json(), addressBookRoutes);

// ArtSenseV1 – on-chain status paneli (JWT zorunlu)
app.use("/api/artsense-v1", jwtAuthMiddleware, artSenseV1Routes);

// ─── Geçici: Tarayıcıdan doğrudan erişilen okuma endpoint'leri ───────────────
// Bu endpoint'ler şu an tarayıcıdan çapraz kaynak (EventSource dahil) olarak
// doğrudan worker'a erişiyor; cross-origin cookie gönderilemez.
// FAZA 3-5 tamamlandığında (BFF proxy + login sayfası) JWT ile korunacak.
// Şimdilik CORS ile sınırlı (CORS_ORIGIN=dashboard URL).

// Events API + SSE stream
app.use("/api/events", eventsRoutes);

// Alerts API + SSE stream
app.use("/api/alerts", alertsRoutes);

// Known contracts (navbar dropdown + verify-reset)
app.use("/api/known-contracts", knownContractsRoutes);

// Error handler - tüm hataları yakala
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
	console.error("[server] ❌ Unhandled error:", err);
	console.error("[server] Error stack:", err.stack);
	res.status(500).json({
		error: "Internal server error",
		message: err.message,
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
