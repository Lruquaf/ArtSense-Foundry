import { useEffect, useMemo, useState } from "react";
import { useActiveAccount, useActiveWalletChain } from "thirdweb/react";
import { readContract, getContract } from "thirdweb";
import type { FunctionDefinition, OwnerFunction, TransactionMode } from "@/lib/tx-builder/types";
import { ArtSenseV3ABI, getArtSenseV3Contract } from "@fragmented-art/contracts";
import { getClient, getAlchemyApiKey } from "../web3";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";
import { SAFE_CONFIG, getSafeAddress, isSafeSigner } from "../safe/config";
import { useSafeWallet } from "./useSafeWallet";

type AccessStatus = "unknown" | "allowed" | "forbidden" | "misconfigured";

interface FunctionAccessGuardResult {
	isChecking: boolean;
	status: AccessStatus;
	reason?: string;
	requiredRole?: "OPERATOR_ROLE" | "DEFAULT_ADMIN_ROLE";
	/** For Safe-required functions: whether connected wallet is an owner/signer of the Safe (if checked) */
	isSafeSignerAllowed?: boolean;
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

export function useFunctionAccessGuard(
	functionDef: FunctionDefinition,
	transactionMode: TransactionMode
): FunctionAccessGuardResult {
	const account = useActiveAccount();
	const chain = useActiveWalletChain();
	const client = getClient();
	const alchemyKey = getAlchemyApiKey();
	const { selectedContract } = useSelectedContract();
	const { safeAddress } = useSafeWallet();

	const [status, setStatus] = useState<AccessStatus>("unknown");
	const [reason, setReason] = useState<string | undefined>(undefined);
	const [isChecking, setIsChecking] = useState(false);
	const [isSafeSignerAllowed, setIsSafeSignerAllowed] = useState<boolean | undefined>(undefined);

	const requiredRole = useMemo(
		() => REQUIRED_ROLE_BY_FUNCTION[functionDef.name as OwnerFunction],
		[functionDef.name]
	);

	// Helper: pick which addressın rolünü kontrol edeceğiz
	const targetAddress = useMemo(() => {
		if (!requiredRole) return null;

		// Safe-required fonksiyonlar için: Safe multisig'in rolünü kontrol et
		if (functionDef.requiresSafe) {
			const configuredSafe = getSafeAddress();
			return configuredSafe ?? safeAddress;
		}

		// Diğer tüm fonksiyonlar için: bağlı EOA
		return account?.address ?? null;
	}, [requiredRole, functionDef.requiresSafe, safeAddress, account?.address]);

	useEffect(() => {
		// Role zorunlu değilse veya kontrat/chain seçili değilse guard devre dışı
		if (!requiredRole || !chain || !selectedContract?.address || !targetAddress) {
			setStatus("unknown");
			setReason(undefined);
			setIsSafeSignerAllowed(undefined);
			return;
		}

		let cancelled = false;

		const checkAccess = async () => {
			setIsChecking(true);
			setStatus("unknown");
			setReason(undefined);
			// Safe signer kontrolü role check'ten bağımsız olarak ayrıca yapılacak

			try {
				// ArtSenseV3 kontrat instansı
				const contract = getArtSenseV3Contract({
					client,
					alchemyApiKey: alchemyKey,
					address: selectedContract.address,
				});

				// Önce role id'yi oku (OPERATOR_ROLE veya DEFAULT_ADMIN_ROLE)
				const roleIdMethod =
					requiredRole === "OPERATOR_ROLE"
						? "function OPERATOR_ROLE() view returns (bytes32)"
						: "function DEFAULT_ADMIN_ROLE() view returns (bytes32)";

				const roleId = await readContract({
					contract,
					method: roleIdMethod,
					params: [],
				});

				// Ardından hasRole(roleId, targetAddress)
				const artSenseContract = getContract({
					client,
					chain,
					address: selectedContract.address as `0x${string}`,
					abi: ArtSenseV3ABI,
				});

				const has = await readContract({
					contract: artSenseContract,
					method: "function hasRole(bytes32 role, address account) view returns (bool)",
					params: [roleId, targetAddress],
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
								? "Bu fonksiyonu çağırmak için OPERATOR_ROLE gereklidir. Bağlı cüzdan bu role sahip değil."
								: "Bu fonksiyonu çağırmak için DEFAULT_ADMIN_ROLE gereklidir. Bağlı cüzdan bu role sahip değil."
						);
					}
				}
			} catch (err) {
				console.error("[useFunctionAccessGuard] Failed to check role", err);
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
		alchemyKey,
	]);

	return {
		isChecking,
		status,
		reason,
		requiredRole,
		isSafeSignerAllowed,
	};
}

/**
 * Safe signers are dynamic (Safe UI'den değişebilir), bu yüzden
 * Safe Transaction Service üzerinden owner listesini okuyup
 * bağlı cüzdanın gerçekten signer olup olmadığını kontrol ederiz.
 *
 * Env'deki SIGNERS listesi fallback olarak kullanılmaya devam eder.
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

		// Önce statik config signers listesi
		if (isSafeSigner(addr)) {
			setIsAllowed(true);
			return;
		}

		let cancelled = false;

		const fetchOwners = async () => {
			try {
				const url = `${SAFE_CONFIG.TX_SERVICE_URL}/v1/safes/${safe}/`;
				const headers: Record<string, string> = {};
				if (SAFE_CONFIG.API_KEY) {
					headers.Authorization = `Bearer ${SAFE_CONFIG.API_KEY}`;
				}
				const res = await fetch(url, { headers });
				if (!res.ok) {
					// API erişilemezse, config'e geri düş
					if (!cancelled) setIsAllowed(isSafeSigner(addr) || false);
					return;
				}
				const data: any = await res.json();
				const owners: string[] = Array.isArray(data?.owners) ? data.owners : [];
				const ok = owners.some(
					(o) => o.toLowerCase() === addr.toLowerCase()
				);
				if (!cancelled) {
					setIsAllowed(ok);
				}
			} catch (e) {
				console.error("[useSafeSignerGuard] Failed to fetch Safe owners", e);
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


