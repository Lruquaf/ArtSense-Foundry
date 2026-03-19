import { useEffect, useMemo, useState } from "react";
import { useActiveAccount, useActiveWalletChain } from "thirdweb/react";
import { readContract, getContract } from "thirdweb";
import type { FunctionDefinition, OwnerFunction, TransactionMode } from "@/lib/tx-builder/types";
import { ArtSenseV3ABI } from "@fragmented-art/contracts";
import { getClient } from "../web3";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";
import { SAFE_CONFIG, getSafeAddress, isSafeSigner } from "../safe/config";
import { useSafeWallet } from "./useSafeWallet";
import { keccak256, toBytes } from "viem";
import { isRateLimitError, withRetry } from "@/lib/rpc/retry";

type AccessStatus = "unknown" | "allowed" | "forbidden" | "misconfigured";

interface FunctionAccessGuardResult {
	isChecking: boolean;
	status: AccessStatus;
	reason?: string;
	requiredRole?: "OPERATOR_ROLE" | "DEFAULT_ADMIN_ROLE";
}

const REQUIRED_ROLE_BY_FUNCTION: Partial<
	Record<OwnerFunction, "OPERATOR_ROLE" | "DEFAULT_ADMIN_ROLE">
> = {
	ownerMint: "OPERATOR_ROLE",
	purchaseForWeb2User: "OPERATOR_ROLE",
	refundForWeb2User: "OPERATOR_ROLE",
	payProceeds: "OPERATOR_ROLE",
	setSaleEnabled: "OPERATOR_ROLE",
	setMaxPerWallet: "OPERATOR_ROLE",
	addWalletLimitExcludedWallet: "OPERATOR_ROLE",
	removeWalletLimitExcludedWallet: "OPERATOR_ROLE",
	setSaleQuantities: "OPERATOR_ROLE",
	setSalePrices: "OPERATOR_ROLE",
	setRefundParams: "OPERATOR_ROLE",
	setBaseContractURI: "OPERATOR_ROLE",
	setTokenURIs: "OPERATOR_ROLE",
	pause: "OPERATOR_ROLE",

	withdraw: "DEFAULT_ADMIN_ROLE",
	deposit: "DEFAULT_ADMIN_ROLE",
	setPaymentToken: "DEFAULT_ADMIN_ROLE",
	setDueDate: "DEFAULT_ADMIN_ROLE",
	setAuctionProceeds: "DEFAULT_ADMIN_ROLE",
	unpause: "DEFAULT_ADMIN_ROLE",
};

const ROLE_IDS: Record<"OPERATOR_ROLE" | "DEFAULT_ADMIN_ROLE", `0x${string}`> = {
	OPERATOR_ROLE: keccak256(toBytes("OPERATOR_ROLE")),
	DEFAULT_ADMIN_ROLE: `0x${"0".repeat(64)}`,
};

const ROLE_CACHE_TTL_MS = 30_000;
const roleCheckCache = new Map<string, { value: boolean; timestamp: number }>();
const roleCheckPending = new Map<string, Promise<boolean>>();

function getRoleCacheKey(params: {
	chainId: number;
	contractAddress: string;
	roleId: string;
	targetAddress: string;
}): string {
	return [
		params.chainId,
		params.contractAddress.toLowerCase(),
		params.roleId.toLowerCase(),
		params.targetAddress.toLowerCase(),
	].join(":");
}

async function readHasRoleWithCache(params: {
	chainId: number;
	contractAddress: `0x${string}`;
	targetAddress: `0x${string}`;
	roleId: `0x${string}`;
	client: ReturnType<typeof getClient>;
	chain: NonNullable<ReturnType<typeof useActiveWalletChain>>;
}): Promise<boolean> {
	const cacheKey = getRoleCacheKey({
		chainId: params.chainId,
		contractAddress: params.contractAddress,
		roleId: params.roleId,
		targetAddress: params.targetAddress,
	});
	const now = Date.now();
	const cached = roleCheckCache.get(cacheKey);
	if (cached && now - cached.timestamp < ROLE_CACHE_TTL_MS) {
		return cached.value;
	}

	const pending = roleCheckPending.get(cacheKey);
	if (pending) {
		return pending;
	}

	const requestPromise = (async () => {
		const artSenseContract = getContract({
			client: params.client,
			chain: params.chain,
			address: params.contractAddress,
			abi: ArtSenseV3ABI,
		});
		const hasRole = await withRetry(
			() =>
				readContract({
					contract: artSenseContract,
					method: "function hasRole(bytes32 role, address account) view returns (bool)",
					params: [params.roleId, params.targetAddress],
				}),
			{ retries: 3, retryOn: isRateLimitError }
		);
		const normalized = Boolean(hasRole);
		roleCheckCache.set(cacheKey, {
			value: normalized,
			timestamp: Date.now(),
		});
		return normalized;
	})()
		.finally(() => {
			roleCheckPending.delete(cacheKey);
		});

	roleCheckPending.set(cacheKey, requestPromise);
	return requestPromise;
}

const SAFE_METADATA_CACHE_TTL_MS = 60_000;

export interface SafeMetadata {
	owners: string[] | null;
	threshold: number;
}

const safeMetadataCache = new Map<string, { data: SafeMetadata; timestamp: number }>();
const safeMetadataPending = new Map<string, Promise<SafeMetadata>>();

/**
 * K-2: Safe metadata (owners + threshold) from API.
 * Threshold API'den okunur; başarısızsa SAFE_CONFIG.THRESHOLD (env) fallback.
 */
export async function getSafeMetadataWithCache(safeAddress: string): Promise<SafeMetadata> {
	const safe = safeAddress.trim();
	if (!/^0x[0-9a-fA-F]{40}$/.test(safe)) {
		return { owners: null, threshold: SAFE_CONFIG.THRESHOLD };
	}
	const safeKey = safe.toLowerCase();
	const now = Date.now();
	const cached = safeMetadataCache.get(safeKey);
	if (cached && now - cached.timestamp < SAFE_METADATA_CACHE_TTL_MS) {
		return cached.data;
	}

	const pending = safeMetadataPending.get(safeKey);
	if (pending) {
		return pending;
	}

	const requestPromise = (async (): Promise<SafeMetadata> => {
		const url = `${SAFE_CONFIG.TX_SERVICE_URL}/v1/safes/${encodeURIComponent(safe)}/`;
		const response = await fetch(url);
		if (!response.ok) {
			if (response.status === 404) {
				const data: SafeMetadata = { owners: [], threshold: SAFE_CONFIG.THRESHOLD };
				safeMetadataCache.set(safeKey, { data, timestamp: Date.now() });
				return data;
			}
			if (response.status === 422) {
				const data: SafeMetadata = { owners: null, threshold: SAFE_CONFIG.THRESHOLD };
				safeMetadataCache.set(safeKey, { data, timestamp: Date.now() });
				return data;
			}
			throw new Error(`Safe metadata request failed (${response.status})`);
		}
		const data: unknown = await response.json();
		const ownersRaw =
			typeof data === "object" && data !== null && "owners" in data
				? (data as { owners?: unknown }).owners
				: undefined;
		const owners = Array.isArray(ownersRaw)
			? ownersRaw
					.filter((owner): owner is string => typeof owner === "string")
					.map((owner) => owner.toLowerCase())
			: [];
		const thresholdRaw =
			typeof data === "object" && data !== null && "threshold" in data
				? (data as { threshold?: unknown }).threshold
				: undefined;
		const threshold =
			typeof thresholdRaw === "number" && Number.isInteger(thresholdRaw) && thresholdRaw >= 1
				? thresholdRaw
				: SAFE_CONFIG.THRESHOLD;
		const result: SafeMetadata = { owners, threshold };
		safeMetadataCache.set(safeKey, { data: result, timestamp: Date.now() });
		return result;
	})().finally(() => {
		safeMetadataPending.delete(safeKey);
	});

	safeMetadataPending.set(safeKey, requestPromise);
	return requestPromise;
}

/** @deprecated Use getSafeMetadataWithCache; backward compat for owners-only */
async function getSafeOwnersWithCache(safeAddress: string): Promise<string[] | null> {
	const meta = await getSafeMetadataWithCache(safeAddress);
	return meta.owners;
}

export function useFunctionAccessGuard(
	functionDef: FunctionDefinition,
	transactionMode: TransactionMode
): FunctionAccessGuardResult {
	const account = useActiveAccount();
	const chain = useActiveWalletChain();
	const client = getClient();
	const { selectedContract } = useSelectedContract();
	const { safeAddress } = useSafeWallet();

	const [status, setStatus] = useState<AccessStatus>("unknown");
	const [reason, setReason] = useState<string | undefined>(undefined);
	const [isChecking, setIsChecking] = useState(false);

	const requiredRole = useMemo(
		() => REQUIRED_ROLE_BY_FUNCTION[functionDef.name as OwnerFunction],
		[functionDef.name]
	);

	// Helper: pick which address's role to check
	const targetAddress = useMemo(() => {
		if (!requiredRole) return null;

		// For Safe-required functions: check Safe multisig's role
		if (functionDef.requiresSafe) {
			const configuredSafe = getSafeAddress();
			return configuredSafe ?? safeAddress;
		}

		// Diğer tüm fonksiyonlar için: bağlı EOA
		return account?.address ?? null;
	}, [requiredRole, functionDef.requiresSafe, safeAddress, account?.address]);

	useEffect(() => {
		// Disable guard if role not required or contract/chain not selected
		if (!requiredRole || !chain || !selectedContract?.address || !targetAddress) {
			setStatus("unknown");
			setReason(undefined);
			return;
		}

		let cancelled = false;

		const checkAccess = async () => {
			setIsChecking(true);
			setStatus("unknown");
			setReason(undefined);
			// Safe signer kontrolü role check'ten bağımsız olarak ayrıca yapılacak

			try {
				// ArtSenseV3 contract instance
				const roleId = ROLE_IDS[requiredRole];
				const has = await readHasRoleWithCache({
					chainId: chain.id,
					contractAddress: selectedContract.address as `0x${string}`,
					targetAddress: targetAddress as `0x${string}`,
					roleId,
					client,
					chain,
				});

				if (cancelled) return;

				if (has) {
					setStatus("allowed");
					setReason(undefined);
				} else {
					// Safe-required fonksiyonlarda: Safe admin değilse konfigürasyon problemi
					if (functionDef.requiresSafe) {
						setStatus("misconfigured");
						setReason(
							requiredRole === "DEFAULT_ADMIN_ROLE"
								? "Configured Safe wallet does not have DEFAULT_ADMIN_ROLE on this contract."
								: "Configured Safe wallet does not have required role on this contract."
						);
					} else {
						setStatus("forbidden");
						setReason(
							requiredRole === "OPERATOR_ROLE"
								? "OPERATOR_ROLE is required to call this function. Connected wallet does not have this role."
								: "DEFAULT_ADMIN_ROLE is required to call this function. Connected wallet does not have this role."
						);
					}
				}
			} catch (err) {
				// Swallow guard errors to avoid noisy console logs.
				if (cancelled) return;
				// Role okunamıyorsa, guard'ı yumuşak şekilde devre dışı bırakmak daha güvenli
				setStatus("unknown");
				setReason(undefined);
			} finally {
				if (!cancelled) {
					setIsChecking(false);
				}
			}
		};

		void checkAccess();

		return () => {
			cancelled = true;
		};
	}, [
		requiredRole,
		functionDef.requiresSafe,
		chain,
		selectedContract?.address,
		targetAddress,
		client,
	]);

	return {
		isChecking,
		status,
		reason,
		requiredRole,
	};
}

/**
 * Safe signers are dynamic (can change from Safe UI), so we
 * read the owner list via Safe Transaction Service and verify
 * whether the connected wallet is actually a signer.
 *
 * The SIGNERS list in env continues to be used as fallback.
 */
export function useSafeSignerGuard() {
	const account = useActiveAccount();
	const { safeAddress } = useSafeWallet();
	const [isAllowed, setIsAllowed] = useState<boolean | undefined>(undefined);

	useEffect(() => {
		const addr = account?.address;
		const safe = getSafeAddress() ?? safeAddress;

		if (!addr || !safe) {
			setIsAllowed(undefined);
			return;
		}

		// First static config signers list
		if (isSafeSigner(addr)) {
			setIsAllowed(true);
			return;
		}

		let cancelled = false;

		const fetchOwners = async () => {
			try {
				const owners = await getSafeOwnersWithCache(safe);
				if (owners === null) {
					if (!cancelled) {
						// Unknown/invalid Safe metadata; avoid false negative signer warning.
						setIsAllowed(undefined);
					}
					return;
				}
				const ok = owners.includes(addr.toLowerCase());
				if (!cancelled) {
					setIsAllowed(ok);
				}
			} catch (e) {
				// Swallow failures: Safe metadata may be temporarily unavailable.
				if (!cancelled) {
					setIsAllowed(isSafeSigner(addr) || false);
				}
			}
		};

		void fetchOwners();

		return () => {
			cancelled = true;
		};
	}, [account?.address, safeAddress]);

	return isAllowed;
}


