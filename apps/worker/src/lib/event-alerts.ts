/**
 * Event tabanlı alert'ler – spike cache ve event hook.
 * ARTSENSE_ALERT_SISTEMI_TASARIMI.md Bölüm 10.4.
 * 4.2C: contractName/contractSymbol KnownContract DB'den okunur.
 *
 * Spike tespiti kontrat bazlıdır: her kontrat kendi pencere sayacını tutar.
 * Böylece farklı kontratlardan gelen eventler birbirinin spike eşiğini etkilemez.
 */
import type { ParsedEvent } from "@fragmented-art/db";
import { createAlert } from "./alert.js";
import { getArtSenseV1Address } from "./config.js";
// PERF-005: Her event için getKnownContract() DB sorgusunu önbelleğe alır (backfill'de N×DB'yi önler)
import { getCachedKnownContract } from "./contracts-cache.js";

const REFUND_SPIKE_THRESHOLD = 5;
const PROCEEDS_PAID_SPIKE_THRESHOLD = 10;
const SPIKE_WINDOW_MS = 60 * 1000; // 1 dakika
const PURCHASED_AMOUNT_THRESHOLD = 5;

// ArtSenseV1: Web2 refund spike eşiği (V3'ten bağımsız, aynı değer)
const V1_WEB2_REFUND_SPIKE_THRESHOLD = 5;

/** Kontrat bazlı spike durumu */
interface ContractSpikeState {
	/** Kayan penceredeki event timestamp'leri (ms) */
	timestamps: number[];
	/** Bu kontrat için son spike alert'in gönderildiği zaman (ms) */
	lastSpikeAlertAt: number;
}

/** contractAddress (lowercase) → spike state */
const refundSpikeByContract = new Map<string, ContractSpikeState>();
const proceedsPaidSpikeByContract = new Map<string, ContractSpikeState>();
/** ArtSenseV1 Web2UserRefunded spike takibi */
const v1Web2RefundSpikeByContract = new Map<string, ContractSpikeState>();

/**
 * Verilen kontrat için spike state'i döner; yoksa oluşturur.
 * Eski timestamp'leri window dışında olanları temizler.
 * Uzun süre event gelmemiş kontratların Map girdisini siler (bellek tasarrufu).
 */
function getSpikeState(
	map: Map<string, ContractSpikeState>,
	contractAddress: string,
): ContractSpikeState {
	const key = contractAddress.toLowerCase();
	let state = map.get(key);
	if (!state) {
		state = { timestamps: [], lastSpikeAlertAt: 0 };
		map.set(key, state);
	}

	// Pencere dışı kalan eski timestamp'leri temizle
	const cutoff = Date.now() - SPIKE_WINDOW_MS;
	while (state.timestamps.length > 0 && state.timestamps[0]! < cutoff) {
		state.timestamps.shift();
	}

	// Bellek tasarrufu: timestamps boş ve son spike uzun zaman önceyse girdiyi kaldır
	if (state.timestamps.length === 0 && Date.now() - state.lastSpikeAlertAt > SPIKE_WINDOW_MS * 60) {
		map.delete(key);
		// Silinen girdi yerine yeni boş state döndür (bu çağrı için geçerli)
		return { timestamps: [], lastSpikeAlertAt: 0 };
	}

	return state;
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

	const { type, args, transactionHash, contractAddress, fromAddress } = event;
	const txHash = typeof transactionHash === "string" ? transactionHash : String(transactionHash);

	// PERF-005: TTL cache kullan — her event için DB sorgusu atılmaz
	const known = await getCachedKnownContract(contractAddress);
	// V1 is not in known_contracts (factory-deployed V3 only) — identify it by address
	const v1Address = getArtSenseV1Address();
	const isV1 = !!v1Address && contractAddress.toLowerCase() === v1Address.toLowerCase();
	const contractName = known?.name ?? (isV1 ? "ArtSenseV1" : "ArtSense");
	const contractSymbol = known?.symbol ?? (isV1 ? "ASV1" : null);

	const baseMeta: Record<string, unknown> = {
		eventType: type,
		txHash,
		contractAddress: contractAddress.toLowerCase(),
		contractName,
		...(contractSymbol ? { contractSymbol } : {}),
		...(fromAddress ? { executor: fromAddress } : {}),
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
			const refundState = getSpikeState(refundSpikeByContract, contractAddress);
			refundState.timestamps.push(now);
			if (
				refundState.timestamps.length > REFUND_SPIKE_THRESHOLD &&
				now - refundState.lastSpikeAlertAt > SPIKE_WINDOW_MS
			) {
				refundState.lastSpikeAlertAt = now;
				await createAlert({
					type: "event_sales",
					severity: "high",
					code: "refund_spike",
					message: `Refund spike: ${refundState.timestamps.length} Refunded son 1 dakikada`,
					metadata: { ...baseMeta, count: refundState.timestamps.length, windowMinutes: 1 },
				});
			}
			break;
		}
		case "ProceedsPaid": {
			const now = Date.now();
			const proceedsState = getSpikeState(proceedsPaidSpikeByContract, contractAddress);
			proceedsState.timestamps.push(now);
			if (
				proceedsState.timestamps.length > PROCEEDS_PAID_SPIKE_THRESHOLD &&
				now - proceedsState.lastSpikeAlertAt > SPIKE_WINDOW_MS
			) {
				proceedsState.lastSpikeAlertAt = now;
				await createAlert({
					type: "event_financial",
					severity: "high",
					code: "proceeds_paid_spike",
					message: `ProceedsPaid spike: ${proceedsState.timestamps.length} event son 1 dakikada`,
					metadata: { ...baseMeta, count: proceedsState.timestamps.length, windowMinutes: 1 },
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
			await createAlert({
				type: "event_admin",
				severity: "high",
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
				severity: "medium",
				code: "sale_enabled_updated",
				message: isEnabled ? "Satış açıldı" : "Satış kapatıldı",
				metadata: { ...baseMeta, isEnabled },
			});
			break;
		}
		case "OwnerMinted": {
			const to = args.to;
			const quantity = parseAmount(args.quantity);
			await createAlert({
				type: "event_admin",
				severity: "medium",
				code: "owner_minted",
				message: `Owner mint: ${quantity || "?"} adet ${to ? `→ ${String(to)}` : ""}`,
				metadata: {
					...baseMeta,
					to,
					quantity,
					args,
				},
			});
			break;
		}
		case "MaxPerWalletUpdated": {
			// V3: previousMaxPerWallet / newMaxPerWallet
			// V1: oldLimit / newLimit
			const prevLimit = args.previousMaxPerWallet ?? args.oldLimit;
			const nextLimit = args.newMaxPerWallet ?? args.newLimit;
			await createAlert({
				type: "event_admin",
				severity: "medium",
				code: "max_per_wallet_updated",
				message: `Cüzdan başına maksimum mint limiti güncellendi: ${prevLimit ?? "?"} → ${nextLimit ?? "?"}`,
				metadata: {
					...baseMeta,
					previousMaxPerWallet: prevLimit,
					newMaxPerWallet: nextLimit,
					args,
				},
			});
			break;
		}
		case "SaleQuantitiesUpdated": {
			await createAlert({
				type: "event_admin",
				severity: "medium",
				code: "sale_quantities_updated",
				message: "Satış adetleri (public/reserve) güncellendi",
				metadata: {
					...baseMeta,
					previousPublicSaleQuantity: (args as Record<string, unknown>).previousPublicSaleQuantity,
					newPublicSaleQuantity: (args as Record<string, unknown>).newPublicSaleQuantity,
					previousReserveSaleQuantity: (args as Record<string, unknown>).previousReserveSaleQuantity,
					newReserveSaleQuantity: (args as Record<string, unknown>).newReserveSaleQuantity,
					args,
				},
			});
			break;
		}
		case "SalePricesUpdated": {
			await createAlert({
				type: "event_admin",
				severity: "medium",
				code: "sale_prices_updated",
				message: "Satış fiyatları güncellendi",
				metadata: {
					...baseMeta,
					previousPublicSalePrice: (args as Record<string, unknown>).previousPublicSalePrice,
					newPublicSalePrice: (args as Record<string, unknown>).newPublicSalePrice,
					previousReserveSalePrice: (args as Record<string, unknown>).previousReserveSalePrice,
					newReserveSalePrice: (args as Record<string, unknown>).newReserveSalePrice,
					args,
				},
			});
			break;
		}
		case "RefundParamsUpdated": {
			await createAlert({
				type: "event_admin",
				severity: "medium",
				code: "refund_params_updated",
				message: "İade parametreleri güncellendi",
				metadata: {
					...baseMeta,
					previousParams: (args as Record<string, unknown>).previousParams,
					newParams: (args as Record<string, unknown>).newParams,
					args,
				},
			});
			break;
		}
		case "AuctionProceedsPerTokenUpdated": {
			await createAlert({
				type: "event_admin",
				severity: "medium",
				code: "auction_proceeds_updated",
				message: "Açık artırma token başına gelir parametreleri güncellendi",
				metadata: {
					...baseMeta,
					previousProceedsPerToken: (args as Record<string, unknown>).previousProceedsPerToken,
					newProceedsPerToken: (args as Record<string, unknown>).newProceedsPerToken,
					args,
				},
			});
			break;
		}
		case "OwnershipTransferred": {
			const previousOwner = args.previousOwner ?? args.previous;
			const newOwner = args.newOwner ?? args.new;
			await createAlert({
				type: "event_security",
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

		// ─── ArtSenseV1 olayları ───────────────────────────────────────────────

		case "OwnershipTransferStarted": {
			// Ownable2Step: sahiplik devri başlatıldı, henüz kabul edilmedi
			const previousOwner = args.previousOwner;
			const newOwner = args.newOwner;
			await createAlert({
				type: "event_security",
				severity: "high",
				code: "ownership_transfer_started",
				message: `Sahiplik devri başlatıldı: ${String(previousOwner)} → ${String(newOwner)} (henüz onaylanmadı)`,
				metadata: { ...baseMeta, previousOwner, newOwner },
			});
			break;
		}

		case "Web2UserMinted": {
			const to = args.to;
			const quantity = parseAmount(args.quantity);
			const fromRefunded = parseAmount(args.fromRefunded);
			const fromMint = parseAmount(args.fromMint);
			await createAlert({
				type: "event_sales",
				severity: "low",
				code: "web2_user_minted",
				message: `Web2 kullanıcısına ${quantity} token dağıtıldı${to ? ` → ${String(to).substring(0, 10)}...` : ""}${fromRefunded > 0 ? ` (${fromRefunded} refunded'dan)` : ""}`,
				metadata: { ...baseMeta, to, quantity, fromRefunded, fromMint },
			});
			break;
		}

		case "Web2UserRefunded": {
			// Spike tespiti: kısa sürede çok fazla iade → yüksek öncelikli alert
			const refundedUser = args.user;
			const refundedTokenId = args.tokenId;
			const now = Date.now();
			const v1RefundState = getSpikeState(v1Web2RefundSpikeByContract, contractAddress);
			v1RefundState.timestamps.push(now);

			if (
				v1RefundState.timestamps.length > V1_WEB2_REFUND_SPIKE_THRESHOLD &&
				now - v1RefundState.lastSpikeAlertAt > SPIKE_WINDOW_MS
			) {
				v1RefundState.lastSpikeAlertAt = now;
				await createAlert({
					type: "event_sales",
					severity: "high",
					code: "v1_web2_refund_spike",
					message: `Web2 iade spike: ${v1RefundState.timestamps.length} iade son 1 dakikada`,
					metadata: { ...baseMeta, count: v1RefundState.timestamps.length, windowMinutes: 1 },
				});
			} else {
				await createAlert({
					type: "event_sales",
					severity: "medium",
					code: "web2_user_refunded",
					message: `Web2 iade: token #${String(refundedTokenId)}${refundedUser ? ` ← ${String(refundedUser).substring(0, 10)}...` : ""}`,
					metadata: { ...baseMeta, user: refundedUser, tokenId: refundedTokenId },
				});
			}
			break;
		}

		case "AuctionFullySettledUpdated": {
			const newSettledValue = args.newValue === true || args.newValue === "true";
			const oldSettledValue = args.oldValue === true || args.oldValue === "true";
			if (newSettledValue) {
				// Müzayede tamamlandı: kritik — tüm metadata güncellenmeli
				await createAlert({
					type: "event_admin",
					severity: "critical",
					code: "auction_fully_settled",
					message: "Müzayede tamamen tamamlandı (auctionFullySettled = true) — tüm token metadata'ları settled URI'ya geçti",
					metadata: { ...baseMeta, oldValue: oldSettledValue, newValue: newSettledValue },
				});
			} else {
				// Settlement geri alındı: beklenmedik durum
				await createAlert({
					type: "event_admin",
					severity: "high",
					code: "auction_settlement_reverted",
					message: "Settlement bayrağı geri alındı (auctionFullySettled = false) — token metadata'ları unsettled URI'ya döndü",
					metadata: { ...baseMeta, oldValue: oldSettledValue, newValue: newSettledValue },
				});
			}
			break;
		}

		case "AuctionPaymentStatusUpdated": {
			const tokenOwner = args.tokenOwner;
			const paymentCount = parseAmount(args.paymentCount);
			await createAlert({
				type: "event_admin",
				severity: "low",
				code: "auction_payment_status_updated",
				message: `Ödeme durumu güncellendi: ${paymentCount} token${tokenOwner ? ` — ${String(tokenOwner).substring(0, 10)}...` : ""}`,
				metadata: { ...baseMeta, tokenOwner, paymentCount },
			});
			break;
		}

		case "TokenURIsUpdated": {
			await createAlert({
				type: "event_admin",
				severity: "medium",
				code: "token_uris_updated",
				message: "Token URI'leri güncellendi (unsettled ve/veya settled)",
				metadata: {
					...baseMeta,
					oldUnsettled: args.oldUnsettled,
					newUnsettled: args.newUnsettled,
					oldSettled: args.oldSettled,
					newSettled: args.newSettled,
				},
			});
			break;
		}

		case "ContractURIUpdated": {
			await createAlert({
				type: "event_admin",
				severity: "low",
				code: "contract_uri_updated",
				message: "Kontrat metadata URI'si güncellendi",
				metadata: {
					...baseMeta,
					oldContractURI: args.oldContractURI,
					newContractURI: args.newContractURI,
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
				type: "event_security",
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
				type: "event_security",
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
				type: "event_security",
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
