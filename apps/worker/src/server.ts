import express, { json, text } from "express";
import cors from "cors";
import webhookRoutes from "./routes/webhook.js";
import eventsRoutes from "./routes/events.js";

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
			backfill: "POST /api/events/backfill",
		},
	});
});

// Webhook: raw body as string for signature verification
app.use("/api/webhook", text({ type: "*/*" }), webhookRoutes);

// Events API
app.use("/api/events", eventsRoutes);

export function startServer(): Promise<void> {
	return new Promise((resolve) => {
		app.listen(PORT, () => {
			console.log(`[worker] 🚀 API listening on port ${PORT}`);
			resolve();
		});
	});
}
