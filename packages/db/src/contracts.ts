import { prisma } from "./client.js";

/**
 * Bilinen bir kontratı kaydet veya güncelle
 */
export async function addKnownContract(
	address: string,
	data: {
		createdAt: number;
		createdAtBlock: number;
		creator?: string;
	},
): Promise<void> {
	const normalizedAddress = address.toLowerCase();
	await prisma.knownContract.upsert({
		where: { address: normalizedAddress },
		create: {
			id: normalizedAddress,
			address: normalizedAddress,
			createdAt: BigInt(data.createdAt),
			createdAtBlock: BigInt(data.createdAtBlock),
			creator: data.creator?.toLowerCase(),
		},
		update: {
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

/**
 * Belirli bir kontratın bilgilerini getir
 */
export async function getKnownContract(address: string): Promise<{
	id: string;
	address: string;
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
