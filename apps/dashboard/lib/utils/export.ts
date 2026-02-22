import type { ContractStates } from "@/lib/hooks/useContractStates";

/**
 * Contract states'i CSV formatına çevirir
 */
export function exportContractStatesToCSV(states: ContractStates): void {
	const rows: string[][] = [
		["Field", "Value"],
		["Sale Enabled", states.saleEnabled.toString()],
		["Paused", states.paused.toString()],
		["Due Date", states.dueDate.toString()],
		["Public Minted", states.publicMinted.toString()],
		["Reserved Minted", states.reservedMinted.toString()],
		["Total Supply", states.totalSupply.toString()],
		["MAX_SUPPLY", states.MAX_SUPPLY.toString()],
		["PUBLIC_SUPPLY", states.PUBLIC_SUPPLY.toString()],
		["RESERVE_SUPPLY", states.RESERVE_SUPPLY.toString()],
		["Pre Sale Price", states.preSalePrice.toString()],
		["Open Sale Price", states.openSalePrice.toString()],
		["Pre Sale Quantity", states.preSaleQuantity.toString()],
		["Open Sale Quantity", states.openSaleQuantity.toString()],
		["Max Per Wallet", states.maxPerWallet.toString()],
		["Refund Fee BPS", states.refundFeeBps.toString()],
		["Auction Proceeds Per Token", states.auctionProceedsPerToken.toString()],
		["Payment Token", states.paymentToken],
		["Refunded Tokens Count", states.refundedTokens.length.toString()],
		["Refunded Token IDs", states.refundedTokens.join(", ")],
	];

	// ERC20 bilgileri varsa ekle
	if (states.tokenSymbol) {
		rows.push(["Token Symbol", states.tokenSymbol]);
	}
	if (states.tokenDecimals !== undefined) {
		rows.push(["Token Decimals", states.tokenDecimals.toString()]);
	}
	if (states.treasuryBalance !== undefined) {
		rows.push(["Treasury Balance", states.treasuryBalance.toString()]);
	}

	// CSV formatına çevir
	const csv = rows.map((row) => row.map((cell) => `"${cell}"`).join(",")).join("\n");

	// Blob oluştur ve indir
	const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = url;
	link.download = `contract-states-${new Date().toISOString().split("T")[0]}.csv`;
	document.body.appendChild(link);
	link.click();
	document.body.removeChild(link);
	URL.revokeObjectURL(url);
}

/**
 * Contract states'i JSON formatına çevirir
 */
export function exportContractStatesToJSON(states: ContractStates): void {
	// BigInt'leri string'e çevir (JSON.stringify BigInt'leri desteklemez)
	const jsonData = {
		...states,
		dueDate: states.dueDate.toString(),
		publicMinted: states.publicMinted.toString(),
		reservedMinted: states.reservedMinted.toString(),
		totalSupply: states.totalSupply.toString(),
		MAX_SUPPLY: states.MAX_SUPPLY.toString(),
		PUBLIC_SUPPLY: states.PUBLIC_SUPPLY.toString(),
		RESERVE_SUPPLY: states.RESERVE_SUPPLY.toString(),
		preSalePrice: states.preSalePrice.toString(),
		openSalePrice: states.openSalePrice.toString(),
		preSaleQuantity: states.preSaleQuantity.toString(),
		openSaleQuantity: states.openSaleQuantity.toString(),
		maxPerWallet: states.maxPerWallet.toString(),
		refundFeeBps: states.refundFeeBps.toString(),
		auctionProceedsPerToken: states.auctionProceedsPerToken.toString(),
		refundedTokens: states.refundedTokens.map((id) => id.toString()),
		treasuryBalance: states.treasuryBalance?.toString(),
		exportedAt: new Date().toISOString(),
	};

	const json = JSON.stringify(jsonData, null, 2);

	// Blob oluştur ve indir
	const blob = new Blob([json], { type: "application/json;charset=utf-8;" });
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = url;
	link.download = `contract-states-${new Date().toISOString().split("T")[0]}.json`;
	document.body.appendChild(link);
	link.click();
	document.body.removeChild(link);
	URL.revokeObjectURL(url);
}
