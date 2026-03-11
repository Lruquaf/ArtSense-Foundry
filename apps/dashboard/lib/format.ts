/**
 * CamelCase event type adını boşluklu okunabilir metne çevirir.
 * Örn: "OwnershipTransferred" → "Ownership Transferred"
 */
export function formatEventType(type: string): string {
	return type.replace(/([A-Z])/g, " $1").trim();
}

/**
 * Aktif ağın Etherscan base URL'ini döner.
 * NEXT_PUBLIC_ETHERSCAN_BASE env değişkeni ile override edilebilir.
 */
export function getEtherscanBase(): string {
	if (typeof window !== "undefined" && process.env.NEXT_PUBLIC_ETHERSCAN_BASE) {
		return process.env.NEXT_PUBLIC_ETHERSCAN_BASE;
	}
	return "https://sepolia.etherscan.io";
}

export function shortenAddress(addr?: string, left = 6, right = 4) {
	if (!addr) return "-";
	if (addr.length < left + right + 2) return addr;
	return `${addr.slice(0, left + 2)}…${addr.slice(-right)}`;
}

export function formatBool(v?: boolean) {
	if (v === undefined) return "-";
	return v ? "Yes" : "No";
}

/**
 * BigInt -> decimal string (ethers/viem kullanmadan)
 */
export function formatUnits(value?: bigint, decimals = 18, maxFrac = 6) {
	if (value === undefined) return "-";
	const neg = value < 0n;
	const v = neg ? -value : value;

	const base = 10n ** BigInt(decimals);
	const i = v / base;
	const f = v % base;

	let frac = f.toString().padStart(decimals, "0");
	frac = frac.slice(0, Math.min(decimals, maxFrac));
	frac = frac.replace(/0+$/, "");

	const out = frac.length ? `${i.toString()}.${frac}` : i.toString();
	return neg ? `-${out}` : out;
}

export function formatBps(bps?: bigint) {
	if (bps === undefined) return "-";
	// 1 bps = 0.01%
	const pct = Number(bps) / 100;
	return `${pct.toFixed(2)}%`;
}

export function secondsToHuman(sec?: number) {
	if (sec === undefined || Number.isNaN(sec)) return "-";
	const s = Math.max(0, Math.floor(sec));
	const d = Math.floor(s / 86400);
	const h = Math.floor((s % 86400) / 3600);
	const m = Math.floor((s % 3600) / 60);

	if (d > 0) return `${d}d ${h}h`;
	if (h > 0) return `${h}h ${m}m`;
	return `${m}m`;
}

export function formatToken(
	value?: bigint,
	decimals = 18,
	symbol?: string,
	maxFrac = 4
) {
	if (value === undefined) return "-";
	const base = 10n ** BigInt(decimals);
	const i = value / base;
	const f = value % base;

	let frac = f.toString().padStart(decimals, "0").slice(0, maxFrac);
	frac = frac.replace(/0+$/, "");

	return `${i}${frac ? "." + frac : ""}${symbol ? " " + symbol : ""}`;
}

export function formatNumber(value: string | number): string {
	if (typeof value === "number") {
		return value.toLocaleString();
	}
	try {
		const num = BigInt(value);
		return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
	} catch {
		return value;
	}
}
