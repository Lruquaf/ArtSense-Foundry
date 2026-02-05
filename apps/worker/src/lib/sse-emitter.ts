/**
 * SSE (Server-Sent Events) broadcast için EventEmitter
 * Yeni event DB'ye eklendiğinde SSE client'lara bildirir
 */
import { EventEmitter } from "events";
import type { ParsedEvent } from "@fragmented-art/db";

export const eventEmitter = new EventEmitter();
eventEmitter.setMaxListeners(100);

const SSE_EVENT = "newEvent";

/**
 * Yeni eklenen event'leri SSE client'lara broadcast et
 */
export function emitNewEvents(events: ParsedEvent[]): void {
	for (const event of events) {
		eventEmitter.emit(SSE_EVENT, event);
	}
}
