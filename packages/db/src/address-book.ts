import { prisma } from "./client.js";

export interface AddressBookEntry {
	id: string;
	address: string;
	name: string;
	category: string | null;
	note: string | null;
	createdAt: Date;
	updatedAt: Date;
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

/** Adres → lowercase normalize (EIP-55 checksum geçerliyse bile lowercase sakla) */
function normalizeAddress(address: string): string {
	return address.toLowerCase().trim();
}

export async function getAddressBook(): Promise<AddressBookEntry[]> {
	return prisma.addressBook.findMany({
		orderBy: { createdAt: "asc" },
	});
}

export async function getAddressBookEntry(
	address: string,
): Promise<AddressBookEntry | null> {
	return prisma.addressBook.findUnique({
		where: { address: normalizeAddress(address) },
	});
}

export async function createAddressBookEntry(
	input: CreateAddressBookInput,
): Promise<AddressBookEntry> {
	return prisma.addressBook.create({
		data: {
			address: normalizeAddress(input.address),
			name: input.name.trim(),
			category: input.category ?? null,
			note: input.note ?? null,
		},
	});
}

export async function updateAddressBookEntry(
	id: string,
	input: UpdateAddressBookInput,
): Promise<AddressBookEntry> {
	const data: Record<string, unknown> = {};
	if (input.name !== undefined) data.name = input.name.trim();
	if ("category" in input) data.category = input.category ?? null;
	if ("note" in input) data.note = input.note ?? null;

	return prisma.addressBook.update({
		where: { id },
		data,
	});
}

export async function deleteAddressBookEntry(
	id: string,
): Promise<AddressBookEntry> {
	return prisma.addressBook.delete({
		where: { id },
	});
}

/** Adres listesi için batch lookup: address → name map */
export async function resolveAddresses(
	addresses: string[],
): Promise<Map<string, string>> {
	if (addresses.length === 0) return new Map();

	const normalized = addresses.map(normalizeAddress);
	const entries = await prisma.addressBook.findMany({
		where: { address: { in: normalized } },
		select: { address: true, name: true },
	});

	const map = new Map<string, string>();
	for (const entry of entries) {
		map.set(entry.address, entry.name);
	}
	return map;
}
