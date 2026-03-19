"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";

export interface AddressBookEntry {
	id: string;
	address: string;
	name: string;
	category: string | null;
	note: string | null;
	createdAt: string;
	updatedAt: string;
}

export interface CreateAddressBookInput {
	address: string;
	name: string;
	category?: string | null;
	note?: string | null;
}

export interface UpdateAddressBookInput {
	name?: string;
	category?: string | null;
	note?: string | null;
}

const QUERY_KEY = ["address-book"] as const;

async function fetchAddressBook(): Promise<AddressBookEntry[]> {
	const res = await fetch("/api/settings/address-book", { cache: "no-store" });
	if (!res.ok) throw new Error(`Failed to fetch address book: ${res.status}`);
	const data = await res.json();
	return (data.entries ?? []) as AddressBookEntry[];
}

async function apiCreate(input: CreateAddressBookInput): Promise<AddressBookEntry> {
	const res = await fetch("/api/settings/address-book", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(input),
	});
	const data = await res.json();
	if (!res.ok) throw new Error(data.error ?? "Failed to create entry");
	return data.entry as AddressBookEntry;
}

async function apiUpdate(id: string, input: UpdateAddressBookInput): Promise<AddressBookEntry> {
	const res = await fetch(`/api/settings/address-book/${encodeURIComponent(id)}`, {
		method: "PATCH",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(input),
	});
	const data = await res.json();
	if (!res.ok) throw new Error(data.error ?? "Failed to update entry");
	return data.entry as AddressBookEntry;
}

async function apiDelete(id: string): Promise<void> {
	const res = await fetch(`/api/settings/address-book/${encodeURIComponent(id)}`, {
		method: "DELETE",
	});
	if (!res.ok) {
		const data = await res.json().catch(() => ({}));
		throw new Error((data as { error?: string }).error ?? "Failed to delete entry");
	}
}

export function useAddressBook() {
	const queryClient = useQueryClient();

	const query = useQuery({
		queryKey: QUERY_KEY,
		queryFn: fetchAddressBook,
		staleTime: 5 * 60_000,
	});

	const createMutation = useMutation({
		mutationFn: apiCreate,
		onSuccess: () => queryClient.invalidateQueries({ queryKey: QUERY_KEY }),
	});

	const updateMutation = useMutation({
		mutationFn: ({ id, input }: { id: string; input: UpdateAddressBookInput }) =>
			apiUpdate(id, input),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: QUERY_KEY }),
	});

	const deleteMutation = useMutation({
		mutationFn: apiDelete,
		onSuccess: () => queryClient.invalidateQueries({ queryKey: QUERY_KEY }),
	});

	/**
	 * Adres için address book'tan isim döner.
	 * Kayıt yoksa kısaltılmış adres döner: "0x1234…5678"
	 */
	function resolveAddress(
		addr: string | null | undefined,
		opts?: { fallback?: "shorten" | "full" },
	): string {
		if (!addr) return "-";
		const normalized = addr.toLowerCase();
		const entry = query.data?.find((e) => e.address === normalized);
		if (entry) return entry.name;

		const fallback = opts?.fallback ?? "shorten";
		if (fallback === "full") return addr;
		if (addr.length <= 10) return addr;
		return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
	}

	return {
		entries: query.data ?? [],
		isLoading: query.isLoading,
		error: query.error,
		resolveAddress,
		create: (input: CreateAddressBookInput) => createMutation.mutateAsync(input),
		update: (id: string, input: UpdateAddressBookInput) =>
			updateMutation.mutateAsync({ id, input }),
		remove: (id: string) => deleteMutation.mutateAsync(id),
		isCreating: createMutation.isPending,
		isUpdating: updateMutation.isPending,
		isDeleting: deleteMutation.isPending,
		createError: createMutation.error,
		updateError: updateMutation.error,
		deleteError: deleteMutation.error,
	};
}
