/**
 * Alert servisi – DB'ye yazar, SSE broadcast, Slack/Email bildirimlerini gönderir.
 * Her alert her zaman bildirilir; throttle/deduplication uygulanmaz.
 */
import { createAlert as dbCreateAlert, type CreateAlertInput } from "@fragmented-art/db";
import { getExplorerBaseUrlForNetwork } from "@fragmented-art/contracts";
import { emitNewAlert } from "./sse-emitter.js";
import { getWorkerNetwork } from "./config.js";

const SLACK_SEVERITIES = ["critical", "high", "medium", "low"] as const;
const EMAIL_SEVERITIES = ["critical", "high"] as const;

function shouldNotifySlack(severity: string): boolean {
	return (SLACK_SEVERITIES as readonly string[]).includes(severity);
}

function shouldNotifyEmail(severity: string): boolean {
	return (EMAIL_SEVERITIES as readonly string[]).includes(severity);
}

/**
 * Email gövdesi için metadata özeti.
 * Öncelik sırasına göre en önemli 10 alanı gösterir (Problem 14: slice(0,5) kaldırıldı).
 */
function formatMetadataShort(metadata?: Record<string, unknown>): string {
	if (!metadata || Object.keys(metadata).length === 0) return "";

	const priorityKeys = [
		"txHash",
		"contractAddress",
		"contractName",
		"amountFormatted",
		"amount",
		"from",
		"to",
		"buyer",
		"role",
		"account",
		"count",
		"lastError",
		"previousOwner",
		"newOwner",
		"wallet",
		"isEnabled",
	] as const;

	const entries: string[] = [];
	const seen = new Set<string>();

	for (const key of priorityKeys) {
		if (metadata[key] === undefined) continue;
		seen.add(key);
		const val = metadata[key];
		const s = typeof val === "object" ? JSON.stringify(val) : String(val);
		const truncated = s.length > 50 ? `${s.slice(0, 47)}...` : s;
		entries.push(`${key}=${truncated}`);
	}

	// Öncelik listesinde olmayan diğer alanlar (max 3 ek alan)
	for (const [k, v] of Object.entries(metadata)) {
		if (seen.has(k)) continue;
		if (entries.length >= 10) break;
		const s = typeof v === "object" ? JSON.stringify(v) : String(v);
		const truncated = s.length > 50 ? `${s.slice(0, 47)}...` : s;
		entries.push(`${k}=${truncated}`);
	}

	return entries.slice(0, 10).join(", ");
}

const SEVERITY_EMOJI: Record<string, string> = {
	critical: "🔴",
	high: "🟠",
	medium: "🟡",
	low: "🔵",
};

function str(val: unknown): string {
	return val === undefined || val === null ? "" : String(val);
}

/**
 * Hex adresi veya hash'i kısaltır: 0x1234…abcd formatı.
 * Slack field alanlarında taşmayı önler.
 */
function truncateHex(val: string): string {
	if (!val || val.length <= 16) return val;
	return `${val.slice(0, 10)}…${val.slice(-4)}`;
}

/**
 * Bildirim önizlemesi ve düz metin fallback için plain-text mesaj.
 * `blocks` desteklenmeyen istemciler (masaüstü bildirimi vb.) bu alanı gösterir.
 */
function buildSlackFallbackText(message: string, severity: string): string {
	const emoji = SEVERITY_EMOJI[severity] ?? "⚪";
	return `${emoji} ${severity.toUpperCase()} · ${message}`;
}

/**
 * Block Kit payload oluşturur.
 *
 * Yapı:
 *   Section  — emoji + severity + mesaj (başlık)
 *   Section  — metadata alanları (2 sütun grid, max 10 field)
 *   Divider
 *   Context  — <URL|label> mrkdwn linkleri (interactivity gerektirmez)
 *
 * Linklerde <URL|label> sözdizimi kullanılır; bu Slack mrkdwn formatıdır ve
 * Incoming Webhook'larla herhangi bir interactivity kurulumu olmadan çalışır.
 */
function buildSlackBlocks(
	message: string,
	severity: string,
	meta: Record<string, unknown>,
	alertsPageUrl: string,
	etherscanUrl: string,
): unknown[] {
	const emoji = SEVERITY_EMOJI[severity] ?? "⚪";
	const blocks: unknown[] = [];

	// 1. Başlık — severity + tam mesaj
	blocks.push({
		type: "section",
		text: {
			type: "mrkdwn",
			text: `${emoji} *${severity.toUpperCase()} · ${message}*`,
		},
	});

	// 2. Metadata alanları (öncelik sırasına göre, maks 10 field / 2 sütun)
	const fields: { type: string; text: string }[] = [];

	if (meta.contractAddress !== undefined) {
		const addr = truncateHex(str(meta.contractAddress));
		const name = str(meta.contractName);
		const symbol = str(meta.contractSymbol);
		let title = name;
		if (name && symbol) {
			title = `${name} (${symbol})`;
		} else if (!name && symbol) {
			title = symbol;
		}
		fields.push({
			type: "mrkdwn",
			text: title ? `*Kontrat:*\n${title}\n\`${addr}\`` : `*Kontrat:*\n\`${addr}\``,
		});
	}

	if (meta.amountFormatted !== undefined) {
		fields.push({ type: "mrkdwn", text: `*Miktar:*\n${str(meta.amountFormatted)}` });
	} else if (meta.amount !== undefined) {
		fields.push({ type: "mrkdwn", text: `*Miktar:*\n${str(meta.amount)}` });
	}

	if (meta.from !== undefined) {
		fields.push({ type: "mrkdwn", text: `*Gönderen:*\n\`${truncateHex(str(meta.from))}\`` });
	}

	if (meta.to !== undefined) {
		fields.push({ type: "mrkdwn", text: `*Alıcı:*\n\`${truncateHex(str(meta.to))}\`` });
	}

	if (meta.buyer !== undefined) {
		fields.push({ type: "mrkdwn", text: `*Alıcı (buyer):*\n\`${truncateHex(str(meta.buyer))}\`` });
	}

	if (meta.role !== undefined) {
		const role = str(meta.role);
		fields.push({
			type: "mrkdwn",
			text: `*Role:*\n\`${role.length > 20 ? `${role.slice(0, 14)}…` : role}\``,
		});
	}

	if (meta.account !== undefined) {
		fields.push({ type: "mrkdwn", text: `*Hesap:*\n\`${truncateHex(str(meta.account))}\`` });
	}

	if (meta.count !== undefined) {
		fields.push({ type: "mrkdwn", text: `*Sayı:*\n${str(meta.count)}` });
	}

	if (meta.previousOwner !== undefined) {
		fields.push({ type: "mrkdwn", text: `*Önceki sahip:*\n\`${truncateHex(str(meta.previousOwner))}\`` });
	}

	if (meta.newOwner !== undefined) {
		fields.push({ type: "mrkdwn", text: `*Yeni sahip:*\n\`${truncateHex(str(meta.newOwner))}\`` });
	}

	if (meta.wallet !== undefined) {
		fields.push({ type: "mrkdwn", text: `*Cüzdan:*\n\`${truncateHex(str(meta.wallet))}\`` });
	}

	if (meta.isEnabled !== undefined) {
		fields.push({ type: "mrkdwn", text: `*Aktif:*\n${str(meta.isEnabled)}` });
	}

	if (meta.previousToken !== undefined || meta.newToken !== undefined) {
		const prev = str(meta.previousToken);
		const next = str(meta.newToken);
		fields.push({
			type: "mrkdwn",
			text: `*Token:*\n\`${truncateHex(prev)}\` → \`${truncateHex(next)}\``,
		});
	}

	if (meta.previousDueDate !== undefined || meta.newDueDate !== undefined) {
		fields.push({
			type: "mrkdwn",
			text: `*Due date:*\n${str(meta.previousDueDate)} → ${str(meta.newDueDate)}`,
		});
	}

	if (meta.sender !== undefined) {
		fields.push({ type: "mrkdwn", text: `*Gönderen:*\n\`${truncateHex(str(meta.sender))}\`` });
	}

	if (meta.lastError !== undefined) {
		const errText = str(meta.lastError);
		fields.push({
			type: "mrkdwn",
			text: `*Hata:*\n${errText.slice(0, 100)}${errText.length > 100 ? "…" : ""}`,
		});
	}

	if (fields.length > 0) {
		blocks.push({ type: "section", fields: fields.slice(0, 10) });
	}

	// 3. Ayırıcı + gezinme linkleri
	// <URL|label> sözdizimi mrkdwn'dir; Incoming Webhook'ta interactivity gerektirmez.
	const linkParts: string[] = [`<${alertsPageUrl}|📊 Dashboard'da Gör>`];
	if (etherscanUrl) {
		linkParts.push(`<${etherscanUrl}|🔍 Etherscan'da Gör>`);
	}

	blocks.push({ type: "divider" });
	blocks.push({
		type: "context",
		elements: [{ type: "mrkdwn", text: linkParts.join("  ·  ") }],
	});

	return blocks;
}

async function sendSlack(message: string, severity: string, metadata?: Record<string, unknown>): Promise<void> {
	const url = process.env.SLACK_ALERT_WEBHOOK_URL;
	if (!url?.trim()) return;

	const dashboardBase = (process.env.DASHBOARD_URL ?? process.env.ALERT_DASHBOARD_URL ?? "http://localhost:5173").replace(/\/$/, "");
	const etherscanBase =
		process.env.ETHERSCAN_BASE ?? getExplorerBaseUrlForNetwork(getWorkerNetwork());
	const meta = metadata ?? {};
	const txHash = meta.txHash ? String(meta.txHash) : null;
	const etherscanUrl = txHash ? `${etherscanBase}/tx/${txHash}` : "";
	const alertsPageUrl = `${dashboardBase}/alerts`;

	const payload: Record<string, unknown> = {
		// Masaüstü bildirimi ve düz metin fallback
		text: buildSlackFallbackText(message, severity),
		// Block Kit görsel içerik
		blocks: buildSlackBlocks(message, severity, meta, alertsPageUrl, etherscanUrl),
	};

	try {
		const res = await fetch(url, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(payload),
		});
		if (!res.ok) {
			console.error("[alert] Slack webhook failed:", res.status, await res.text());
		}
	} catch (err) {
		console.error("[alert] Slack send error:", err);
	}
}

async function sendEmail(message: string, severity: string, metadata?: Record<string, unknown>): Promise<void> {
	const apiKey = process.env.RESEND_API_KEY;
	const recipients = process.env.ALERT_EMAIL_RECIPIENTS;
	if (!apiKey?.trim() || !recipients?.trim()) return;

	const toList = recipients.split(",").map((e) => e.trim()).filter(Boolean);
	if (toList.length === 0) return;

	const metaStr = formatMetadataShort(metadata);
	const body = metaStr ? `${message}\n\nMetadata: ${metaStr}` : message;
	const from = process.env.ALERT_EMAIL_FROM ?? "alerts@artsense.local";

	try {
		const res = await fetch("https://api.resend.com/emails", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Authorization: `Bearer ${apiKey}`,
			},
			body: JSON.stringify({
				from,
				to: toList,
				subject: `[ArtSense ${severity}] ${message.slice(0, 60)}${message.length > 60 ? "..." : ""}`,
				text: body,
			}),
		});
		if (!res.ok) {
			console.error("[alert] Resend API failed:", res.status, await res.text());
		}
	} catch (err) {
		console.error("[alert] Email send error:", err);
	}
}

/**
 * Alert oluşturur: DB'ye yazar, SSE ile UI'a push eder, severity'ye göre Slack/Email gönderir.
 * Her çağrıda her zaman bildirim gönderilir; throttle uygulanmaz.
 */
export async function createAlert(input: CreateAlertInput): Promise<string> {
	const id = await dbCreateAlert(input);
	const createdAt = new Date().toISOString();

	// SSE ile UI'a anlık push (polling beklemeden)
	emitNewAlert({
		id,
		type: input.type,
		severity: input.severity,
		code: input.code,
		message: input.message,
		metadata: input.metadata ?? null,
		readAt: null,
		createdAt,
	});

	const { severity, message, metadata } = input;

	// Slack/Email anlık gönderim (fire-and-forget) – her alert her zaman bildirilir
	if (shouldNotifySlack(severity)) {
		sendSlack(message, severity, metadata).catch(() => {});
	}
	if (shouldNotifyEmail(severity)) {
		sendEmail(message, severity, metadata).catch(() => {});
	}

	return id;
}
