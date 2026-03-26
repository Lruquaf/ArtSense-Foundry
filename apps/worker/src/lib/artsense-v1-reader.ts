/**
 * ArtSenseV1 on-chain durum okuyucu.
 * Status/overview paneli için kontrat üzerindeki tüm public değişkenleri viem ile okur.
 * Okumalar paralel yapılır (Promise.all); eth_call round-trip sayısı minimumda tutulur.
 * Sonuçlar kısa süreli in-memory cache'e alınır (varsayılan 30 sn) — dashboard'dan gelen
 * sık tazelemeler RPC'yi yormaz.
 */
import { createPublicClient, http, type Abi } from "viem";
import { readContract } from "viem/actions";
import { getArtSenseV1Address, getArtSenseV1ABI, getRpcUrl, getWorkerChain, getWorkerNetwork } from "./config.js";

// ---------------------------------------------------------------------------
// Status interface
// ---------------------------------------------------------------------------

export interface ArtSenseV1Status {
	/** Kontrat adresi (lowercase) */
	contractAddress: string;
	/** Chain ID */
	chainId: number;
	/** Worker network adı (sepolia | mainnet) */
	network: string;

	// Koleksiyon kimliği
	name: string;
	symbol: string;

	// Arz sayıları (string — bigint JSON-safe)
	maxSupply: string;
	reserveSupply: string;
	publicSupply: string;
	/** totalSupply() — mint edilen toplam (burn yoktur) */
	totalMinted: string;
	publicMinted: string;
	reservedMinted: string;

	// Kalan arz (hesaplanmış)
	publicRemaining: string;
	reserveRemaining: string;
	/** Public satış doluluk oranı 0–100 */
	publicFillPercent: number;
	/** Rezerv doluluk oranı 0–100 */
	reserveFillPercent: number;

	// Refund
	refundedCount: number;
	/** Kontratta bekleyen refunded token ID'leri (string olarak) */
	refundedTokenIds: string[];

	// Müzayede / settlement
	auctionFullySettled: boolean;

	// Konfigürasyon
	maxPerWallet: string;

	// URI'ler
	baseContractURI: string;
	baseTokenURIUnsettled: string;
	baseTokenURISettled: string;

	// Sahiplik
	owner: string;
	/** Bekleyen sahiplik devri adresi (Ownable2Step) */
	pendingOwner: string | null;

	/** ISO timestamp — verinin çekildiği an */
	fetchedAt: string;
}

// ---------------------------------------------------------------------------
// Simple in-memory cache
// ---------------------------------------------------------------------------

interface CacheEntry {
	data: ArtSenseV1Status;
	expiresAt: number;
}

let cache: CacheEntry | null = null;
const CACHE_TTL_MS = 30_000; // 30 saniye

export function clearArtSenseV1StatusCache(): void {
	cache = null;
}

// ---------------------------------------------------------------------------
// Reader
// ---------------------------------------------------------------------------

/**
 * ArtSenseV1 kontratından on-chain durum okur.
 * Tüm çağrılar Promise.all ile paralel yürütülür.
 *
 * @param forceRefresh - true ise cache'i atla, doğrudan RPC'den oku
 * @returns ArtSenseV1Status nesnesi
 * @throws Kontrat adresi veya ABI konfigüre edilmemişse hata fırlatır
 */
export async function readArtSenseV1Status(forceRefresh = false): Promise<ArtSenseV1Status> {
	// Cache geçerliyse döndür
	if (!forceRefresh && cache && Date.now() < cache.expiresAt) {
		return cache.data;
	}

	const v1Address = getArtSenseV1Address();
	const v1Abi = getArtSenseV1ABI();

	if (!v1Address) {
		throw new Error("[v1-reader] ArtSenseV1 address not configured in ArtSenseV1Deployment.json");
	}
	if (!v1Abi || !v1Abi.length) {
		throw new Error("[v1-reader] ArtSenseV1 ABI not configured in ArtSenseV1Deployment.json");
	}

	const chain = getWorkerChain();
	const network = getWorkerNetwork();
	const abi = v1Abi as Abi;
	const address = v1Address;

	const client = createPublicClient({
		chain,
		transport: http(getRpcUrl()),
	});

	// Argümansız tüm view fonksiyonlarını paralel oku
	const [
		name,
		symbol,
		maxSupply,
		reserveSupply,
		publicSupply,
		totalMinted,
		publicMinted,
		reservedMinted,
		maxPerWallet,
		auctionFullySettled,
		baseContractURI,
		baseTokenURIUnsettled,
		baseTokenURISettled,
		refundedTokenIds,
		owner,
		pendingOwner,
	] = await Promise.all([
		readContract(client, { address, abi, functionName: "name" }) as Promise<string>,
		readContract(client, { address, abi, functionName: "symbol" }) as Promise<string>,
		readContract(client, { address, abi, functionName: "MAX_SUPPLY" }) as Promise<bigint>,
		readContract(client, { address, abi, functionName: "RESERVE_SUPPLY" }) as Promise<bigint>,
		readContract(client, { address, abi, functionName: "PUBLIC_SUPPLY" }) as Promise<bigint>,
		readContract(client, { address, abi, functionName: "totalSupply" }) as Promise<bigint>,
		readContract(client, { address, abi, functionName: "publicMinted" }) as Promise<bigint>,
		readContract(client, { address, abi, functionName: "reservedMinted" }) as Promise<bigint>,
		readContract(client, { address, abi, functionName: "maxPerWallet" }) as Promise<bigint>,
		readContract(client, { address, abi, functionName: "auctionFullySettled" }) as Promise<boolean>,
		readContract(client, { address, abi, functionName: "baseContractURI" }) as Promise<string>,
		readContract(client, { address, abi, functionName: "baseTokenURIUnsettled" }) as Promise<string>,
		readContract(client, { address, abi, functionName: "baseTokenURISettled" }) as Promise<string>,
		readContract(client, { address, abi, functionName: "getRefundedTokens" }) as Promise<bigint[]>,
		readContract(client, { address, abi, functionName: "owner" }) as Promise<string>,
		readContract(client, { address, abi, functionName: "pendingOwner" }).catch(() => null) as Promise<string | null>,
	]);

	// Kalan arz hesapla
	const publicRemainingBig = publicSupply - publicMinted;
	const reserveRemainingBig = reserveSupply - reservedMinted;

	const publicFillPercent =
		publicSupply > 0n
			? Math.round((Number(publicMinted) / Number(publicSupply)) * 100)
			: 0;
	const reserveFillPercent =
		reserveSupply > 0n
			? Math.round((Number(reservedMinted) / Number(reserveSupply)) * 100)
			: 0;

	const status: ArtSenseV1Status = {
		contractAddress: v1Address.toLowerCase(),
		chainId: chain.id,
		network,

		name,
		symbol,

		maxSupply: maxSupply.toString(),
		reserveSupply: reserveSupply.toString(),
		publicSupply: publicSupply.toString(),
		totalMinted: totalMinted.toString(),
		publicMinted: publicMinted.toString(),
		reservedMinted: reservedMinted.toString(),

		publicRemaining: publicRemainingBig.toString(),
		reserveRemaining: reserveRemainingBig.toString(),
		publicFillPercent,
		reserveFillPercent,

		refundedCount: refundedTokenIds.length,
		refundedTokenIds: refundedTokenIds.map((id) => id.toString()),

		auctionFullySettled,

		maxPerWallet: maxPerWallet.toString(),

		baseContractURI,
		baseTokenURIUnsettled,
		baseTokenURISettled,

		owner: owner.toLowerCase(),
		pendingOwner: pendingOwner && pendingOwner !== "0x0000000000000000000000000000000000000000"
			? pendingOwner.toLowerCase()
			: null,

		fetchedAt: new Date().toISOString(),
	};

	cache = { data: status, expiresAt: Date.now() + CACHE_TTL_MS };
	return status;
}
