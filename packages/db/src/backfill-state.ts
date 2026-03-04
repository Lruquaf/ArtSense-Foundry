import { prisma } from "./client.js";

/**
 * Backfill motorunun belirli bir entity (kontrat veya Factory) için işlediği son blok numarasını döner.
 * Kayıt yoksa null döner – yeni kontrat veya Factory için known_contracts.createdAtBlock - 1
 * veya CONTRACT_DEPLOYMENT_BLOCK - 1 kullanılır.
 */
export async function getLastBackfillBlock(contractAddress: string): Promise<number | null> {
	const normalized = contractAddress.toLowerCase();
	const row = await prisma.backfillState.findUnique({
		where: { contractAddress: normalized },
		select: { lastBackfillBlock: true },
	});
	return row ? Number(row.lastBackfillBlock) : null;
}

/**
 * Backfill motorunun işlediği son blok numarasını kaydeder.
 * Chunk başarıyla işlendikten sonra çağrılır; 429/timeout durumunda güncellenmez.
 */
export async function setLastBackfillBlock(contractAddress: string, blockNumber: number): Promise<void> {
	const normalized = contractAddress.toLowerCase();
	await prisma.backfillState.upsert({
		where: { contractAddress: normalized },
		create: {
			contractAddress: normalized,
			lastBackfillBlock: BigInt(blockNumber),
		},
		update: {
			lastBackfillBlock: BigInt(blockNumber),
		},
	});
}
