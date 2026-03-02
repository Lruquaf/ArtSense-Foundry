import { prisma } from "./client.js";

/**
 * Bilinen bir kontratı kaydet veya güncelle.
 * 4.2C: name/symbol alert metadata için kullanılır.
 * @param onlyUpdateMetadata - true ise sadece name/symbol güncellenir (createdAt/createdAtBlock korunur)
 */
export async function addKnownContract(
	address: string,
	data: {
		createdAt: number;
		createdAtBlock: number;
		creator?: string;
		name?: string;
		symbol?: string;
		onlyUpdateMetadata?: boolean;
	},
): Promise<void> {
	const normalizedAddress = address.toLowerCase();
	const createData = {
		id: normalizedAddress,
		address: normalizedAddress,
		name: data.name ?? null,
		symbol: data.symbol ?? null,
		createdAt: BigInt(data.createdAt),
		createdAtBlock: BigInt(data.createdAtBlock),
		creator: data.creator?.toLowerCase(),
	};

	if (data.onlyUpdateMetadata) {
		const existing = await prisma.knownContract.findUnique({
			where: { address: normalizedAddress },
		});
		if (existing) {
			await prisma.knownContract.update({
				where: { address: normalizedAddress },
				data: {
					name: data.name ?? existing.name,
					symbol: data.symbol ?? existing.symbol,
				},
			});
			return;
		}
	}

	await prisma.knownContract.upsert({
		where: { address: normalizedAddress },
		create: createData,
		update: {
			name: data.name ?? undefined,
			symbol: data.symbol ?? undefined,
			createdAt: BigInt(data.createdAt),
			createdAtBlock: BigInt(data.createdAtBlock),
			creator: data.creator?.toLowerCase(),
		},
	});
}

/**
 * Tüm bilinen kontrat adreslerini döndür
 */
export async function getKnownContracts(): Promise<string[]> {
	const contracts = await prisma.knownContract.findMany({
		select: { address: true },
	});
	return contracts.map((c) => c.address);
}

export interface KnownContractListItem {
	address: string;
	name: string | null;
	symbol: string | null;
	createdAt: number;
	createdAtBlock: number;
}

/**
 * Navbar / dropdown için tüm bilinen kontratları detaylı döndürür (API'den kullanılır).
 */
export async function getKnownContractsList(): Promise<KnownContractListItem[]> {
	const contracts = await prisma.knownContract.findMany({
		orderBy: { createdAtBlock: "desc" },
	});
	return contracts.map((c) => ({
		address: c.address,
		name: c.name,
		symbol: c.symbol,
		createdAt: Number(c.createdAt),
		createdAtBlock: Number(c.createdAtBlock),
	}));
}

/**
 * Belirli bir kontratın bilgilerini getir.
 * 4.2C: name/symbol alert metadata için kullanılır.
 */
export async function getKnownContract(address: string): Promise<{
	id: string;
	address: string;
	name: string | null;
	symbol: string | null;
	createdAt: number;
	createdAtBlock: number;
	creator: string | null;
} | null> {
	const contract = await prisma.knownContract.findUnique({
		where: { address: address.toLowerCase() },
	});
	if (!contract) return null;
	return {
		id: contract.id,
		address: contract.address,
		name: contract.name,
		symbol: contract.symbol,
		createdAt: Number(contract.createdAt),
		createdAtBlock: Number(contract.createdAtBlock),
		creator: contract.creator,
	};
}

/**
 * Son işlenen block numarasını SystemState'den al
 */
export async function getLastProcessedBlock(): Promise<number | null> {
	const state = await prisma.systemState.findUnique({
		where: { id: "singleton" },
		select: { lastProcessedBlock: true },
	});
	return state ? Number(state.lastProcessedBlock) : null;
}

/**
 * Son işlenen block numarasını güncelle
 */
export async function updateLastProcessedBlock(blockNumber: number): Promise<void> {
	await prisma.systemState.upsert({
		where: { id: "singleton" },
		create: {
			id: "singleton",
			lastProcessedBlock: BigInt(blockNumber),
		},
		update: {
			lastProcessedBlock: BigInt(blockNumber),
		},
	});
}
