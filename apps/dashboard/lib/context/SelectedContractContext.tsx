"use client";

import {
	createContext,
	useContext,
	useCallback,
	useMemo,
	useEffect,
	useState,
	type ReactNode,
} from "react";
import { usePathname, useSearchParams, useRouter } from "next/navigation";
import type { HexAddress } from "@fragmented-art/contracts";
import {
	useArtSenseContractList,
	SELECTED_CONTRACT_STORAGE_KEY,
	type ArtSenseContractItem,
} from "@/lib/hooks/useArtSenseContractList";

export interface SelectedContract {
	address: HexAddress;
	name: string;
	symbol: string;
	contractType: "v3" | "v1";
}

type SelectedContractContextValue = {
	selectedContract: SelectedContract | null;
	setSelectedContract: (item: ArtSenseContractItem | null) => void;
	list: ArtSenseContractItem[];
	lastContract: ArtSenseContractItem | null;
	isLoading: boolean;
};

const SelectedContractContext = createContext<SelectedContractContextValue | null>(
	null,
);

function itemToSelected(item: ArtSenseContractItem): SelectedContract {
	return {
		address: item.artsense,
		name: item.name,
		symbol: item.symbol,
		contractType: item.contractType ?? "v3",
	};
}

function getFromUrl(searchParams: ReturnType<typeof useSearchParams>): HexAddress | null {
	const c = searchParams.get("contract");
	if (!c || !c.startsWith("0x")) return null;
	return c as HexAddress;
}

function getFromStorage(): HexAddress | null {
	if (typeof window === "undefined") return null;
	const s = localStorage.getItem(SELECTED_CONTRACT_STORAGE_KEY);
	if (!s || !s.startsWith("0x")) return null;
	return s as HexAddress;
}

export function SelectedContractProvider({ children }: { children: ReactNode }) {
	const pathname = usePathname();
	const searchParams = useSearchParams();
	const router = useRouter();
	const { list, lastContract, isLoading } = useArtSenseContractList();

	const [selectedContract, setSelectedContractState] = useState<SelectedContract | null>(
		null,
	);

	const addressInList = useCallback(
		(addr: HexAddress) => list.find((x) => x.artsense.toLowerCase() === addr.toLowerCase()),
		[list],
	);

	// Persistence (Faz 3.1): Okuma sırası — URL > localStorage > varsayılan (listede son)
	useEffect(() => {
		if (isLoading) return;
		const fromUrl = getFromUrl(searchParams);
		const fromStorage = getFromStorage();
		const preferred = fromUrl ?? fromStorage;
		if (preferred) {
			const found = addressInList(preferred);
			if (found) {
				setSelectedContractState(itemToSelected(found));
				// If selected from URL, write to localStorage so the same selection persists on next visit (without URL)
				if (typeof window !== "undefined" && fromUrl) {
					localStorage.setItem(SELECTED_CONTRACT_STORAGE_KEY, found.artsense);
				}
				return;
			}
		}
		if (lastContract) {
			setSelectedContractState(itemToSelected(lastContract));
		} else {
			setSelectedContractState(null);
		}
	}, [isLoading, list, lastContract, searchParams, addressInList]);

	// Faz 3.2 Yazma: state + localStorage + URL (mevcut path ve diğer query'ler korunur)
	const setSelectedContract = useCallback(
		(item: ArtSenseContractItem | null) => {
			const params = new URLSearchParams(searchParams.toString());
			if (!item) {
				setSelectedContractState(null);
				if (typeof window !== "undefined") {
					localStorage.removeItem(SELECTED_CONTRACT_STORAGE_KEY);
				}
				params.delete("contract");
				router.replace(pathname + (params.toString() ? `?${params.toString()}` : ""));
				return;
			}
			const next = itemToSelected(item);
			setSelectedContractState(next);
			if (typeof window !== "undefined") {
				localStorage.setItem(SELECTED_CONTRACT_STORAGE_KEY, next.address);
			}
			params.set("contract", next.address);
			router.replace(pathname + (params.toString() ? `?${params.toString()}` : ""));
		},
		[pathname, router, searchParams],
	);

	const value = useMemo(
		() => ({
			selectedContract,
			setSelectedContract,
			list,
			lastContract,
			isLoading,
		}),
		[selectedContract, setSelectedContract, list, lastContract, isLoading],
	);

	return (
		<SelectedContractContext.Provider value={value}>
			{children}
		</SelectedContractContext.Provider>
	);
}

export function useSelectedContract() {
	const ctx = useContext(SelectedContractContext);
	if (!ctx) {
		throw new Error("useSelectedContract must be used within SelectedContractProvider");
	}
	return ctx;
}
