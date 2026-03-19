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
			webhookFactory: "POST /api/webhook/factory",
			events: "GET /api/events",
			eventsStream: "GET /api/events/stream (SSE)",
			eventsStats: "GET /api/events/stats",
			backfill: "POST /api/events/backfill",
			knownContracts: "GET /api/known-contracts",
			alerts: "GET /api/alerts",
			alertsStream: "GET /api/alerts/stream (SSE)",
			health: "GET /api/health",
			deployIntents: "POST /api/deploy-intents",
		},
	});
});

// Webhook: raw body as string for signature verification
app.use("/api/webhook", text({ type: "*/*" }), webhookRoutes);

// Events API
app.use("/api/events", eventsRoutes);

// Alerts API
app.use("/api/alerts", alertsRoutes);

// Audit Log API
app.use("/api/audit-log", json(), auditLogRoutes);

// Health API
app.use("/api/health", healthRoutes);

// Known contracts (navbar / dropdown)
app.use("/api/known-contracts", knownContractsRoutes);

// Deploy Intents – factory/page.tsx'in form datasını kaydeder
app.use("/api/deploy-intents", json(), deployIntentsRoutes);

// Address Book – settings sayfasından yönetilen adres → isim eşleştirmeleri
app.use("/api/address-book", json(), addressBookRoutes);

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
