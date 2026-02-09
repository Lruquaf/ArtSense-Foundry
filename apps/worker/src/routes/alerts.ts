import { Router, type Request, type Response } from "express";
import { getAlerts } from "@fragmented-art/db";

const router = Router();

/**
 * GET /api/alerts - List alerts with filters
 * Query: severity, type, from, to (ISO or YYYY-MM-DD), limit, offset
 */
router.get("/", async (req: Request, res: Response) => {
	try {
		const severity = (req.query.severity as string)?.trim() || undefined;
		const type = (req.query.type as string)?.trim() || undefined;
		const fromStr = (req.query.from as string)?.trim();
		const toStr = (req.query.to as string)?.trim();
		const limit = Math.min(
			Math.max(1, parseInt(String(req.query.limit || "50"), 10)),
			200,
		);
		const offset = Math.max(0, parseInt(String(req.query.offset || "0"), 10));

		let from: Date | undefined;
		if (fromStr) {
			const d = new Date(fromStr);
			if (!isNaN(d.getTime())) from = d;
		}

		let to: Date | undefined;
		if (toStr) {
			const d = new Date(toStr);
			if (!isNaN(d.getTime())) to = d;
		}

		const result = await getAlerts({
			severity: severity as "critical" | "high" | "medium" | "low" | undefined,
			type: type as "operational" | "event_financial" | "event_sales" | "event_admin" | undefined,
			from,
			to,
			limit,
			offset,
		});

		return res.json({
			items: result.items,
			total: result.total,
			limit,
			offset,
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[alerts] API error:", error);
		return res.status(500).json({
			error: "Internal server error",
			message: error instanceof Error ? error.message : "Unknown error",
		});
	}
});

export default router;
