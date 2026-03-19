import { timingSafeEqual } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import {
	getAddressBook,
	createAddressBookEntry,
	updateAddressBookEntry,
	deleteAddressBookEntry,
} from "@fragmented-art/db";

const router = Router();
const AUDIT_LOG_API_KEY = process.env.AUDIT_LOG_API_KEY;

const rateLimiter = rateLimit({
	windowMs: 60 * 1000,
	max: 120,
	message: { success: false, error: "Too many requests, please try again later." },
	standardHeaders: true,
	legacyHeaders: false,
});

function extractApiKey(req: Request): string | null {
	const authHeader = req.header("authorization");
	if (authHeader?.toLowerCase().startsWith("bearer ")) {
		return authHeader.slice(7).trim() || null;
	}
	return req.header("x-api-key")?.trim() || null;
}

function safeEqual(a: string, b: string): boolean {
	const aB = Buffer.from(a);
	const bB = Buffer.from(b);
	if (aB.length !== bB.length) return false;
	return timingSafeEqual(aB, bB);
}

/** EIP-55 / lowercase Ethereum adres formatı kontrolü */
function isValidEthAddress(addr: string): boolean {
	return /^0x[0-9a-fA-F]{40}$/.test(addr);
}

router.use(rateLimiter);

router.use((req: Request, res: Response, next: () => void) => {
	if (!AUDIT_LOG_API_KEY) {
		return res.status(503).json({ success: false, error: "API key not configured" });
	}
	const key = extractApiKey(req);
	if (!key || !safeEqual(key, AUDIT_LOG_API_KEY)) {
		return res.status(401).json({ success: false, error: "Unauthorized" });
	}
	next();
});

// GET /api/address-book
router.get("/", async (_req: Request, res: Response) => {
	try {
		const entries = await getAddressBook();
		return res.json({ success: true, entries, total: entries.length });
	} catch (err) {
		console.error("[address-book] GET error:", err);
		return res.status(500).json({ success: false, error: "Internal server error" });
	}
});

// POST /api/address-book
router.post("/", async (req: Request, res: Response) => {
	try {
		const { address, name, category, note } = req.body ?? {};

		if (!address || !name) {
			return res.status(400).json({ success: false, error: "address and name are required" });
		}
		if (!isValidEthAddress(address)) {
			return res.status(400).json({ success: false, error: "Invalid Ethereum address format" });
		}
		if (typeof name !== "string" || name.trim().length === 0 || name.trim().length > 100) {
			return res.status(400).json({ success: false, error: "name must be 1–100 characters" });
		}
		if (category !== undefined && category !== null && String(category).length > 50) {
			return res.status(400).json({ success: false, error: "category must be at most 50 characters" });
		}

		const entry = await createAddressBookEntry({
			address,
			name: name.trim(),
			category: category ? String(category).trim() : null,
			note: note ? String(note).trim() : null,
		});
		return res.status(201).json({ success: true, entry });
	} catch (err: unknown) {
		if (
			err instanceof Error &&
			err.message.includes("Unique constraint") // Prisma unique violation
		) {
			return res.status(409).json({ success: false, error: "Address already exists in address book" });
		}
		console.error("[address-book] POST error:", err);
		return res.status(500).json({ success: false, error: "Internal server error" });
	}
});

// PATCH /api/address-book/:id
router.patch("/:id", async (req: Request, res: Response) => {
	try {
		const { id } = req.params;
		const { name, category, note } = req.body ?? {};

		if (name !== undefined && (typeof name !== "string" || name.trim().length === 0 || name.trim().length > 100)) {
			return res.status(400).json({ success: false, error: "name must be 1–100 characters" });
		}
		if (category !== undefined && category !== null && String(category).length > 50) {
			return res.status(400).json({ success: false, error: "category must be at most 50 characters" });
		}

		const updateData: { name?: string; category?: string | null; note?: string | null } = {};
		if (name !== undefined) updateData.name = name.trim();
		if ("category" in req.body) updateData.category = category ? String(category).trim() : null;
		if ("note" in req.body) updateData.note = note ? String(note).trim() : null;

		const entry = await updateAddressBookEntry(id, updateData);
		return res.json({ success: true, entry });
	} catch (err: unknown) {
		if (err instanceof Error && err.message.includes("Record to update not found")) {
			return res.status(404).json({ success: false, error: "Entry not found" });
		}
		console.error("[address-book] PATCH error:", err);
		return res.status(500).json({ success: false, error: "Internal server error" });
	}
});

// DELETE /api/address-book/:id
router.delete("/:id", async (req: Request, res: Response) => {
	try {
		const { id } = req.params;
		await deleteAddressBookEntry(id);
		return res.json({ success: true });
	} catch (err: unknown) {
		if (err instanceof Error && err.message.includes("Record to delete does not exist")) {
			return res.status(404).json({ success: false, error: "Entry not found" });
		}
		console.error("[address-book] DELETE error:", err);
		return res.status(500).json({ success: false, error: "Internal server error" });
	}
});

export default router;
