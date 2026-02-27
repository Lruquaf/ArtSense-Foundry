import { Router, type Request, type Response } from "express";
import { prisma } from "@fragmented-art/db";

const router = Router();

// POST /api/audit-log - Yeni Audit Log Kaydı
router.post("/", async (req: Request, res: Response) => {
	try {
		const {
			contractAddress,
			contractName,
			contractSymbol,
			functionName,
			params,
			description,
			note,
			mode,
			safeActionType,
			safeTxHash,
			fromAddress,
			status,
			transactionHash,
			blockNumber,
			blockTimestamp,
		} = req.body ?? {};

		if (!contractAddress || !functionName || !mode || !status) {
			return res.status(400).json({
				success: false,
				error: "Missing required fields: contractAddress, functionName, mode, status",
			});
		}

		if (mode === "safe" && (!safeActionType || !safeTxHash)) {
			return res.status(400).json({
				success: false,
				error: "Safe mode requires safeActionType and safeTxHash",
			});
		}

		const validSafeActionTypes = ["propose", "sign", "execute", "reject", "delete"] as const;
		if (
			mode === "safe" &&
			safeActionType &&
			!validSafeActionTypes.includes(safeActionType as (typeof validSafeActionTypes)[number])
		) {
			return res.status(400).json({
				success: false,
				error: `Invalid safeActionType: ${safeActionType}. Must be one of: ${validSafeActionTypes.join(
					", ",
				)}`,
			});
		}

		const auditLog = await prisma.auditLog.create({
			data: {
				contractAddress: contractAddress.toLowerCase(),
				contractName,
				contractSymbol,
				functionName,
				params: params ?? null,
				description: description ?? null,
				note: note ?? null,
				mode,
				safeActionType: mode === "safe" ? safeActionType : null,
				safeTxHash: safeTxHash ? String(safeTxHash).toLowerCase() : null,
				fromAddress: fromAddress ? String(fromAddress).toLowerCase() : null,
				status,
				transactionHash: transactionHash ? String(transactionHash).toLowerCase() : null,
				blockNumber:
					typeof blockNumber === "string"
						? BigInt(blockNumber)
						: typeof blockNumber === "number"
							? BigInt(blockNumber)
							: null,
				blockTimestamp:
					typeof blockTimestamp === "string"
						? BigInt(blockTimestamp)
						: typeof blockTimestamp === "number"
							? BigInt(blockTimestamp)
							: null,
			},
		});

		return res.json({
			success: true,
			id: auditLog.id,
			auditLog,
		});
	} catch (error) {
		console.error("[audit-log] POST error:", error);
		return res.status(500).json({
			success: false,
			error: "Internal server error",
			message: error instanceof Error ? error.message : "Unknown error",
		});
	}
});

// PATCH /api/audit-log/:id - Audit Log Güncelleme
router.patch("/:id", async (req: Request, res: Response) => {
	try {
		const { id } = req.params;
		const { transactionHash, status, blockNumber, blockTimestamp, note } = req.body ?? {};

		if (!id) {
			return res.status(400).json({
				success: false,
				error: "Missing id param",
			});
		}

		const data: {
			transactionHash?: string | null;
			status?: string;
			blockNumber?: bigint | null;
			blockTimestamp?: bigint | null;
			note?: string | null;
		} = {};

		if (transactionHash !== undefined) {
			data.transactionHash = String(transactionHash).toLowerCase();
		}
		if (status !== undefined) data.status = status;
		if (blockNumber !== undefined) {
			data.blockNumber =
				blockNumber === null ? null : BigInt(typeof blockNumber === "string" ? blockNumber : Number(blockNumber));
		}
		if (blockTimestamp !== undefined) {
			data.blockTimestamp =
				blockTimestamp === null
					? null
					: BigInt(typeof blockTimestamp === "string" ? blockTimestamp : Number(blockTimestamp));
		}
		if (note !== undefined) data.note = note;

		const auditLog = await prisma.auditLog.update({
			where: { id },
			data,
		});

		return res.json({
			success: true,
			auditLog,
		});
	} catch (error) {
		console.error("[audit-log] PATCH error:", error);
		return res.status(500).json({
			success: false,
			error: "Internal server error",
			message: error instanceof Error ? error.message : "Unknown error",
		});
	}
});

// GET /api/audit-log - Audit Log Listesi
router.get("/", async (req: Request, res: Response) => {
	try {
		const {
			contractAddress,
			contractName,
			contractSymbol,
			fromAddress,
			mode,
			safeActionType,
			status,
			safeTxHash,
			limit,
			offset,
			orderBy,
			order,
		} = req.query;

		const take = Math.min(
			Math.max(1, parseInt(String(limit ?? "50"), 10)),
			200,
		);
		const skip = Math.max(0, parseInt(String(offset ?? "0"), 10));

		const where: Record<string, unknown> = {};

		if (contractAddress) where.contractAddress = String(contractAddress).toLowerCase();
		if (contractName) where.contractName = String(contractName);
		if (contractSymbol) where.contractSymbol = String(contractSymbol);
		if (fromAddress) where.fromAddress = String(fromAddress).toLowerCase();
		if (mode) where.mode = String(mode);
		if (safeActionType) where.safeActionType = String(safeActionType);
		if (status) where.status = String(status);
		if (safeTxHash) where.safeTxHash = String(safeTxHash).toLowerCase();

		const orderField =
			orderBy === "blockTimestamp"
				? "blockTimestamp"
				: "createdAt";
		const orderDirection = order === "asc" ? "asc" : "desc";

		const [items, total] = await Promise.all([
			prisma.auditLog.findMany({
				where,
				take,
				skip,
				orderBy: {
					[orderField]: orderDirection,
				},
			}),
			prisma.auditLog.count({ where }),
		]);

		return res.json({
			success: true,
			auditLogs: items,
			total,
			limit: take,
			offset: skip,
		});
	} catch (error) {
		console.error("[audit-log] GET error:", error);
		return res.status(500).json({
			success: false,
			error: "Internal server error",
			message: error instanceof Error ? error.message : "Unknown error",
		});
	}
});

export default router;

