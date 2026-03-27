/**
 * Factory webhook handler – sadece ArtSenseCreated event'ini işler.
 * Yeni kontrat: DB'ye eklenir, Custom webhook variable güncellenir, critical alert, creation→current backfill.
 * ArtSenseCreated event olarak DB'ye yazılır ve SSE ile ön yüze iletilir.
 * Factory sekmesi GET /api/events?type=ArtSenseCreated&address=<factory> ile çektiği için contractAddress
 * her zaman Factory adresi olarak kaydedilir; böylece yeni gelen event arayüzde Factory events alanında görünür.
 */
import { createPublicClient, http } from "viem";
import { getBlock } from "viem/actions";
import {
	prisma,
	addKnownContract,
	addEvent,
	enqueueVerifyJob,
	findDeployIntentByTxHash,
	findDeployIntentBySafeTxHash,
	linkDeployIntentToTx,
	type ParsedEvent,
	type EventType,
} from "@fragmented-art/db";
import { verifyAlchemySignature, parseFactoryWebhook } from "./webhook.js";
import { updateCustomWebhookVariable, getCustomWebhookVariableName } from "./alchemy-notify-api.js";
import { createAlert } from "./alert.js";
import { runBackfill } from "./backfill.js";
import { acquireBackfillLock, releaseBackfillLock } from "./backfill-lock.js";
import { emitNewEvents } from "./sse-emitter.js";
import { getFactoryAddress, getRpcUrl, getWorkerChain } from "./config.js";
import { getSafeTxHashFromOnChainTx } from "./safe-tx-service.js";
// PERF-003: Yeni kontrat eklendiğinde cache'i geçersiz kıl
import { invalidateContractsCache } from "./contracts-cache.js";

export interface ProcessFactoryWebhookResult {
	success: boolean;
	newContractAddress?: string;
	error?: string;
}

/**
 * Factory webhook body'ini işler: imza doğrula, ArtSenseCreated parse et,
 * addKnownContract + variable güncelle + critical alert + yeni kontrat için backfill.
 */
export async function processFactoryWebhook(
	body: string,
	signature: string,
	signingKey: string,
): Promise<ProcessFactoryWebhookResult> {
	if (!body?.length) {
		return { success: true };
	}

	const isValid = verifyAlchemySignature(body, signature, signingKey);
	if (!isValid) {
		createAlert({
			type: "operational",
			severity: "high",
			code: "webhook_signature_invalid",
			message: "Factory webhook: imza doğrulama başarısız — sahte istek veya yanlış signing key",
			metadata: { source: "factory_webhook", reason: "signature_mismatch" },
		}).catch((err) => console.error("[factory-webhook] signature alert error:", err));
		return { success: false, error: "Invalid signature" };
	}

	let payload: unknown;
	try {
		payload = JSON.parse(body);
	} catch (e) {
		return {
			success: false,
			error: `JSON parse error: ${e instanceof Error ? e.message : "Unknown"}`,
		};
	}

	const result = parseFactoryWebhook(payload);
	if (!result) {
		// ArtSenseCreated yok – başarılı say, event yok
		return { success: true };
	}

	const addr = result.newContractAddress.toLowerCase();
	const factoryAddress = getFactoryAddress() ?? "";
	const txHashLower = result.transactionHash.toLowerCase();

	// Gerçek block timestamp al (block number değil; 1970 tarihini önlemek için)
	let blockTimestampSec = result.blockNumber;
	try {
		const client = createPublicClient({
			chain: getWorkerChain(),
			transport: http(getRpcUrl()),
		});
		const block = await getBlock(client, { blockNumber: BigInt(result.blockNumber) });
		blockTimestampSec = Number(block.timestamp ?? result.blockNumber);
	} catch (e) {
		console.warn("[factory-webhook] getBlock failed, using block number as timestamp fallback:", (e as Error)?.message);
	}

	const createdAtMs = blockTimestampSec * 1000;

	// addKnownContract – upsert ile idempotent; duplicate webhook'ta güvenle çalışır
	try {
		await addKnownContract(addr, {
			createdAt: createdAtMs,
			createdAtBlock: result.blockNumber,
			creator: result.deployer,
			name: result.name,
			symbol: result.symbol,
		});
		console.log(`[factory-webhook] ✅ KnownContract added: ${addr}`);
		// PERF-003: Yeni kontrat DB'ye yazıldı → cache'i temizle (bir sonraki webhook'ta taze adres listesi gelir)
		invalidateContractsCache();
	} catch (e) {
		console.error("[factory-webhook] addKnownContract error:", e);
		return {
			success: false,
			error: e instanceof Error ? e.message : "addKnownContract failed",
			newContractAddress: addr,
		};
	}

	// ArtSenseCreated'ı event olarak DB'ye yaz ve SSE ile ön yüze ilet (Factory sekmesinde görünsün)
	// contractAddress = event'i emit eden kontrat (Factory); böylece GET /api/events?type=ArtSenseCreated&address=<factory> eşleşir
	const emittingAddress = (result.emittingContractAddress ?? factoryAddress ?? addr).toLowerCase();
	const artsenseCreatedEvent: ParsedEvent = {
		id: `${txHashLower}-${result.logIndex}`,
		type: "ArtSenseCreated" as EventType,
		contractAddress: emittingAddress,
		transactionHash: txHashLower,
		fromAddress: result.deployer?.toLowerCase() ?? "",
		blockNumber: result.blockNumber,
		blockTimestamp: Math.floor(createdAtMs / 1000),
		logIndex: result.logIndex,
		args: {
			newContractAddress: addr,
			deployer: result.deployer,
			name: result.name,
			symbol: result.symbol,
		},
	};
	let eventInserted = false;
	try {
		eventInserted = await addEvent(artsenseCreatedEvent);
		if (eventInserted) {
			emitNewEvents([artsenseCreatedEvent]);
			console.log("[factory-webhook] ✅ ArtSenseCreated event stored and emitted via SSE");
		}
	} catch (e) {
		console.error("[factory-webhook] addEvent(ArtSenseCreated) error:", e);
		// Devam et – alert ve backfill yine yapılsın
	}

	// Safe TX Service üzerinden on-chain txHash → safeTxHash çözümle
	// DeployIntent ve AuditLog eşleştirmesi için gerekli (timeout: 5s, graceful fallback)
	let safeTxHash: string | null = null;
	try {
		safeTxHash = await getSafeTxHashFromOnChainTx(txHashLower);
		if (safeTxHash) {
			console.log(`[factory-webhook] ✅ safeTxHash resolved: ${safeTxHash}`);
		}
	} catch (e) {
		console.warn("[factory-webhook] getSafeTxHashFromOnChainTx error (non-fatal):", e instanceof Error ? e.message : e);
	}

	// Verify job enqueue: önce txHash ile dene, bulamazsan safeTxHash ile dene
	try {
		let intent = await findDeployIntentByTxHash(txHashLower);

		if (!intent && safeTxHash) {
			intent = await findDeployIntentBySafeTxHash(safeTxHash);
			if (intent) {
				console.log(`[factory-webhook] ✅ DeployIntent found via safeTxHash: ${intent.id}`);
			}
		}

		if (intent) {
			// on-chain txHash ve artSenseAddress'i DeployIntent'e bağla
			await linkDeployIntentToTx(intent.id, { txHash: txHashLower, artSenseAddress: addr });
		}

		const chainId = getWorkerChain().id;
		const { created } = await enqueueVerifyJob({
			chainId,
			artSenseAddress: addr,
			artSenseTemplate: "ArtSenseV3",
			txHash: txHashLower,
			deployIntentId: intent?.id,
		});
		console.log(`[factory-webhook] ${created ? "✅ VerifyJob enqueued" : "⏭️  VerifyJob already exists"} for ${addr} (chainId: ${chainId})`);
	} catch (e) {
		console.error("[factory-webhook] enqueueVerifyJob error:", e);
		// Verify failure is non-fatal; DB insert + event + alert devam eder
	}

	// Audit log güncelle: safeTxHash ile ilgili "pending" kaydı "success" yap
	if (safeTxHash) {
		try {
			const updated = await prisma.auditLog.updateMany({
				where: {
					safeTxHash: safeTxHash,
					status: "pending",
					functionName: "createArtSense",
				},
				data: {
					status: "success",
					transactionHash: txHashLower,
					blockTimestamp: BigInt(Math.floor(createdAtMs / 1000)),
				},
			});
			if (updated.count > 0) {
				console.log(`[factory-webhook] ✅ AuditLog updated to success (safeTxHash: ${safeTxHash})`);
			}
		} catch (e) {
			console.warn("[factory-webhook] AuditLog update error (non-fatal):", e instanceof Error ? e.message : e);
		}
	}

	try {
		await updateCustomWebhookVariable(getCustomWebhookVariableName(), { add: [addr] });
		console.log(`[factory-webhook] ✅ Custom webhook variable updated with: ${addr}`);
	} catch (e) {
		console.error("[factory-webhook] updateCustomWebhookVariable error:", e);
		// Variable güncellenemese bile DB'ye ekledik; sadece ilk işlemede alert gönder
		if (eventInserted) {
			await createAlert({
				type: "operational",
				severity: "high",
				code: "webhook_variable_update_failed",
				message: `Yeni kontrat DB'ye eklendi ancak Alchemy variable güncellenemedi: ${addr}`,
				metadata: { newContractAddress: addr, error: e instanceof Error ? e.message : String(e) },
			}).catch(() => {});
		}
	}

	// Sadece ilk işlemede (yeni event DB'ye yazıldıysa) critical alert; Alchemy duplicate webhook'ta ikinci kez alert oluşturulmaz
	if (eventInserted) {
		await createAlert({
			type: "event_admin",
			severity: "critical",
			code: "artsense_created",
			message: `Yeni ArtSense kontratı deploy edildi: ${addr}`,
			metadata: {
				eventType: "ArtSenseCreated",
				txHash: result.transactionHash,
				contractAddress: factoryAddress,
				executor: result.deployer?.toLowerCase() ?? "",
				newContractAddress: addr,
				deployer: result.deployer,
				name: result.name,
				symbol: result.symbol,
				blockNumber: result.blockNumber,
			},
		}).catch((err) => console.error("[factory-webhook] createAlert error:", err));
	}

	// Yeni kontrat: runBackfill entity listesinde (backfill_state yok → createdAtBlock - 1)
	if (acquireBackfillLock()) {
		runBackfill({ trigger: "manual" })
			.then(({ processed, eventsAdded }) => {
				if (eventsAdded > 0) {
					console.log(`[factory-webhook] ✅ Backfill: ${processed} entities, ${eventsAdded} events`);
				}
			})
			.catch((err) => console.error("[factory-webhook] Backfill error:", err))
			.finally(() => releaseBackfillLock());
	}

	return { success: true, newContractAddress: addr };
}
