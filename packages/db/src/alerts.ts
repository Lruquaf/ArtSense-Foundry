import type { Prisma } from "@prisma/client";
import { prisma } from "./client.js";

export type AlertType =
	| "operational"
	| "event_financial"
	| "event_sales"
	| "event_admin"
	| "event_security";

export type AlertSeverity = "critical" | "high" | "medium" | "low";

export interface CreateAlertInput {
	type: AlertType;
	severity: AlertSeverity;
	code: string;
	message: string;
	metadata?: Record<string, unknown>;
}

export interface GetAlertsFilters {
	severity?: AlertSeverity;
	type?: AlertType;
	from?: Date;
	to?: Date;
	limit?: number;
	offset?: number;
	/** 4.3: Opsiyonel kontrat adresi filtresi (metadata.contractAddress) */
	contractAddress?: string;
}

export interface GetAlertsResult {
	items: Array<{
		id: string;
		type: string;
		severity: string;
		code: string;
		message: string;
		metadata: unknown;
		readAt: Date | null;
		createdAt: Date;
	}>;
	total: number;
}

/**
 * Yeni alert oluşturur.
 * Worker tarafından createAlert helper ile çağrılır.
 */
export async function createAlert(input: CreateAlertInput): Promise<string> {
	const alert = await prisma.alert.create({
		data: {
			type: input.type,
			severity: input.severity,
			code: input.code,
			message: input.message,
			metadata: (input.metadata ?? undefined) as object | undefined,
		},
	});
	return alert.id;
}

/**
 * Belirtilen alert'i okundu olarak işaretler.
 * PATCH /api/alerts/:id/read endpoint'i tarafından çağrılır.
 */
export async function markAlertAsRead(id: string): Promise<void> {
	await prisma.alert.update({
		where: { id },
		data: { readAt: new Date() },
	});
}

/**
 * Tüm okunmamış alert'leri okundu olarak işaretler.
 * PATCH /api/alerts/read-all endpoint'i tarafından çağrılır.
 */
export async function markAllAlertsAsRead(): Promise<number> {
	const result = await prisma.alert.updateMany({
		where: { readAt: null },
		data: { readAt: new Date() },
	});
	return result.count;
}

/**
 * Alert'leri filtreli listeler.
 * GET /api/alerts endpoint'i için kullanılır.
 */
export async function getAlerts(
	filters: GetAlertsFilters = {},
): Promise<GetAlertsResult> {
	const { severity, type, from, to, limit = 50, offset = 0, contractAddress } = filters;

	const where: Prisma.AlertWhereInput = {};

	if (severity) where.severity = severity;
	if (type) where.type = type;

	if (from || to) {
		where.createdAt = {};
		if (from) where.createdAt.gte = from;
		if (to) where.createdAt.lte = to;
	}

	// 4.3: metadata.contractAddress filtresi (JSON path)
	if (contractAddress?.trim()) {
		const addr = contractAddress.trim().toLowerCase();
		where.metadata = {
			path: ["contractAddress"],
			equals: addr,
		};
	}

	const [items, total] = await Promise.all([
		prisma.alert.findMany({
			where,
			orderBy: { createdAt: "desc" },
			take: Math.min(limit, 200),
			skip: offset,
		}),
		prisma.alert.count({ where }),
	]);

	return {
		items: items.map((a) => ({
			id: a.id,
			type: a.type,
			severity: a.severity,
			code: a.code,
			message: a.message,
			metadata: a.metadata,
			readAt: a.readAt,
			createdAt: a.createdAt,
		})),
		total,
	};
}
