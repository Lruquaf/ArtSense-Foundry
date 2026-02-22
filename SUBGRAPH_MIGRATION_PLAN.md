# Subgraph Tabanlı Event İşleme Sistemine Geçiş Planı

## 📋 Özet

Bu dokümantasyon, mevcut **Alchemy Webhook** tabanlı event alma ve işleme sisteminden, **The Graph Subgraph** ve **GraphQL** tabanlı bir sisteme geçiş planını detaylandırır.

### Mevcut Sistem
- **Alchemy Webhook**: HTTP endpoint üzerinden event'ler alınıyor
- **Tek Kontrat**: Tek bir ArtSenseV3 kontratından event'ler dinleniyor
- **Webhook Signature Verification**: HMAC-SHA256 ile doğrulama yapılıyor
- **Gap Backfill**: RPC getLogs ile eksik event'ler dolduruluyor

### Yeni Sistem
- **The Graph Subgraph**: Merkezi indexer ve GraphQL API
- **Factory Pattern**: Factory kontratından `ArtSenseCreated` event'leri dinleniyor
- **Multi-Contract Support**: Her yeni ArtSense kontratı otomatik olarak sisteme ekleniyor
- **GraphQL Queries**: Event'ler GraphQL sorguları ile alınıyor

---

## 🏗️ Mimari Tasarım

### 1. Factory Kontratı Yapısı

Factory kontratı, yeni ArtSense kontratlarını oluştururken `ArtSenseCreated` event'i emit eder:

```solidity
event ArtSenseCreated(
    address indexed artSenseAddress,
    address indexed creator,
    uint256 indexed timestamp,
    // ... diğer parametreler
);
```

### 2. Subgraph Yapısı

#### 2.1 Schema (schema.graphql)

```graphql
type ArtSenseContract @entity {
  id: ID! # contract address
  address: Bytes!
  createdAt: BigInt!
  createdAtBlock: BigInt!
  createdAtTx: Bytes!
  creator: Bytes!
  
  # İlişkili event'ler
  events: [Event!]! @derivedFrom(field: "contract")
  
  # İstatistikler
  totalEvents: BigInt!
  lastEventBlock: BigInt
}

type Event @entity {
  id: ID! # txHash-logIndex
  contract: ArtSenseContract!
  contractAddress: Bytes!
  
  # Event bilgileri
  type: String!
  transactionHash: Bytes!
  blockNumber: BigInt!
  blockTimestamp: BigInt!
  logIndex: Int!
  
  # Event args (JSON)
  args: String!
  
  # İlişkili token/user bilgileri (indexing için)
  tokenId: BigInt
  user: Bytes
  buyer: Bytes
  owner: Bytes
}

type FactoryEvent @entity {
  id: ID! # txHash-logIndex
  artSenseAddress: Bytes!
  creator: Bytes!
  blockNumber: BigInt!
  blockTimestamp: BigInt!
  transactionHash: Bytes!
}
```

#### 2.2 Subgraph Manifest (subgraph.yaml)

```yaml
specVersion: 0.0.5
schema:
  file: ./schema.graphql
dataSources:
  # Factory kontratını dinle
  - kind: ethereum
    name: ArtSenseFactory
    network: sepolia
    source:
      address: "0x..." # Factory contract address
      abi: ArtSenseFactory
      startBlock: 0 # Factory deployment block
    mapping:
      kind: ethereum/events
      apiVersion: 0.0.7
      language: wasm/assemblyscript
      entities:
        - FactoryEvent
        - ArtSenseContract
      abis:
        - name: ArtSenseFactory
          file: ./abis/ArtSenseFactory.json
        - name: ArtSenseV3
          file: ./abis/ArtSenseV3.json
      eventHandlers:
        - event: ArtSenseCreated(indexed address,indexed address,uint256)
          handler: handleArtSenseCreated
      file: ./src/factory.ts

templates:
  # Dinamik olarak yeni kontratlar için data source oluştur
  - kind: ethereum
    name: ArtSenseV3
    network: sepolia
    source:
      abi: ArtSenseV3
    mapping:
      kind: ethereum/events
      apiVersion: 0.0.7
      language: wasm/assemblyscript
      entities:
        - Event
      abis:
        - name: ArtSenseV3
          file: ./abis/ArtSenseV3.json
      eventHandlers:
        - event: Purchased(indexed address,uint256,uint256,bool)
          handler: handlePurchased
        - event: Minted(indexed address,uint256,uint256)
          handler: handleMinted
        - event: Refunded(indexed address,uint256,uint256,bool)
          handler: handleRefunded
        - event: BoughtRefunded(indexed address,uint256,uint256)
          handler: handleBoughtRefunded
        - event: ProceedsPaid(indexed address,indexed uint256,uint256,bool)
          handler: handleProceedsPaid
        - event: Withdraw(indexed address,uint256)
          handler: handleWithdraw
        - event: Deposit(indexed address,uint256)
          handler: handleDeposit
        - event: OwnerMinted(indexed address,uint256)
          handler: handleOwnerMinted
        - event: ContractURIUpdated(string)
          handler: handleContractURIUpdated
        - event: SaleEnabledUpdated(bool)
          handler: handleSaleEnabledUpdated
        - event: MaxPerWalletUpdated(uint256)
          handler: handleMaxPerWalletUpdated
        - event: PaymentTokenUpdated(indexed address,indexed address)
          handler: handlePaymentTokenUpdated
        - event: SaleQuantitiesUpdated(uint256,uint256)
          handler: handleSaleQuantitiesUpdated
        - event: SalePricesUpdated(uint256,uint256)
          handler: handleSalePricesUpdated
        - event: RefundParamsUpdated(uint96)
          handler: handleRefundParamsUpdated
        - event: DueDateUpdated(uint256,uint256)
          handler: handleDueDateUpdated
        - event: AuctionProceedsPerTokenUpdated(uint256,uint256)
          handler: handleAuctionProceedsPerTokenUpdated
        - event: OwnershipTransferred(indexed address,indexed address)
          handler: handleOwnershipTransferred
        - event: WalletLimitExclusionUpdated(indexed address,bool)
          handler: handleWalletLimitExclusionUpdated
        - event: Transfer(indexed address,indexed address,indexed uint256)
          handler: handleTransfer
      file: ./src/artsense.ts
```

#### 2.3 Handler Kodları

**src/factory.ts** (Factory event handler):

```typescript
import { ArtSenseCreated } from "../generated/ArtSenseFactory/ArtSenseFactory";
import { ArtSenseContract, FactoryEvent } from "../generated/schema";
import { ArtSenseV3 as ArtSenseV3Template } from "../generated/templates";

export function handleArtSenseCreated(event: ArtSenseCreated): void {
  // Factory event'i kaydet
  let factoryEvent = new FactoryEvent(
    event.transaction.hash.toHex() + "-" + event.logIndex.toString()
  );
  factoryEvent.artSenseAddress = event.params.artSenseAddress;
  factoryEvent.creator = event.params.creator;
  factoryEvent.blockNumber = event.block.number;
  factoryEvent.blockTimestamp = event.block.timestamp;
  factoryEvent.transactionHash = event.transaction.hash;
  factoryEvent.save();

  // Yeni ArtSense kontratını kaydet
  let contract = new ArtSenseContract(event.params.artSenseAddress.toHex());
  contract.address = event.params.artSenseAddress;
  contract.createdAt = event.block.timestamp;
  contract.createdAtBlock = event.block.number;
  contract.createdAtTx = event.transaction.hash;
  contract.creator = event.params.creator;
  contract.totalEvents = BigInt.fromI32(0);
  contract.save();

  // Yeni kontrat için template'i başlat (otomatik event dinleme)
  ArtSenseV3Template.create(event.params.artSenseAddress);
}
```

**src/artsense.ts** (ArtSense event handlers):

```typescript
import { Event } from "../generated/schema";
import { ArtSenseContract } from "../generated/schema";
import { Purchased } from "../generated/templates/ArtSenseV3/ArtSenseV3";

export function handlePurchased(event: Purchased): void {
  let eventId = event.transaction.hash.toHex() + "-" + event.logIndex.toString();
  let e = new Event(eventId);
  
  e.contractAddress = event.address;
  e.type = "Purchased";
  e.transactionHash = event.transaction.hash;
  e.blockNumber = event.block.number;
  e.blockTimestamp = event.block.timestamp;
  e.logIndex = event.logIndex;
  e.buyer = event.params.buyer;
  e.args = JSON.stringify({
    buyer: event.params.buyer.toHex(),
    quantity: event.params.quantity.toString(),
    totalPaid: event.params.totalPaid.toString(),
    isOnchainPayment: event.params.isOnchainPayment,
  });
  
  // Contract referansı
  let contract = ArtSenseContract.load(event.address.toHex());
  if (contract) {
    e.contract = contract.id;
    contract.totalEvents = contract.totalEvents.plus(BigInt.fromI32(1));
    contract.lastEventBlock = event.block.number;
    contract.save();
  }
  
  e.save();
}

// Diğer event handler'lar benzer şekilde...
```

---

## 🔄 Worker Tarafı Değişiklikleri

### 1. Yeni Modüller

#### 1.1 GraphQL Client (`apps/worker/src/lib/graphql-client.ts`)

```typescript
import { GraphQLClient } from 'graphql-request';

export interface GraphQLConfig {
  subgraphUrl: string;
  apiKey?: string;
}

export class SubgraphClient {
  private client: GraphQLClient;

  constructor(config: GraphQLConfig) {
    const headers: Record<string, string> = {};
    if (config.apiKey) {
      headers['Authorization'] = `Bearer ${config.apiKey}`;
    }
    
    this.client = new GraphQLClient(config.subgraphUrl, {
      headers,
    });
  }

  /**
   * Factory'den yeni oluşturulan kontratları sorgula
   */
  async getNewArtSenseContracts(
    fromBlock?: number,
    toBlock?: number
  ): Promise<Array<{
    id: string;
    address: string;
    createdAt: number;
    createdAtBlock: number;
    creator: string;
  }>> {
    const query = `
      query GetNewContracts($fromBlock: BigInt, $toBlock: BigInt) {
        factoryEvents(
          where: {
            blockNumber_gte: $fromBlock
            blockNumber_lte: $toBlock
          }
          orderBy: blockNumber
          orderDirection: asc
        ) {
          id
          artSenseAddress
          creator
          blockNumber
          blockTimestamp
        }
      }
    `;

    const variables: any = {};
    if (fromBlock !== undefined) variables.fromBlock = fromBlock.toString();
    if (toBlock !== undefined) variables.toBlock = toBlock.toString();

    const data = await this.client.request(query, variables);
    return data.factoryEvents.map((e: any) => ({
      id: e.artSenseAddress,
      address: e.artSenseAddress,
      createdAt: Number(e.blockTimestamp),
      createdAtBlock: Number(e.blockNumber),
      creator: e.creator,
    }));
  }

  /**
   * Belirli bir kontratın event'lerini sorgula
   */
  async getContractEvents(
    contractAddress: string,
    options: {
      fromBlock?: number;
      toBlock?: number;
      eventTypes?: string[];
      limit?: number;
      skip?: number;
    } = {}
  ): Promise<Array<{
    id: string;
    type: string;
    contractAddress: string;
    transactionHash: string;
    blockNumber: number;
    blockTimestamp: number;
    logIndex: number;
    args: Record<string, unknown>;
  }>> {
    const { fromBlock, toBlock, eventTypes, limit = 1000, skip = 0 } = options;

    let whereClause = `contractAddress: "${contractAddress.toLowerCase()}"`;
    
    if (fromBlock !== undefined) {
      whereClause += `, blockNumber_gte: "${fromBlock}"`;
    }
    if (toBlock !== undefined) {
      whereClause += `, blockNumber_lte: "${toBlock}"`;
    }
    if (eventTypes && eventTypes.length > 0) {
      const typesFilter = eventTypes.map(t => `"${t}"`).join(', ');
      whereClause += `, type_in: [${typesFilter}]`;
    }

    const query = `
      query GetContractEvents($limit: Int, $skip: Int) {
        events(
          where: { ${whereClause} }
          orderBy: blockNumber
          orderDirection: desc
          first: $limit
          skip: $skip
        ) {
          id
          type
          contractAddress
          transactionHash
          blockNumber
          blockTimestamp
          logIndex
          args
        }
      }
    `;

    const data = await this.client.request(query, { limit, skip });
    
    return data.events.map((e: any) => ({
      id: e.id,
      type: e.type,
      contractAddress: e.contractAddress,
      transactionHash: e.transactionHash,
      blockNumber: Number(e.blockNumber),
      blockTimestamp: Number(e.blockTimestamp),
      logIndex: e.logIndex,
      args: JSON.parse(e.args || '{}'),
    }));
  }

  /**
   * Tüm kontratların son event'lerini sorgula (polling için)
   */
  async getLatestEvents(
    lastProcessedBlock: number,
    limit: number = 1000
  ): Promise<Array<{
    id: string;
    type: string;
    contractAddress: string;
    transactionHash: string;
    blockNumber: number;
    blockTimestamp: number;
    logIndex: number;
    args: Record<string, unknown>;
  }>> {
    const query = `
      query GetLatestEvents($lastBlock: BigInt, $limit: Int) {
        events(
          where: { blockNumber_gt: $lastBlock }
          orderBy: blockNumber
          orderDirection: asc
          first: $limit
        ) {
          id
          type
          contractAddress
          transactionHash
          blockNumber
          blockTimestamp
          logIndex
          args
        }
      }
    `;

    const data = await this.client.request(query, {
      lastBlock: lastProcessedBlock.toString(),
      limit,
    });

    return data.events.map((e: any) => ({
      id: e.id,
      type: e.type,
      contractAddress: e.contractAddress,
      transactionHash: e.transactionHash,
      blockNumber: Number(e.blockNumber),
      blockTimestamp: Number(e.blockTimestamp),
      logIndex: e.logIndex,
      args: JSON.parse(e.args || '{}'),
    }));
  }
}
```

#### 1.2 Subgraph Poller (`apps/worker/src/lib/subgraph-poller.ts`)

```typescript
import { SubgraphClient } from './graphql-client.js';
import { addBatchFromBackfill, type ParsedEvent } from '@fragmented-art/db';
import { emitNewEvents } from './sse-emitter.js';
import { checkEventAlert } from './event-alerts.js';

export interface SubgraphPollerConfig {
  subgraphUrl: string;
  pollIntervalMs: number;
  batchSize: number;
  apiKey?: string;
}

export class SubgraphPoller {
  private client: SubgraphClient;
  private config: SubgraphPollerConfig;
  private lastProcessedBlock: number = 0;
  private isRunning: boolean = false;
  private pollInterval?: NodeJS.Timeout;
  private knownContracts: Set<string> = new Set();

  constructor(config: SubgraphPollerConfig) {
    this.config = config;
    this.client = new SubgraphClient({
      subgraphUrl: config.subgraphUrl,
      apiKey: config.apiKey,
    });
  }

  /**
   * Son işlenen block numarasını DB'den al
   */
  async initialize(): Promise<void> {
    // DB'den en yüksek block numarasını al
    const { getMaxBlockNumber } = await import('@fragmented-art/db');
    const maxBlock = await getMaxBlockNumber();
    this.lastProcessedBlock = maxBlock || 0;
    
    console.log(`[subgraph] Initialized. Last processed block: ${this.lastProcessedBlock}`);
    
    // Bilinen kontratları yükle
    await this.loadKnownContracts();
  }

  /**
   * Bilinen kontratları DB'den yükle
   */
  private async loadKnownContracts(): Promise<void> {
    const { getKnownContracts } = await import('@fragmented-art/db');
    const contracts = await getKnownContracts();
    contracts.forEach(c => this.knownContracts.add(c.toLowerCase()));
    console.log(`[subgraph] Loaded ${this.knownContracts.size} known contracts`);
  }

  /**
   * Yeni kontratları kontrol et ve ekle
   */
  private async checkForNewContracts(): Promise<void> {
    try {
      const newContracts = await this.client.getNewArtSenseContracts(
        this.lastProcessedBlock
      );

      for (const contract of newContracts) {
        const address = contract.address.toLowerCase();
        if (!this.knownContracts.has(address)) {
          console.log(`[subgraph] New contract detected: ${address}`);
          this.knownContracts.add(address);
          
          // DB'ye kaydet
          const { addKnownContract } = await import('@fragmented-art/db');
          await addKnownContract(address, {
            createdAt: contract.createdAt,
            createdAtBlock: contract.createdAtBlock,
            creator: contract.creator,
          });
        }
      }
    } catch (error) {
      console.error('[subgraph] Error checking for new contracts:', error);
    }
  }

  /**
   * Yeni event'leri poll et ve işle
   */
  async poll(): Promise<number> {
    if (this.isRunning) {
      console.log('[subgraph] Poll already running, skipping...');
      return 0;
    }

    this.isRunning = true;
    let processedCount = 0;

    try {
      // Yeni kontratları kontrol et
      await this.checkForNewContracts();

      // Yeni event'leri al
      const events = await this.client.getLatestEvents(
        this.lastProcessedBlock,
        this.config.batchSize
      );

      if (events.length === 0) {
        return 0;
      }

      // ParsedEvent formatına dönüştür
      const parsedEvents: ParsedEvent[] = events.map(e => ({
        id: e.id,
        type: e.type as any,
        contractAddress: e.contractAddress,
        transactionHash: e.transactionHash.toLowerCase() as `0x${string}`,
        blockNumber: e.blockNumber,
        blockTimestamp: e.blockTimestamp,
        logIndex: e.logIndex,
        args: e.args,
      }));

      // DB'ye kaydet
      const storedCount = await addBatchFromBackfill(parsedEvents, {
        onInserted: (event) => {
          emitNewEvents([event]);
          checkEventAlert(event).catch((err) =>
            console.error('[subgraph] Event alert error:', err)
          );
        },
      });

      // Son işlenen block'u güncelle
      if (events.length > 0) {
        const maxBlock = Math.max(...events.map(e => e.blockNumber));
        this.lastProcessedBlock = maxBlock;
        
        // DB'ye kaydet
        const { updateLastProcessedBlock } = await import('@fragmented-art/db');
        await updateLastProcessedBlock(maxBlock);
      }

      processedCount = storedCount;
      console.log(
        `[subgraph] Processed ${processedCount} events. Last block: ${this.lastProcessedBlock}`
      );
    } catch (error) {
      console.error('[subgraph] Poll error:', error);
      throw error;
    } finally {
      this.isRunning = false;
    }

    return processedCount;
  }

  /**
   * Poller'ı başlat
   */
  start(): void {
    if (this.pollInterval) {
      console.warn('[subgraph] Poller already started');
      return;
    }

    console.log(
      `[subgraph] Starting poller. Interval: ${this.config.pollIntervalMs}ms`
    );

    // İlk poll'u hemen yap
    this.poll().catch((err) => {
      console.error('[subgraph] Initial poll error:', err);
    });

    // Periyodik poll
    this.pollInterval = setInterval(() => {
      this.poll().catch((err) => {
        console.error('[subgraph] Periodic poll error:', err);
      });
    }, this.config.pollIntervalMs);
  }

  /**
   * Poller'ı durdur
   */
  stop(): void {
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
      this.pollInterval = undefined;
      console.log('[subgraph] Poller stopped');
    }
  }
}
```

#### 1.3 Worker Entry Point Güncellemesi (`apps/worker/src/index.ts`)

```typescript
import "dotenv/config";
import { startServer } from "./server.js";
import { SubgraphPoller } from "./lib/subgraph-poller.js";

async function main() {
  console.log("[worker] Starting subgraph-based event processor...");

  // API server'ı başlat
  await startServer();

  // Subgraph poller'ı başlat
  const subgraphUrl = process.env.SUBGRAPH_URL;
  if (!subgraphUrl) {
    throw new Error("SUBGRAPH_URL environment variable is required");
  }

  const poller = new SubgraphPoller({
    subgraphUrl,
    pollIntervalMs: Number(process.env.SUBGRAPH_POLL_INTERVAL_MS ?? "5000"), // 5 saniye
    batchSize: Number(process.env.SUBGRAPH_BATCH_SIZE ?? "1000"),
    apiKey: process.env.SUBGRAPH_API_KEY,
  });

  await poller.initialize();
  poller.start();

  // Graceful shutdown
  process.on("SIGTERM", () => {
    console.log("[worker] SIGTERM received, stopping poller...");
    poller.stop();
    process.exit(0);
  });

  process.on("SIGINT", () => {
    console.log("[worker] SIGINT received, stopping poller...");
    poller.stop();
    process.exit(0);
  });
}

main().catch((e) => {
  console.error("[worker] Fatal error:", e);
  process.exit(1);
});
```

---

## 🗄️ Database Değişiklikleri

### 1. Yeni Tablolar

**Prisma Schema** (`packages/db/prisma/schema.prisma`):

```prisma
model KnownContract {
  id            String   @id // contract address (lowercase)
  address       String   @unique
  createdAt     BigInt
  createdAtBlock BigInt
  creator       String?
  
  // İlişkili event'ler
  events        Event[]
  
  createdAtDb   DateTime @default(now())
  updatedAtDb   DateTime @updatedAt
  
  @@index([createdAtBlock])
}

model SystemState {
  id                  String   @id @default("singleton")
  lastProcessedBlock  BigInt   @default(0)
  lastProcessedAt     DateTime @updatedAt
  
  @@map("system_state")
}
```

### 2. Yeni Fonksiyonlar

**packages/db/src/contracts.ts**:

```typescript
import { prisma } from "./client.js";

export async function addKnownContract(
  address: string,
  data: {
    createdAt: number;
    createdAtBlock: number;
    creator?: string;
  }
): Promise<void> {
  await prisma.knownContract.upsert({
    where: { address: address.toLowerCase() },
    create: {
      id: address.toLowerCase(),
      address: address.toLowerCase(),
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

export async function getKnownContracts(): Promise<string[]> {
  const contracts = await prisma.knownContract.findMany({
    select: { address: true },
  });
  return contracts.map((c) => c.address);
}

export async function getMaxBlockNumber(): Promise<number | null> {
  const state = await prisma.systemState.findUnique({
    where: { id: "singleton" },
    select: { lastProcessedBlock: true },
  });
  return state ? Number(state.lastProcessedBlock) : null;
}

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
```

---

## 🔧 Migration Adımları

### Faz 1: Subgraph Geliştirme ve Deploy

1. **Subgraph projesi oluştur**
   ```bash
   npm install -g @graphprotocol/graph-cli
   graph init --protocol ethereum --product hosted-service <github-username>/artsense-subgraph
   ```

2. **Schema ve handler'ları yaz** (yukarıdaki örnekler)

3. **Subgraph'ı deploy et**
   ```bash
   graph codegen
   graph build
   graph deploy --node <node-url> --ipfs <ipfs-url> <subgraph-name>
   ```

### Faz 2: Worker Güncellemeleri

1. **Bağımlılıkları ekle**
   ```bash
   cd apps/worker
   npm install graphql-request graphql
   ```

2. **Yeni modülleri ekle** (graphql-client.ts, subgraph-poller.ts)

3. **index.ts'i güncelle**

4. **Environment variables ekle**
   ```env
   SUBGRAPH_URL=https://api.thegraph.com/subgraphs/name/<username>/artsense-subgraph
   SUBGRAPH_API_KEY=optional-api-key
   SUBGRAPH_POLL_INTERVAL_MS=5000
   SUBGRAPH_BATCH_SIZE=1000
   ```

### Faz 3: Database Migration

1. **Prisma schema'yı güncelle**

2. **Migration oluştur**
   ```bash
   cd packages/db
   npx prisma migrate dev --name add_subgraph_support
   ```

3. **Yeni fonksiyonları ekle** (contracts.ts)

### Faz 4: Geçiş ve Test

1. **Mevcut webhook sistemini devre dışı bırak** (opsiyonel: paralel çalıştır)

2. **Subgraph poller'ı test et**

3. **Event'lerin doğru şekilde işlendiğini doğrula**

4. **Performance testleri yap**

### Faz 5: Eski Sistemin Kaldırılması

1. **Webhook route'unu kaldır** (`apps/worker/src/routes/webhook.ts`)

2. **Webhook modüllerini kaldır** (`apps/worker/src/lib/webhook.ts`)

3. **Alchemy webhook konfigürasyonunu kaldır**

4. **Environment variables'ı temizle** (`ALCHEMY_WEBHOOK_SIGNING_KEY` vb.)

---

## 📊 Performans ve Ölçeklenebilirlik

### Avantajlar

1. **Merkezi Indexing**: The Graph network tarafından indexleniyor
2. **GraphQL API**: Esnek sorgulama imkanı
3. **Multi-Contract Support**: Otomatik yeni kontrat desteği
4. **Rate Limit Yönetimi**: Subgraph tarafında yönetiliyor
5. **Historical Data**: Tüm geçmiş event'ler mevcut

### Dikkat Edilmesi Gerekenler

1. **Subgraph Sync Time**: Yeni event'lerin sync olması birkaç saniye sürebilir
2. **Polling Interval**: Çok sık poll yapmak rate limit'e takılabilir
3. **Batch Size**: Büyük batch'ler memory kullanımını artırabilir
4. **Subgraph Availability**: Subgraph'ın uptime'ına bağımlı

### Önerilen Ayarlar

- **Poll Interval**: 5-10 saniye (subgraph sync time'ına göre)
- **Batch Size**: 500-1000 event
- **Retry Logic**: Exponential backoff ile retry
- **Error Handling**: Subgraph hatalarında fallback mekanizması

---

## 🔍 Monitoring ve Alerting

### Metrikler

1. **Subgraph Poll Success Rate**: Başarılı poll oranı
2. **Events Processed Per Minute**: Dakikada işlenen event sayısı
3. **New Contracts Detected**: Tespit edilen yeni kontrat sayısı
4. **Last Processed Block Lag**: Son işlenen block ile current block arasındaki fark
5. **Subgraph Query Latency**: GraphQL sorgu süreleri

### Alert'ler

1. **Subgraph Unavailable**: Subgraph'a erişilemediğinde
2. **High Block Lag**: Block lag çok yüksek olduğunda (>100 block)
3. **Poll Failures**: Ardışık poll hataları
4. **New Contract Detection Failure**: Yeni kontrat tespit edilemediğinde

---

## 🚀 Gelecek İyileştirmeler

1. **WebSocket Subscription**: GraphQL subscription ile real-time event'ler
2. **Multi-Chain Support**: Farklı chain'ler için subgraph'lar
3. **Event Filtering**: Subgraph tarafında filtreleme
4. **Caching Layer**: Sık sorgulanan veriler için cache
5. **GraphQL Federation**: Birden fazla subgraph'ı birleştirme

---

## 📝 Notlar

- Mevcut webhook sistemi ile paralel çalıştırılabilir (geçiş döneminde)
- Subgraph deploy edilene kadar mevcut sistem çalışmaya devam eder
- Historical data için initial backfill gerekebilir
- Factory kontratı deploy edildikten sonra subgraph'ı güncellemek gerekir
- Subgraph sync time genellikle 1-5 saniye arasındadır
- Polling interval'ı subgraph sync time'ından daha uzun tutmak önerilir

---

## 🔍 Örnek GraphQL Sorguları

### Yeni Kontratları Sorgula

```graphql
query GetNewContracts($fromBlock: BigInt!) {
  factoryEvents(
    where: { blockNumber_gte: $fromBlock }
    orderBy: blockNumber
    orderDirection: asc
    first: 100
  ) {
    id
    artSenseAddress
    creator
    blockNumber
    blockTimestamp
    transactionHash
  }
}
```

### Belirli Bir Kontratın Event'lerini Sorgula

```graphql
query GetContractEvents(
  $contractAddress: Bytes!
  $fromBlock: BigInt
  $toBlock: BigInt
  $first: Int = 1000
  $skip: Int = 0
) {
  events(
    where: {
      contractAddress: $contractAddress
      blockNumber_gte: $fromBlock
      blockNumber_lte: $toBlock
    }
    orderBy: blockNumber
    orderDirection: desc
    first: $first
    skip: $skip
  ) {
    id
    type
    contractAddress
    transactionHash
    blockNumber
    blockTimestamp
    logIndex
    args
  }
}
```

### Son Event'leri Sorgula (Polling için)

```graphql
query GetLatestEvents($lastBlock: BigInt!, $first: Int = 1000) {
  events(
    where: { blockNumber_gt: $lastBlock }
    orderBy: blockNumber
    orderDirection: asc
    first: $first
  ) {
    id
    type
    contractAddress
    transactionHash
    blockNumber
    blockTimestamp
    logIndex
    args
  }
}
```

### Event İstatistikleri

```graphql
query GetEventStats($contractAddress: Bytes!, $fromDate: BigInt!, $toDate: BigInt!) {
  contract: artSenseContract(id: $contractAddress) {
    id
    totalEvents
    lastEventBlock
    events(
      where: {
        blockTimestamp_gte: $fromDate
        blockTimestamp_lte: $toDate
      }
      orderBy: blockTimestamp
      orderDirection: desc
    ) {
      type
      blockTimestamp
    }
  }
}
```

---

## 🛠️ Implementation Örnekleri

### Subgraph Poller Kullanımı

```typescript
import { SubgraphPoller } from './lib/subgraph-poller.js';

const poller = new SubgraphPoller({
  subgraphUrl: process.env.SUBGRAPH_URL!,
  pollIntervalMs: 5000,
  batchSize: 1000,
  apiKey: process.env.SUBGRAPH_API_KEY,
});

await poller.initialize();
poller.start();
```

### Manuel Event Sorgulama

```typescript
import { SubgraphClient } from './lib/graphql-client.js';

const client = new SubgraphClient({
  subgraphUrl: process.env.SUBGRAPH_URL!,
  apiKey: process.env.SUBGRAPH_API_KEY,
});

// Yeni kontratları kontrol et
const newContracts = await client.getNewArtSenseContracts(1000000);

// Belirli bir kontratın event'lerini al
const events = await client.getContractEvents('0x...', {
  fromBlock: 1000000,
  toBlock: 1001000,
  eventTypes: ['Purchased', 'Refunded'],
  limit: 500,
});
```

---

## 🚨 Hata Yönetimi

### Retry Mekanizması

```typescript
async function pollWithRetry(poller: SubgraphPoller, maxRetries = 3): Promise<number> {
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await poller.poll();
    } catch (error) {
      if (i === maxRetries - 1) throw error;
      const delay = Math.pow(2, i) * 1000; // Exponential backoff
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
  return 0;
}
```

### Fallback Mekanizması

Subgraph kullanılamaz durumda olduğunda, eski webhook sistemine geri dönüş:

```typescript
let useSubgraph = true;

async function processEvents() {
  try {
    if (useSubgraph) {
      return await subgraphPoller.poll();
    }
  } catch (error) {
    console.error('[subgraph] Error, falling back to webhook:', error);
    useSubgraph = false;
    // Webhook sistemini aktif et
  }
}
```

---

## ✅ Checklist

- [ ] Subgraph schema tasarımı
- [ ] Subgraph handler kodları
- [ ] Subgraph deploy
- [ ] GraphQL client implementasyonu
- [ ] Subgraph poller implementasyonu
- [ ] Database migration
- [ ] Worker entry point güncellemesi
- [ ] Environment variables ekleme
- [ ] Test ve doğrulama
- [ ] Monitoring ve alerting kurulumu
- [ ] Retry ve fallback mekanizmaları
- [ ] Eski sistemin kaldırılması
- [ ] Dokümantasyon güncellemesi
