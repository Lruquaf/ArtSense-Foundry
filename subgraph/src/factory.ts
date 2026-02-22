import { BigInt } from "@graphprotocol/graph-ts";
import { ArtSenseCreated } from "../generated/ArtSenseFactory/ArtSenseFactory";
import { ArtSenseContract, FactoryEvent } from "../generated/schema";
import { ArtSenseV3 as ArtSenseV3Template } from "../generated/templates";

export function handleArtSenseCreated(event: ArtSenseCreated): void {
  // Factory event'i kaydet
  let factoryEvent = new FactoryEvent(
    event.transaction.hash.toHex() + "-" + event.logIndex.toI32().toString()
  );
  factoryEvent.artSenseAddress = event.params.artsense;
  factoryEvent.name = event.params.name;
  factoryEvent.symbol = event.params.symbol;
  factoryEvent.deployer = event.params.deployer;
  factoryEvent.blockNumber = event.block.number;
  factoryEvent.blockTimestamp = event.block.timestamp;
  factoryEvent.transactionHash = event.transaction.hash;
  factoryEvent.save();

  // Yeni ArtSense kontratını kaydet
  let contract = new ArtSenseContract(event.params.artsense.toHex());
  contract.address = event.params.artsense;
  contract.name = event.params.name;
  contract.symbol = event.params.symbol;
  contract.createdAt = event.block.timestamp;
  contract.createdAtBlock = event.block.number;
  contract.createdAtTx = event.transaction.hash;
  contract.deployer = event.params.deployer;
  contract.totalEvents = BigInt.fromI32(0);
  contract.save();

  // Yeni kontrat için template'i başlat (otomatik event dinleme)
  ArtSenseV3Template.create(event.params.artsense);
}
