/**
 * SSE (Server-Sent Events) broadcast için EventEmitter
 * Yeni event DB'ye eklendiğinde SSE client'lara bildirir
 *
 * PERF-004: Aktif SSE bağlantı sayısı sınırlandırılmıştır.
 * - Dev:  MAX_SSE_CONNECTIONS = 200 (test ve HMR için geniş marj)
 * - Prod: MAX_SSE_CONNECTIONS = 50  (admin paneli; 1–5 aktif kullanıcı beklenir)
 *
 * Slot dolduğunda yeni bağlantı 503 ile reddedilir.
 * Bağlantı kapandığında slot otomatik serbest bırakılır.
 */
import { EventEmitter } from "events";
import type { ParsedEvent } from "@fragmented-art/db";

const IS_PROD = process.env.NODE_ENV === "production";
const MAX_SSE_CONNECTIONS = IS_PROD ? 50 : 200;

export const eventEmitter = new EventEmitter();
eventEmitter.setMaxListeners(MAX_SSE_CONNECTIONS + 10); // küçük tampon

const SSE_EVENT = "newEvent";

/**
 * Yeni eklenen event'leri SSE client'lara broadcast et
 */
export function emitNewEvents(events: ParsedEvent[]): void {
	for (const event of events) {
		eventEmitter.emit(SSE_EVENT, event);
	}
}

// ─── Event SSE bağlantı slotları ─────────────────────────────────────────────

let activeEventSse = 0;

/** Event SSE için slot talep et. Dolu ise false döner → 503 gönder. */
export function acquireEventSseSlot(): boolean {
	if (activeEventSse >= MAX_SSE_CONNECTIONS) return false;
	activeEventSse++;
	return true;
}

/** Event SSE bağlantısı kapandığında slotu serbest bırak. */
export function releaseEventSseSlot(): void {
	activeEventSse = Math.max(0, activeEventSse - 1);
}

/** Anlık aktif event SSE bağlantı sayısı (monitoring için). */
export function getActiveEventSseCount(): number {
	return activeEventSse;
}

// ─── Alert SSE bağlantı slotları ─────────────────────────────────────────────

/** Alert SSE – yeni alert oluşturulduğunda UI ve üçüncü parti (Slack vb.) entegrasyonu için */
export const alertEmitter = new EventEmitter();
alertEmitter.setMaxListeners(MAX_SSE_CONNECTIONS + 10);

let activeAlertSse = 0;

/** Alert SSE için slot talep et. Dolu ise false döner → 503 gönder. */
export function acquireAlertSseSlot(): boolean {
	if (activeAlertSse >= MAX_SSE_CONNECTIONS) return false;
	activeAlertSse++;
	return true;
}

/** Alert SSE bağlantısı kapandığında slotu serbest bırak. */
export function releaseAlertSseSlot(): void {
	activeAlertSse = Math.max(0, activeAlertSse - 1);
}

/** Anlık aktif alert SSE bağlantı sayısı (monitoring için). */
export function getActiveAlertSseCount(): number {
	return activeAlertSse;
}

export interface AlertSSEPayload {
	id: string;
	type: string;
	severity: string;
	code: string;
	message: string;
	metadata: unknown;
	readAt: string | null;
	createdAt: string;
}

/**
 * Yeni alert oluşturulduğunda SSE client'lara broadcast et (anlık UI güncellemesi)
 */
export function emitNewAlert(alert: AlertSSEPayload): void {
	alertEmitter.emit("newAlert", alert);
}
