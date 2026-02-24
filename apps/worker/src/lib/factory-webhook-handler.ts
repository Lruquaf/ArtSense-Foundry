/**
 * Factory webhook handler – sadece ArtSenseCreated event'ini işler.
 * Yeni kontrat: DB'ye eklenir, Custom webhook variable güncellenir, critical alert, creation→current backfill.
 */
import { getArtSenseFactoryAddress } from "@fragmented-art/contracts";
import { addKnownContract } from "@fragmented-art/db";
import { verifyAlchemySignature, parseFactoryWebhook } from "./webhook.js";
import { updateCustomWebhookVariable, getCustomWebhookVariableName } from "./alchemy-notify-api.js";
import { createAlert } from "./alert.js";
import { performBackfillForNewContract } from "./gap-backfill.js";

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
	const createdAtMs = result.blockNumber * 1000; // yaklaşık timestamp

	try {
		await addKnownContract(addr, {
			createdAt: createdAtMs,
			createdAtBlock: result.blockNumber,
			creator: result.deployer,
			name: result.name,
			symbol: result.symbol,
		});
		console.log(`[factory-webhook] ✅ KnownContract added: ${addr}`);
	} catch (e) {
		console.error("[factory-webhook] addKnownContract error:", e);
		return {
			success: false,
			error: e instanceof Error ? e.message : "addKnownContract failed",
			newContractAddress: addr,
		};
	}

	try {
		await updateCustomWebhookVariable(getCustomWebhookVariableName(), { add: [addr] });
		console.log(`[factory-webhook] ✅ Custom webhook variable updated with: ${addr}`);
	} catch (e) {
		console.error("[factory-webhook] updateCustomWebhookVariable error:", e);
		// Variable güncellenemese bile DB'ye ekledik; alert gönder, devam et
		await createAlert({
			type: "operational",
			severity: "high",
			code: "webhook_variable_update_failed",
			message: `Yeni kontrat DB'ye eklendi ancak Alchemy variable güncellenemedi: ${addr}`,
			metadata: { newContractAddress: addr, error: e instanceof Error ? e.message : String(e) },
		}).catch(() => {});
	}

	const factoryAddress =
		process.env.ART_SENSE_FACTORY_ADDRESS ??
		getArtSenseFactoryAddress("sepolia") ??
		undefined;

	await createAlert({
		type: "event_admin",
		severity: "critical",
		code: "artsense_created",
		message: `Yeni ArtSense kontratı deploy edildi: ${addr}`,
		metadata: {
			eventType: "ArtSenseCreated",
			txHash: result.transactionHash,
			contractAddress: factoryAddress,
			newContractAddress: addr,
			deployer: result.deployer,
			name: result.name,
			symbol: result.symbol,
			blockNumber: result.blockNumber,
		},
	}).catch((err) => console.error("[factory-webhook] createAlert error:", err));

	// Creation block'tan current block'a backfill – yanıtı beklemeden arka planda
	performBackfillForNewContract(addr, result.blockNumber)
		.then((added) => {
			if (added !== null && added > 0) {
				console.log(`[factory-webhook] ✅ New contract backfill: ${added} events for ${addr}`);
			}
		})
		.catch((err) => console.error("[factory-webhook] performBackfillForNewContract error:", err));

	return { success: true, newContractAddress: addr };
}
