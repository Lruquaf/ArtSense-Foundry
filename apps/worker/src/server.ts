import express, { json, text } from "express";
import cors from "cors";
import webhookRoutes from "./routes/webhook.js";
import eventsRoutes from "./routes/events.js";
import alertsRoutes from "./routes/alerts.js";
import healthRoutes from "./routes/health.js";

const app = express();
const PORT = Number(process.env.PORT ?? 3000);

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
			webhook: "POST /api/webhook",
			events: "GET /api/events",
			eventsStream: "GET /api/events/stream (SSE)",
			eventsStats: "GET /api/events/stats",
			backfillIncremental: "POST /api/events/backfill-incremental",
			gapBackfill: "POST /api/events/gap-backfill",
			alerts: "GET /api/alerts",
			alertsStream: "GET /api/alerts/stream (SSE)",
			health: "GET /api/health",
		},
	});
});

// Webhook: raw body as string for signature verification
app.use("/api/webhook", text({ type: "*/*" }), webhookRoutes);

// Events API
app.use("/api/events", eventsRoutes);

// Alerts API
app.use("/api/alerts", alertsRoutes);

// Health API
app.use("/api/health", healthRoutes);

export function startServer(): Promise<void> {
	return new Promise((resolve) => {
		app.listen(PORT, () => {
			console.log(`[worker] 🚀 API listening on port ${PORT}`);
			resolve();
		});
	});
}
