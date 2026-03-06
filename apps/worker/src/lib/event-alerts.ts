/**
 * Event tabanlı alert'ler – spike cache ve event hook.
 * ARTSENSE_ALERT_SISTEMI_TASARIMI.md Bölüm 10.4.
 * 4.2C: contractName/contractSymbol KnownContract DB'den okunur.
 */
import type { ParsedEvent } from "@fragmented-art/db";
import { getKnownContract } from "@fragmented-art/db";
import { createAlert } from "./alert.js";

const REFUND_SPIKE_THRESHOLD = 5;
const PROCEEDS_PAID_SPIKE_THRESHOLD = 10;
const SPIKE_WINDOW_MS = 60 * 1000; // 1 dakika
const PURCHASED_AMOUNT_THRESHOLD = 5;

/** Son 1 dakikadaki event timestamp'leri (spike hesabı için) */
const refundTimestamps: number[] = [];
const proceedsPaidTimestamps: number[] = [];

/** Son spike alert zamanı (aynı spike için tekrar alert önlemek) */
let lastRefundSpikeAlertAt = 0;
let lastProceedsPaidSpikeAlertAt = 0;

function pruneOld(timestamps: number[], windowMs: number): void {
	const cutoff = Date.now() - windowMs;
	while (timestamps.length > 0 && timestamps[0]! < cutoff) {
		timestamps.shift();
	}
}

function parseAmount(val: unknown): number {
	if (val === undefined || val === null) return 0;
	if (typeof val === "number") return val;
	if (typeof val === "bigint") return Number(val);
	const s = String(val);
	const n = parseInt(s, 10);
	return isNaN(n) ? 0 : n;
}

function formatAmountUSDC(raw: string | number | undefined): string {
	if (raw === undefined || raw === null) return "0";
	const n = typeof raw === "string" ? BigInt(raw) : BigInt(Number(raw));
	return `${Number(n) / 1_000_000} USDC`;
}

export interface CheckEventAlertOptions {
	/** Backfill kaynaklı event ise true. Stale threshold uygulanır. */
	fromBackfill?: boolean;
	/** Stale eşiği (saat). Varsayılan 24. */
	staleThresholdHours?: number;
}

/**
 * Her yeni event (webhook veya gap backfill'den) için alert koşullarını kontrol eder.
 * 4.2C: contractName/contractSymbol DB'den (KnownContract) okunur.
 * Backfill event'leri: staleThresholdHours'tan eski event'ler için per-event alert oluşturulmaz.
 */
export async function checkEventAlert(
	event: ParsedEvent,
	options?: CheckEventAlertOptions,
): Promise<void> {
	const { fromBackfill, staleThresholdHours = 24 } = options ?? {};
	if (fromBackfill && staleThresholdHours > 0) {
		const blockTs = event.blockTimestamp ?? 0;
		const ageSeconds = Math.floor(Date.now() / 1000) - blockTs;
		if (ageSeconds > staleThresholdHours * 3600) {
			return; // Stale event – per-event alert oluşturma
		}
	}

	const { type, args, transactionHash, contractAddress } = event;
	const txHash = typeof transactionHash === "string" ? transactionHash : String(transactionHash);

	const known = await getKnownContract(contractAddress);
	const contractName = known?.name ?? "ArtSenseV3";
	const contractSymbol = known?.symbol ?? null;

	const baseMeta: Record<string, unknown> = {
		eventType: type,
		txHash,
		contractAddress: contractAddress.toLowerCase(),
		contractName,
		...(contractSymbol ? { contractSymbol } : {}),
	};

	switch (type) {
		case "Withdraw": {
			const to = args.to ?? args.toAddress;
			const amount = args.amount;
			await createAlert({
				type: "event_financial",
				severity: "high",
				code: "withdraw",
				message: `Withdraw: ${formatAmountUSDC(amount as string)}`,
				metadata: { ...baseMeta, to, amount, amountFormatted: formatAmountUSDC(amount as string) },
			});
			break;
		}
		case "Deposit": {
			const from = args.from ?? args.fromAddress;
			const amount = args.amount;
			await createAlert({
				type: "event_financial",
				severity: "high",
				code: "deposit",
				message: `Deposit: ${formatAmountUSDC(amount as string)}`,
				metadata: { ...baseMeta, from, amount, amountFormatted: formatAmountUSDC(amount as string) },
			});
			break;
		}
		case "Refunded": {
			const now = Date.now();
			refundTimestamps.push(now);
			pruneOld(refundTimestamps, SPIKE_WINDOW_MS);
			if (refundTimestamps.length > REFUND_SPIKE_THRESHOLD && now - lastRefundSpikeAlertAt > SPIKE_WINDOW_MS) {
				lastRefundSpikeAlertAt = now;
				await createAlert({
					type: "event_sales",
					severity: "high",
					code: "refund_spike",
					message: `Refund spike: ${refundTimestamps.length} Refunded son 1 dakikada`,
					metadata: { ...baseMeta, count: refundTimestamps.length, windowMinutes: 1 },
				});
			}
			break;
		}
		case "ProceedsPaid": {
			const now = Date.now();
			proceedsPaidTimestamps.push(now);
			pruneOld(proceedsPaidTimestamps, SPIKE_WINDOW_MS);
			if (
				proceedsPaidTimestamps.length > PROCEEDS_PAID_SPIKE_THRESHOLD &&
				now - lastProceedsPaidSpikeAlertAt > SPIKE_WINDOW_MS
			) {
				lastProceedsPaidSpikeAlertAt = now;
				await createAlert({
					type: "event_financial",
					severity: "high",
					code: "proceeds_paid_spike",
					message: `ProceedsPaid spike: ${proceedsPaidTimestamps.length} event son 1 dakikada`,
					metadata: { ...baseMeta, count: proceedsPaidTimestamps.length, windowMinutes: 1 },
				});
			}
			break;
		}
		case "Purchased": {
			const amount = parseAmount(args.amount);
			if (amount > PURCHASED_AMOUNT_THRESHOLD) {
				await createAlert({
					type: "event_sales",
					severity: "high",
					code: "purchased_large",
					message: `Büyük alım: ${amount} adet`,
					metadata: {
						...baseMeta,
						buyer: args.buyer,
						amount,
						totalPaid: args.totalPaid,
					},
				});
			}
			break;
		}
		case "PaymentTokenUpdated": {
			await createAlert({
				type: "event_admin",
				severity: "high",
				code: "payment_token_updated",
				message: "Payment token değiştirildi",
				metadata: { ...baseMeta, previousToken: args.previousToken, newToken: args.newToken },
			});
			break;
		}
		case "DueDateUpdated": {
			console.log("[event-alerts] Creating due_date_updated alert for", contractAddress);
			await createAlert({
				type: "event_admin",
				severity: "medium",
				code: "due_date_updated",
				message: "Due date güncellendi",
				metadata: {
					...baseMeta,
					previousDueDate: args.previousDueDate,
					newDueDate: args.newDueDate,
				},
			});
			break;
		}
		case "SaleEnabledUpdated": {
			const isEnabled = args.isEnabled === true || args.isEnabled === "true" || args.isEnabled === 1;
			await createAlert({
				type: "event_admin",
				severity: "low",
				code: "sale_enabled_updated",
				message: isEnabled ? "Satış açıldı" : "Satış kapatıldı",
				metadata: { ...baseMeta, isEnabled },
			});
			break;
		}
		case "OwnershipTransferred": {
			const previousOwner = args.previousOwner ?? args.previous;
			const newOwner = args.newOwner ?? args.new;
			await createAlert({
				type: "event_admin",
				severity: "critical",
				code: "ownership_transferred",
				message: `Kontrat sahipliği devredildi: ${String(previousOwner)} → ${String(newOwner)}`,
				metadata: {
					...baseMeta,
					previousOwner,
					newOwner,
				},
			});
			break;
		}
		case "WalletLimitExclusionUpdated": {
			const wallet = args.wallet;
			const isExcluded = args.isExcluded === true || args.isExcluded === "true" || args.isExcluded === 1;
			await createAlert({
				type: "event_admin",
				severity: "medium",
				code: "wallet_limit_exclusion_updated",
				message: `Wallet limit exclusion ${isExcluded ? "eklendi" : "kaldırıldı"}: ${String(wallet)}`,
				metadata: {
					...baseMeta,
					wallet,
					isExcluded,
				},
			});
			break;
		}
		case "RoleGranted": {
			const role = args.role;
			const account = args.account;
			const sender = args.sender;
			await createAlert({
				type: "event_admin",
				severity: "critical",
				code: "role_granted",
				message: `Role verildi: ${String(account)} (role: ${String(role).substring(0, 10)}...)`,
				metadata: {
					...baseMeta,
					role,
					account,
					sender,
				},
			});
			break;
		}
		case "RoleRevoked": {
			const role = args.role;
			const account = args.account;
			const sender = args.sender;
			await createAlert({
				type: "event_admin",
				severity: "critical",
				code: "role_revoked",
				message: `Role iptal edildi: ${String(account)} (role: ${String(role).substring(0, 10)}...)`,
				metadata: {
					...baseMeta,
					role,
					account,
					sender,
				},
			});
			break;
		}
		case "RoleAdminChanged": {
			const role = args.role;
			const previousAdminRole = args.previousAdminRole;
			const newAdminRole = args.newAdminRole;
			await createAlert({
				type: "event_admin",
				severity: "critical",
				code: "role_admin_changed",
				message: `Role admin değiştirildi (role: ${String(role).substring(0, 10)}...)`,
				metadata: {
					...baseMeta,
					role,
					previousAdminRole,
					newAdminRole,
				},
			});
			break;
		}
		default:
			break;
	}
}
