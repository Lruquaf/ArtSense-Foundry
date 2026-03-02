import { Router, type Request, type Response } from "express";
import {
	getEvents,
	getEventsByTxHashes,
	getEventStats,
	backfillEventStats,
	addBatchFromBackfill,
	getMinBlockNumber,
	serializeEventArgs,
	type EventType,
	type ParsedEvent,
} from "@fragmented-art/db";
import {
	fetchHistoricalEventsIncremental,
	getDeploymentBlock,
} from "../lib/historical-events.js";
import { getBlockNumber } from "viem/actions";
import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { getRpcUrl } from "../lib/config.js";
import { performGapBackfill } from "../lib/gap-backfill.js";
import { eventEmitter } from "../lib/sse-emitter.js";
import { acquireBackfillLock, releaseBackfillLock } from "../lib/backfill-lock.js";
import { backfillFactoryArtSenseCreatedEvents } from "../lib/backfill-factory-events.js";

const router = Router();

/**
 * GET /api/events/stream - SSE endpoint for real-time event updates
 */
router.get("/stream", (req: Request, res: Response) => {
	res.setHeader("Content-Type", "text/event-stream");
	res.setHeader("Cache-Control", "no-cache");
	res.setHeader("Connection", "keep-alive");
	res.setHeader("X-Accel-Buffering", "no");

	res.write('data: {"type":"connected"}\n\n');

	const onNewEvent = (event: Parameters<typeof serializeEventArgs>[0] & { args: Record<string, unknown> }) => {
		const serialized = { ...event, args: serializeEventArgs(event.args) };
		res.write(`data: ${JSON.stringify({ type: "newEvent", event: serialized })}\n\n`);
	};

	eventEmitter.on("newEvent", onNewEvent);

	req.on("close", () => {
		eventEmitter.removeListener("newEvent", onNewEvent);
		res.end();
	});

	const keepAlive = setInterval(() => {
		res.write(": ping\n\n");
	}, 30000);

	req.on("close", () => {
		clearInterval(keepAlive);
	});
});

/**
 * GET /api/events/stats - Event aggregation stats (by type, day, contract)
 * Query: fromDate, toDate (YYYY-MM-DD), type, address (contractAddress)
 */
router.get("/stats", async (req: Request, res: Response) => {
	try {
		const fromDate = (req.query.fromDate as string) || undefined;
		const toDate = (req.query.toDate as string) || undefined;
		const type = (req.query.type as EventType) || undefined;
		const address = (req.query.address as string) || undefined;

		const result = await getEventStats({
			fromDate: fromDate || undefined,
			toDate: toDate || undefined,
			type,
			contractAddress: address,
		});

		return res.json({
			...result,
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[events/stats] API error:", error);
		return res.status(500).json({
			error: "Internal server error",
			message: error instanceof Error ? error.message : "Unknown error",
		});
	}
});

/**
 * GET /api/events - List events from DB (offset-based pagination)
 * Query: type, address, fromBlock, toBlock, fromDate, toDate, txHash, tokenId, user, limit, page, includeSiblings
 * includeSiblings: type filtresi varken aynı tx'teki diğer eventleri de ekle (Events sekmesi "ilgili eventler" için). false ise sadece filtrelenen tip döner (Factory sekmesi için).
 */
router.get("/", async (req: Request, res: Response) => {
	try {
		const type = (req.query.type as EventType) ?? undefined;
		const includeSiblings = req.query.includeSiblings !== "false";
		// Boş/eksik address = tüm kontratlar (Factory ArtSenseCreated dahil)
		const address = (req.query.address as string)?.trim() || undefined;
		const fromBlock = req.query.fromBlock ? parseInt(String(req.query.fromBlock), 10) : undefined;
		const toBlock = req.query.toBlock ? parseInt(String(req.query.toBlock), 10) : undefined;
		const fromDate = (req.query.fromDate as string) ?? undefined;
		const toDate = (req.query.toDate as string) ?? undefined;
		const txHash = (req.query.txHash as string) ?? undefined;
		const tokenIdRaw = req.query.tokenId;
		const tokenId =
			tokenIdRaw === undefined || tokenIdRaw === ""
				? undefined
				: /^\d+$/.test(String(tokenIdRaw))
					? parseInt(String(tokenIdRaw), 10)
					: String(tokenIdRaw);
		const user = (req.query.user as string) ?? undefined;
		const limit = Math.min(
			Math.max(1, parseInt(String(req.query.limit || "50"), 10)),
			1000,
		);
		const page = Math.max(1, parseInt(String(req.query.page || "1"), 10));

		let result = await getEvents({
			type,
			address,
			fromBlock: fromBlock !== undefined && !isNaN(fromBlock) ? fromBlock : undefined,
			toBlock: toBlock !== undefined && !isNaN(toBlock) ? toBlock : undefined,
			fromDate: fromDate || undefined,
			toDate: toDate || undefined,
			txHash: txHash?.trim() || undefined,
			tokenId,
			user: user?.trim() || undefined,
			limit,
			page,
		});

		// Tip filtresi varken aynı tx'teki tüm eventleri ekle (dropdown'da "ilgili eventler" görünsün).
		// includeSiblings=false ise ekleme (Factory sekmesi sadece ArtSenseCreated istiyor).
		if (type && result.events.length > 0 && includeSiblings) {
			const txHashes = [...new Set(result.events.map((e) => e.transactionHash))];
			const siblings = await getEventsByTxHashes(txHashes);
			const byId = new Map<string, ParsedEvent>();
			for (const e of [...result.events, ...siblings]) byId.set(e.id, e);
			const merged = [...byId.values()].sort(
				(a, b) => (b.blockNumber - a.blockNumber) || (b.logIndex - a.logIndex),
			);
			result = {
				...result,
				events: merged,
				returned: merged.length,
			};
		}

		const serializedEvents = result.events.map((event: ParsedEvent) => ({
			...event,
			args: serializeEventArgs(event.args),
		}));

		return res.json({
			events: serializedEvents,
			total: result.total,
			returned: result.returned,
			page: result.page,
			totalPages: result.totalPages,
			hasMore: result.hasMore,
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[events] API error:", error);
		return res.status(500).json({
			error: "Internal server error",
			message: error instanceof Error ? error.message : "Unknown error",
		});
	}
});

/**
 * POST /api/events/backfill-incremental - Incremental backfill with progress tracking
 * Rate limit'lere takılmadan peyderpey event geçmişini yükler
 * Query params:
 *   - fromBlock: Başlangıç block numarası (opsiyonel, DB'deki en düşük veya deployment block kullanılır)
 *   - maxBlocks: Her çağrıda maksimum kaç blok işlenecek (default: 1000)
 */
router.post("/backfill-incremental", async (req: Request, res: Response) => {
	// Lock kontrolü - aynı anda birden fazla backfill çalışmasını engelle
	if (!acquireBackfillLock()) {
		return res.status(429).json({
			error: "Backfill already in progress",
			message: "Another backfill operation is currently running. Please wait for it to complete.",
			timestamp: new Date().toISOString(),
		});
	}

	try {
		const deploymentBlock = getDeploymentBlock();
		
		// Başlangıç block'unu belirle (geriye doğru backfill için)
		let startBlock: number; // Geriye doğru giderken başlangıç noktası (büyük block)
		const requestedFromBlock = req.query.fromBlock 
			? parseInt(String(req.query.fromBlock), 10) 
			: undefined;
		
		if (requestedFromBlock !== undefined && !isNaN(requestedFromBlock)) {
			startBlock = requestedFromBlock;
		} else {
			// DB'deki en düşük block'u bul
			const minBlock = await getMinBlockNumber();
			if (minBlock !== null) {
				// DB'de event var, en düşük block'tan bir önceki block'tan başla (geriye doğru backfill)
				startBlock = minBlock - 1;
			} else {
				// DB'de event yok, güncel block'tan başla
				const client = createPublicClient({
					chain: sepolia,
					transport: http(getRpcUrl()),
				});
				const currentBlock = Number(await getBlockNumber(client));
				startBlock = currentBlock;
			}
		}

		// Hedef: deployment block (geriye doğru backfill için hedef)
		const targetBlock = deploymentBlock;

		const maxBlocks = req.query.maxBlocks 
			? parseInt(String(req.query.maxBlocks), 10) 
			: 1000;

		// Geriye doğru backfill: startBlock'tan targetBlock'a kadar
		// startBlock <= targetBlock ise zaten tamamlanmış demektir
		if (startBlock <= targetBlock) {
			return res.json({
				success: true,
				added: 0,
				processedBlocks: 0,
				fromBlock: startBlock,
				toBlock: targetBlock,
				hasMore: false,
				message: "Already up to date (all blocks processed down to deployment block)",
				timestamp: new Date().toISOString(),
			});
		}

		// Bu chunk'ta işlenecek block range'i: startBlock'tan başla, maxBlocks kadar geriye git
		const chunkEndBlock = Math.max(targetBlock, startBlock - maxBlocks + 1);
		const hasMore = chunkEndBlock > targetBlock;

		// Incremental backfill yap (chunkEndBlock'tan startBlock'a kadar - ileriye doğru)
		const result = await fetchHistoricalEventsIncremental({
			fromBlock: chunkEndBlock, // Başlangıç: daha küçük block (geriye gittiğimiz için)
			toBlock: startBlock, // Bitiş: daha büyük block
			maxBlocksPerChunk: maxBlocks,
		});

		// Event'leri DB'ye ekle
		const added = await addBatchFromBackfill(result.events, {
			onInserted: (e: ParsedEvent) => eventEmitter.emit("newEvent", e),
		});

		// Sonraki chunk için başlangıç block'u: bu chunk'ın bitiş block'undan bir önceki block
		const nextStartBlock = hasMore ? chunkEndBlock - 1 : null;

		return res.json({
			success: true,
			added,
			total: result.events.length,
			processedBlocks: result.processedBlocks,
			fromBlock: result.fromBlock, // İşlenen range'in başlangıcı
			toBlock: result.toBlock, // İşlenen range'in bitişi
			hasMore,
			nextFromBlock: nextStartBlock, // Sonraki chunk için başlangıç (geriye doğru)
			targetBlock, // Deployment block (hedef)
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[events/backfill-incremental] Error:", error);
		return res.status(500).json({
			error: "Incremental backfill failed",
			message: error instanceof Error ? error.message : "Unknown error",
		});
	} finally {
		// Lock'u her durumda serbest bırak
		releaseBackfillLock();
	}
});

/**
 * POST /api/events/stats/backfill - Populate EventStats from existing Event rows
 * (Migration sonrası mevcut event'lerden stats tablosunu doldurur)
 */
router.post("/stats/backfill", async (_req: Request, res: Response) => {
	try {
		const processed = await backfillEventStats();
		return res.json({
			success: true,
			processed,
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[events/stats/backfill] Error:", error);
		return res.status(500).json({
			error: "Stats backfill failed",
			message: error instanceof Error ? error.message : "Unknown error",
		});
	}
});

/**
 * POST /api/events/gap-backfill - Gap backfill: Fill missing events from last DB block to current
 * (Gap backfill: DB'deki son block'tan güncel block'a kadar eksik event'leri doldurur)
 */
router.post("/gap-backfill", async (_req: Request, res: Response) => {
	if (!acquireBackfillLock()) {
		return res.status(429).json({
			error: "Backfill already in progress",
			message: "Another backfill (gap or incremental) is running. Please wait.",
			timestamp: new Date().toISOString(),
		});
	}
	try {
		const added = await performGapBackfill();
		if (added === null) {
			return res.status(500).json({
				success: false,
				error: "Gap backfill failed",
				timestamp: new Date().toISOString(),
			});
		}
		return res.json({
			success: true,
			added,
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[events/gap-backfill] Error:", error);
		return res.status(500).json({
			error: "Gap backfill failed",
			message: error instanceof Error ? error.message : "Unknown error",
		});
	} finally {
		releaseBackfillLock();
	}
});

/**
 * POST /api/events/backfill-factory - Factory ArtSenseCreated event'lerini zincirden çekip DB'ye yazar.
 * Factory sekmesinde event'lerin görünmesi için webhook tetiklenmese bile kullanılabilir.
 */
router.post("/backfill-factory", async (_req: Request, res: Response) => {
	console.log("[events/backfill-factory] 📥 POST /api/events/backfill-factory requested (zincirden yükle)");
	try {
		const result = await backfillFactoryArtSenseCreatedEvents();
		if (result === null) {
			console.warn("[events/backfill-factory] ⚠️ Factory not configured, returning 400");
			return res.status(400).json({
				success: false,
				error: "Factory not configured",
				timestamp: new Date().toISOString(),
			});
		}
		console.log(
			`[events/backfill-factory] ✅ Done: added=${result.added}, totalInChain=${result.totalInChain}`,
		);
		return res.json({
			success: true,
			added: result.added,
			totalInChain: result.totalInChain,
			timestamp: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[events/backfill-factory] ❌ Error:", error);
		return res.status(500).json({
			error: "Backfill factory failed",
			message: error instanceof Error ? error.message : "Unknown error",
			timestamp: new Date().toISOString(),
		});
	}
});

export default router;
