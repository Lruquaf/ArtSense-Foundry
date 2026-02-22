import { BigInt, Bytes } from "@graphprotocol/graph-ts";
import { Event } from "../generated/schema";
import { ArtSenseContract } from "../generated/schema";
import {
  Purchased,
  Minted,
  Refunded,
  BoughtRefunded,
  ProceedsPaid,
  Withdraw,
  Deposit,
  OwnerMinted,
  ContractURIUpdated,
  SaleEnabledUpdated,
  MaxPerWalletUpdated,
  PaymentTokenUpdated,
  SaleQuantitiesUpdated,
  SalePricesUpdated,
  RefundParamsUpdated,
  DueDateUpdated,
  AuctionProceedsPerTokenUpdated,
  RoleGranted,
  RoleRevoked,
  RoleAdminChanged,
  WalletLimitExclusionUpdated,
  Transfer,
} from "../generated/templates/ArtSenseV3/ArtSenseV3";

// Helper function to create JSON string manually (AssemblyScript doesn't have JSON.stringify)
function createJsonString(fields: string[][]): string {
  if (fields.length == 0) return "{}";
  let parts: string[] = [];
  for (let i = 0; i < fields.length; i++) {
    let key = fields[i][0];
    let value = fields[i][1];
    // Escape quotes in value
    let escapedValue = value.replace('"', '\\"');
    parts.push('"' + key + '":"' + escapedValue + '"');
  }
  return "{" + parts.join(",") + "}";
}

// Helper function to create and save an event
function createEvent(
  eventId: string,
  eventType: string,
  contractAddress: string,
  txHash: string,
  blockNumber: BigInt,
  blockTimestamp: BigInt,
  logIndex: i32,
  args: string
): Event {
  let e = new Event(eventId);
  e.contractAddress = Bytes.fromHexString(contractAddress);
  e.type = eventType;
  e.transactionHash = Bytes.fromHexString(txHash);
  e.blockNumber = blockNumber;
  e.blockTimestamp = blockTimestamp;
  e.logIndex = logIndex;
  e.args = args;

  // Contract referansı
  let contract = ArtSenseContract.load(contractAddress);
  if (contract) {
    e.contract = contract.id;
    contract.totalEvents = contract.totalEvents.plus(BigInt.fromI32(1));
    contract.lastEventBlock = blockNumber;
    contract.save();
  }

  e.save();
  return e;
}

export function handlePurchased(event: Purchased): void {
  let eventId = event.transaction.hash.toHex() + "-" + event.logIndex.toI32().toString();
  let argsJson = createJsonString([
    ["buyer", event.params.buyer.toHex()],
    ["quantity", event.params.quantity.toString()],
    ["totalPaid", event.params.totalPaid.toString()],
    ["isOnchainPayment", event.params.isOnchainPayment ? "true" : "false"],
  ]);
  createEvent(
    eventId,
    "Purchased",
    event.address.toHex(),
    event.transaction.hash.toHex(),
    event.block.number,
    event.block.timestamp,
    event.logIndex.toI32(),
    argsJson
  );

  let e = Event.load(eventId);
  if (e) {
    e.buyer = event.params.buyer;
    e.user = event.params.buyer;
    e.save();
  }
}

export function handleMinted(event: Minted): void {
  let eventId = event.transaction.hash.toHex() + "-" + event.logIndex.toI32().toString();
  let argsJson = createJsonString([
    ["buyer", event.params.buyer.toHex()],
    ["quantity", event.params.quantity.toString()],
    ["totalPaid", event.params.totalPaid.toString()],
  ]);
  createEvent(
    eventId,
    "Minted",
    event.address.toHex(),
    event.transaction.hash.toHex(),
    event.block.number,
    event.block.timestamp,
    event.logIndex.toI32(),
    argsJson
  );

  let e = Event.load(eventId);
  if (e) {
    e.buyer = event.params.buyer;
    e.user = event.params.buyer;
    e.save();
  }
}

export function handleRefunded(event: Refunded): void {
  let eventId = event.transaction.hash.toHex() + "-" + event.logIndex.toI32().toString();
  let argsJson = createJsonString([
    ["owner", event.params.owner.toHex()],
    ["tokenId", event.params.tokenId.toString()],
    ["paidAmount", event.params.paidAmount.toString()],
    ["isOnchainPayment", event.params.isOnchainPayment ? "true" : "false"],
  ]);
  createEvent(
    eventId,
    "Refunded",
    event.address.toHex(),
    event.transaction.hash.toHex(),
    event.block.number,
    event.block.timestamp,
    event.logIndex.toI32(),
    argsJson
  );

  let e = Event.load(eventId);
  if (e) {
    e.owner = event.params.owner;
    e.user = event.params.owner;
    e.tokenId = event.params.tokenId;
    e.save();
  }
}

export function handleBoughtRefunded(event: BoughtRefunded): void {
  let eventId = event.transaction.hash.toHex() + "-" + event.logIndex.toI32().toString();
  let argsJson = createJsonString([
    ["buyer", event.params.buyer.toHex()],
    ["quantity", event.params.quantity.toString()],
    ["pricePerToken", event.params.pricePerToken.toString()],
  ]);
  createEvent(
    eventId,
    "BoughtRefunded",
    event.address.toHex(),
    event.transaction.hash.toHex(),
    event.block.number,
    event.block.timestamp,
    event.logIndex.toI32(),
    argsJson
  );

  let e = Event.load(eventId);
  if (e) {
    e.buyer = event.params.buyer;
    e.user = event.params.buyer;
    e.save();
  }
}

export function handleProceedsPaid(event: ProceedsPaid): void {
  let eventId = event.transaction.hash.toHex() + "-" + event.logIndex.toI32().toString();
  let argsJson = createJsonString([
    ["user", event.params.user.toHex()],
    ["tokenId", event.params.tokenId.toString()],
    ["amount", event.params.amount.toString()],
    ["isOnchainPayment", event.params.isOnchainPayment ? "true" : "false"],
  ]);
  createEvent(
    eventId,
    "ProceedsPaid",
    event.address.toHex(),
    event.transaction.hash.toHex(),
    event.block.number,
    event.block.timestamp,
    event.logIndex.toI32(),
    argsJson
  );

  let e = Event.load(eventId);
  if (e) {
    e.user = event.params.user;
    e.tokenId = event.params.tokenId;
    e.save();
  }
}

export function handleWithdraw(event: Withdraw): void {
  let eventId = event.transaction.hash.toHex() + "-" + event.logIndex.toI32().toString();
  let argsJson = createJsonString([
    ["to", event.params.to.toHex()],
    ["amount", event.params.amount.toString()],
  ]);
  createEvent(
    eventId,
    "Withdraw",
    event.address.toHex(),
    event.transaction.hash.toHex(),
    event.block.number,
    event.block.timestamp,
    event.logIndex.toI32(),
    argsJson
  );

  let e = Event.load(eventId);
  if (e) {
    e.to = event.params.to;
    e.user = event.params.to;
    e.save();
  }
}

export function handleDeposit(event: Deposit): void {
  let eventId = event.transaction.hash.toHex() + "-" + event.logIndex.toI32().toString();
  let argsJson = createJsonString([
    ["from", event.params.from.toHex()],
    ["amount", event.params.amount.toString()],
  ]);
  createEvent(
    eventId,
    "Deposit",
    event.address.toHex(),
    event.transaction.hash.toHex(),
    event.block.number,
    event.block.timestamp,
    event.logIndex.toI32(),
    argsJson
  );

  let e = Event.load(eventId);
  if (e) {
    e.from = event.params.from;
    e.user = event.params.from;
    e.save();
  }
}

export function handleOwnerMinted(event: OwnerMinted): void {
  let eventId = event.transaction.hash.toHex() + "-" + event.logIndex.toI32().toString();
  let argsJson = createJsonString([
    ["to", event.params.to.toHex()],
    ["quantity", event.params.quantity.toString()],
  ]);
  createEvent(
    eventId,
    "OwnerMinted",
    event.address.toHex(),
    event.transaction.hash.toHex(),
    event.block.number,
    event.block.timestamp,
    event.logIndex.toI32(),
    argsJson
  );

  let e = Event.load(eventId);
  if (e) {
    e.to = event.params.to;
    e.user = event.params.to;
    e.save();
  }
}

export function handleContractURIUpdated(event: ContractURIUpdated): void {
  let eventId = event.transaction.hash.toHex() + "-" + event.logIndex.toI32().toString();
  let argsJson = createJsonString([
    ["newURI", event.params.newURI],
  ]);
  createEvent(
    eventId,
    "ContractURIUpdated",
    event.address.toHex(),
    event.transaction.hash.toHex(),
    event.block.number,
    event.block.timestamp,
    event.logIndex.toI32(),
    argsJson
  );
}

export function handleSaleEnabledUpdated(event: SaleEnabledUpdated): void {
  let eventId = event.transaction.hash.toHex() + "-" + event.logIndex.toI32().toString();
  let argsJson = createJsonString([
    ["isEnabled", event.params.isEnabled ? "true" : "false"],
  ]);
  createEvent(
    eventId,
    "SaleEnabledUpdated",
    event.address.toHex(),
    event.transaction.hash.toHex(),
    event.block.number,
    event.block.timestamp,
    event.logIndex.toI32(),
    argsJson
  );
}

export function handleMaxPerWalletUpdated(event: MaxPerWalletUpdated): void {
  let eventId = event.transaction.hash.toHex() + "-" + event.logIndex.toI32().toString();
  let argsJson = createJsonString([
    ["newLimit", event.params.newLimit.toString()],
  ]);
  createEvent(
    eventId,
    "MaxPerWalletUpdated",
    event.address.toHex(),
    event.transaction.hash.toHex(),
    event.block.number,
    event.block.timestamp,
    event.logIndex.toI32(),
    argsJson
  );
}

export function handlePaymentTokenUpdated(event: PaymentTokenUpdated): void {
  let eventId = event.transaction.hash.toHex() + "-" + event.logIndex.toI32().toString();
  let argsJson = createJsonString([
    ["previousToken", event.params.previousToken.toHex()],
    ["newToken", event.params.newToken.toHex()],
  ]);
  createEvent(
    eventId,
    "PaymentTokenUpdated",
    event.address.toHex(),
    event.transaction.hash.toHex(),
    event.block.number,
    event.block.timestamp,
    event.logIndex.toI32(),
    argsJson
  );
}

export function handleSaleQuantitiesUpdated(event: SaleQuantitiesUpdated): void {
  let eventId = event.transaction.hash.toHex() + "-" + event.logIndex.toI32().toString();
  let argsJson = createJsonString([
    ["q1", event.params.q1.toString()],
    ["q2", event.params.q2.toString()],
  ]);
  createEvent(
    eventId,
    "SaleQuantitiesUpdated",
    event.address.toHex(),
    event.transaction.hash.toHex(),
    event.block.number,
    event.block.timestamp,
    event.logIndex.toI32(),
    argsJson
  );
}

export function handleSalePricesUpdated(event: SalePricesUpdated): void {
  let eventId = event.transaction.hash.toHex() + "-" + event.logIndex.toI32().toString();
  let argsJson = createJsonString([
    ["p1", event.params.p1.toString()],
    ["p2", event.params.p2.toString()],
  ]);
  createEvent(
    eventId,
    "SalePricesUpdated",
    event.address.toHex(),
    event.transaction.hash.toHex(),
    event.block.number,
    event.block.timestamp,
    event.logIndex.toI32(),
    argsJson
  );
}

export function handleRefundParamsUpdated(event: RefundParamsUpdated): void {
  let eventId = event.transaction.hash.toHex() + "-" + event.logIndex.toI32().toString();
  let argsJson = createJsonString([
    ["refundFeeBps", event.params.refundFeeBps.toString()],
  ]);
  createEvent(
    eventId,
    "RefundParamsUpdated",
    event.address.toHex(),
    event.transaction.hash.toHex(),
    event.block.number,
    event.block.timestamp,
    event.logIndex.toI32(),
    argsJson
  );
}

export function handleDueDateUpdated(event: DueDateUpdated): void {
  let eventId = event.transaction.hash.toHex() + "-" + event.logIndex.toI32().toString();
  let argsJson = createJsonString([
    ["previousDueDate", event.params.previousDueDate.toString()],
    ["newDueDate", event.params.newDueDate.toString()],
  ]);
  createEvent(
    eventId,
    "DueDateUpdated",
    event.address.toHex(),
    event.transaction.hash.toHex(),
    event.block.number,
    event.block.timestamp,
    event.logIndex.toI32(),
    argsJson
  );
}

export function handleAuctionProceedsPerTokenUpdated(
  event: AuctionProceedsPerTokenUpdated
): void {
  let eventId = event.transaction.hash.toHex() + "-" + event.logIndex.toI32().toString();
  let argsJson = createJsonString([
    ["previousAmount", event.params.previousAmount.toString()],
    ["newAmount", event.params.newAmount.toString()],
  ]);
  createEvent(
    eventId,
    "AuctionProceedsPerTokenUpdated",
    event.address.toHex(),
    event.transaction.hash.toHex(),
    event.block.number,
    event.block.timestamp,
    event.logIndex.toI32(),
    argsJson
  );
}

export function handleRoleGranted(event: RoleGranted): void {
  let eventId = event.transaction.hash.toHex() + "-" + event.logIndex.toI32().toString();
  let argsJson = createJsonString([
    ["role", event.params.role.toHexString()],
    ["account", event.params.account.toHex()],
    ["sender", event.params.sender.toHex()],
  ]);
  createEvent(
    eventId,
    "RoleGranted",
    event.address.toHex(),
    event.transaction.hash.toHex(),
    event.block.number,
    event.block.timestamp,
    event.logIndex.toI32(),
    argsJson
  );

  let e = Event.load(eventId);
  if (e) {
    e.user = event.params.account;
    e.save();
  }
}

export function handleRoleRevoked(event: RoleRevoked): void {
  let eventId = event.transaction.hash.toHex() + "-" + event.logIndex.toI32().toString();
  let argsJson = createJsonString([
    ["role", event.params.role.toHexString()],
    ["account", event.params.account.toHex()],
    ["sender", event.params.sender.toHex()],
  ]);
  createEvent(
    eventId,
    "RoleRevoked",
    event.address.toHex(),
    event.transaction.hash.toHex(),
    event.block.number,
    event.block.timestamp,
    event.logIndex.toI32(),
    argsJson
  );

  let e = Event.load(eventId);
  if (e) {
    e.user = event.params.account;
    e.save();
  }
}

export function handleRoleAdminChanged(event: RoleAdminChanged): void {
  let eventId = event.transaction.hash.toHex() + "-" + event.logIndex.toI32().toString();
  let argsJson = createJsonString([
    ["role", event.params.role.toHexString()],
    ["previousAdminRole", event.params.previousAdminRole.toHexString()],
    ["newAdminRole", event.params.newAdminRole.toHexString()],
  ]);
  createEvent(
    eventId,
    "RoleAdminChanged",
    event.address.toHex(),
    event.transaction.hash.toHex(),
    event.block.number,
    event.block.timestamp,
    event.logIndex.toI32(),
    argsJson
  );
}

export function handleWalletLimitExclusionUpdated(
  event: WalletLimitExclusionUpdated
): void {
  let eventId = event.transaction.hash.toHex() + "-" + event.logIndex.toI32().toString();
  let argsJson = createJsonString([
    ["wallet", event.params.wallet.toHex()],
    ["isExcluded", event.params.isExcluded ? "true" : "false"],
  ]);
  createEvent(
    eventId,
    "WalletLimitExclusionUpdated",
    event.address.toHex(),
    event.transaction.hash.toHex(),
    event.block.number,
    event.block.timestamp,
    event.logIndex.toI32(),
    argsJson
  );
}

export function handleTransfer(event: Transfer): void {
  let eventId = event.transaction.hash.toHex() + "-" + event.logIndex.toI32().toString();
  let argsJson = createJsonString([
    ["from", event.params.from.toHex()],
    ["to", event.params.to.toHex()],
    ["tokenId", event.params.tokenId.toString()],
  ]);
  createEvent(
    eventId,
    "Transfer",
    event.address.toHex(),
    event.transaction.hash.toHex(),
    event.block.number,
    event.block.timestamp,
    event.logIndex.toI32(),
    argsJson
  );

  let e = Event.load(eventId);
  if (e) {
    e.from = event.params.from;
    e.to = event.params.to;
    e.tokenId = event.params.tokenId;
    e.user = event.params.to; // Default to 'to' address
    e.save();
  }
}
