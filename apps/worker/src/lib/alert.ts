/**
 * Alert servisi – DB'ye yazar, Slack/Email bildirimlerini gönderir.
 * Bölüm 8 (Bildirim Kanalları) ve Adım 10.2'ye göre.
 */
import { createAlert as dbCreateAlert, type CreateAlertInput } from "@fragmented-art/db";

const SLACK_SEVERITIES = ["critical", "high", "medium"] as const;
const EMAIL_SEVERITIES = ["critical", "high"] as const;
const THROTTLE_MS = 5 * 60 * 1000; // 5 dakika

/** code -> last notification timestamp (Slack/Email için) */
const notificationThrottle = new Map<string, number>();

function shouldNotifySlack(severity: string): boolean {
	return (SLACK_SEVERITIES as readonly string[]).includes(severity);
}

function shouldNotifyEmail(severity: string): boolean {
	return (EMAIL_SEVERITIES as readonly string[]).includes(severity);
}

function isThrottled(code: string): boolean {
	const last = notificationThrottle.get(code);
	if (!last) return false;
	return Date.now() - last < THROTTLE_MS;
}

function markNotified(code: string): void {
	notificationThrottle.set(code, Date.now());
}

function formatMetadataShort(metadata?: Record<string, unknown>): string {
	if (!metadata || Object.keys(metadata).length === 0) return "";
	return Object.entries(metadata)
		.slice(0, 5)
		.map(([k, v]) => {
			const val = typeof v === "object" ? JSON.stringify(v) : String(v);
			const str = val.length > 50 ? `${val.slice(0, 47)}...` : val;
			return `${k}=${str}`;
		})
		.join(", ");
}

async function sendSlack(message: string, severity: string, metadata?: Record<string, unknown>): Promise<void> {
	const url = process.env.SLACK_ALERT_WEBHOOK_URL;
	if (!url?.trim()) return;

	const metaStr = formatMetadataShort(metadata);
	const text = metaStr ? `[${severity}] ${message}\n${metaStr}` : `[${severity}] ${message}`;

	try {
		const res = await fetch(url, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				text,
				username: "ArtSense Alerts",
				icon_emoji: ":warning:",
			}),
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
 * Alert oluşturur: DB'ye yazar, severity'ye göre Slack/Email gönderir.
 * Throttling: Aynı code 5 dakika içinde tekrar bildirim göndermez (DB yazımı her zaman yapılır).
 */
export async function createAlert(input: CreateAlertInput): Promise<string> {
	const id = await dbCreateAlert(input);

	const { code, severity, message, metadata } = input;
	const throttleKey = `${code}:${severity}`;

	if (isThrottled(throttleKey)) {
		return id;
	}

	markNotified(throttleKey);

	if (shouldNotifySlack(severity)) {
		sendSlack(message, severity, metadata).catch(() => {});
	}
	if (shouldNotifyEmail(severity)) {
		sendEmail(message, severity, metadata).catch(() => {});
	}

	return id;
}
