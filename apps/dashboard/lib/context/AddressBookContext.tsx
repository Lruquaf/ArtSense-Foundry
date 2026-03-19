"use client";

import { createContext, useContext, type ReactNode } from "react";
import { useAddressBook } from "@/lib/hooks/useAddressBook";

type ResolveAddress = (
	addr: string | null | undefined,
	opts?: { fallback?: "shorten" | "full" },
) => string;

const AddressBookContext = createContext<ResolveAddress>(() => "-");

export function AddressBookProvider({ children }: { children: ReactNode }) {
	const { resolveAddress } = useAddressBook();
	return (
		<AddressBookContext.Provider value={resolveAddress}>
			{children}
		</AddressBookContext.Provider>
	);
}

/**
 * Address book'tan adres → isim çözümlemesi için hook.
 * QueryProvider içinde çalışması gerekir.
 * Kayıt yoksa kısaltılmış adres döner.
 */
export function useResolveAddress(): ResolveAddress {
	return useContext(AddressBookContext);
}
