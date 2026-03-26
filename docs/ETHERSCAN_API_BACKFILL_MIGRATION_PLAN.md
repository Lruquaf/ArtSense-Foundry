# Etherscan API Backfill & Background Jobs Entegrasyon Planı

**Tarih:** 22 Mart 2026  
**Durum:** Plan — Uygulanmadı  
**Kapsam:** Worker backfill motoru, sync-known-contracts recovery, verify-worker arka plan işleri

---

## 1. Genel Bakış ve Motivasyon

### 1.1 Mevcut Sorun

Backfill motoru (`backfill.ts`) ve startup recovery (`sync-known-contracts.ts`) tüm geçmiş event verilerini **Alchemy RPC `eth_getLogs`** üzerinden blok aralığı tarayarak çekiyor. Alchemy Free tier bu çağrıyı **10 blok/istek** ile sınırlıyor.

```
1,368,547 blok / 10 blok per chunk = 136,855 istek
136,855 × 250ms delay = 9.5 SAAT (sadece bekleme süresi)
+ her benzersiz blok için ayrı eth_getBlock (timestamp) = ek yüzlerce istek
```

Birden fazla kontrat olduğunda durum daha da kötüleşir.

### 1.2 Çözüm

**Etherscan `getLogs` API** blok aralığı taraması yapmaz; doğrudan event index'ini sorgular. Alchemy tabanlı eski akış **tamamen kaldırılır** ve yerine Etherscan tabanlı implementasyon getirilir. Fallback, feature flag veya iki yol paralel tutma yoktur.

| Metrik | Alchemy (kaldırılıyor) | Etherscan (yeni) |
|--------|------------------------|------------------|
| 1.4M blok, ~500 event/kontrat | 136,855 istek | **1 istek** |
| Timestamp için getBlock | ~100 ek istek | **0** (yanıtta mevcut) |
| 6 entity, tam backfill süresi | 50+ saat | **~20 saniye** |
| Free tier günlük limit | 10M CU/gün | 100,000 çağrı/gün |

Aynı kapsamda verify-worker'daki `getTransaction` ve `getCode` Alchemy çağrıları da Etherscan proxy'ye taşınır; verify worker **tamamen Alchemy bağımlılığından kurtarılır**.

### 1.3 Kapsam Dışı — Değişmeyecekler

Aşağıdakiler bu çalışmada **hiçbir şekilde değişmez:**

- Alchemy webhook delivery (gerçek zamanlı event akışı)
- `factory-webhook-handler.ts` → `getBlock` (webhook anında realtime timestamp)
- `webhook.ts` → `getTransaction` (realtime `fromAddress` enrichment)
- `alchemy-notify-api.ts` → webhook variable yönetimi
- Dashboard `readContract` hook'larının tamamı (custom view fn, Thirdweb kalır)
- `sync-known-contracts.ts` → `getAllArtSense()` readContract (eth_call, RPC gerektirir)
- Safe execution akışı (ethers.js + Alchemy hybrid provider)

### 1.4 Hedef Servis Sorumluluk Dağılımı

```
ALCHEMY
  • Webhook delivery (gerçek zamanlı event)
  • factory-webhook-handler → getBlock (realtime)
  • webhook.ts → getTransaction (realtime fromAddress)
  • Alchemy Notify API → webhook variable
  • Dashboard readContract hook'larının tamamı
  • sync-known-contracts → getAllArtSense() readContract
  • Safe execution (ethers.js + hybrid provider)

ETHERSCAN API  (ETHERSCAN_SEPOLIA_API_KEY zaten mevcut)
  • backfill.ts → getLogs + timestamp + blockNumber   ← TAŞINIYOR
  • sync-known-contracts.ts → recovery getLogs        ← TAŞINIYOR
  • verify-worker.ts → getTransaction proxy           ← TAŞINIYOR
  • verify-worker.ts → getCode proxy                  ← TAŞINIYOR
  • verify-worker.ts → verifysourcecode, isAlreadyVerified, checkverifystatus (ZATEN VAR)
```

---

## 2. Mimari Tasarım

### 2.1 Yeni Modül: `etherscan-logs-client.ts`

`apps/worker/src/lib/` altına eklenecek yeni bir modül. Dört fonksiyon sağlar:

1. **`fetchLogsFromEtherscan`** — paginated getLogs (backfill + recovery için)
2. **`fetchBlockNumberFromEtherscan`** — proxy eth_blockNumber (backfill `currentBlock` için)
3. **`fetchTransactionFromEtherscan`** — proxy eth_getTransactionByHash (verify-worker için)
4. **`fetchCodeFromEtherscan`** — proxy eth_getCode (verify-worker bytecode check için)

Mevcut `packages/contracts/src/explorer.ts`'deki `EXPLORER_CONFIG` ve `getExplorerConfig()` altyapısı aynen kullanılır. `apiKeyEnvVar` eşlemeleri zaten mevcut; `ETHERSCAN_SEPOLIA_API_KEY` değiştirilmez.

### 2.2 Etherscan `getLogs` Yanıt Formatı

Etherscan yanıtında en kritik fark: `timeStamp` hex olarak her log'da bulunur. `eth_getBlock` çağrısı tamamen ortadan kalkar.

```json
{
  "address": "0x...",
  "topics": ["0x...", "0x..."],
  "data": "0x...",
  "blockNumber": "0xc48174",
  "timeStamp": "0x60f9ce56",     ← UNIX timestamp — eth_getBlock ARTIK YOK
  "transactionHash": "0x...",
  "logIndex": "0x0",
  "blockHash": "0x...",
  "gasPrice": "0x...",
  "gasUsed": "0x..."
}
```

`blockNumber`, `timeStamp`, `logIndex` değerleri hex string formatında gelir; `parseInt(value, 16)` ile number'a dönüştürülür. `topics` ve `data` viem'in `decodeEventLog` fonksiyonuyla doğrudan uyumludur. **Decode mantığı değişmez.**

### 2.3 Rate Limit Yönetimi

Etherscan Free tier: **3 çağrı/saniye, 100.000 çağrı/gün**.

Backfill sayfa döngüsü aralarına 400ms delay yeterlidir (2.5 çağrı/sn → limitin altında). `ETHERSCAN_LOGS_DELAY_MS` env değişkeniyle özelleştirilebilir. Verify-worker proxy çağrıları (getTransaction, getCode) çok nadir; ayrı rate limiting gerektirmez.

### 2.4 Kaldırılacak Import'lar ve Config'ler

Bu çalışmanın sonunda aşağıdaki Alchemy bağımlı import ve fonksiyonlar ilgili dosyalardan silinir:

**`backfill.ts`'den kaldırılacaklar:**
- `getLogs` (viem/actions)
- `getBlock` (viem/actions)
- `getBlockNumber` (viem/actions) — `fetchBlockNumberFromEtherscan` kullanılır
- `http` (viem) — client oluşturma kalkar
- `createPublicClient` (viem) — client oluşturma kalkar
- `getRpcUrl` (config) — backfill için RPC URL artık gerekmez

**`sync-known-contracts.ts`'den kaldırılacaklar:**
- `getLogs` (viem/actions)
- `getBlockNumber` (viem/actions)
- `getBlock` (viem/actions)
- `createPublicClient` (viem) — `getAllArtSense()` için kullanılan client korunur; sadece `getLogs`/`getBlockNumber`/`getBlock` kaldırılır

**`verify-worker.ts`'den kaldırılacaklar:**
- `createPublicClient` (viem)
- `http` (viem)
- `getTransaction` (viem/actions)
- `getRpcUrl` (config)
- `getWorkerChain` (config)

**`config.ts`'den kaldırılacaklar:**
- `getChunkSize()` — `ALCHEMY_GETLOGS_BLOCK_RANGE` env'ini okur, artık kullanılmaz
- `getBlockBatchSize()` — `BACKFILL_BLOCK_BATCH_SIZE` env'ini okur, artık kullanılmaz
- `getBlockDelayMs()` — `BACKFILL_BLOCK_DELAY_MS` env'ini okur, artık kullanılmaz

---

## 3. Adım Adım Uygulama Planı

### ADIM 1 — Yeni Modül: `etherscan-logs-client.ts`

**Dosya:** `apps/worker/src/lib/etherscan-logs-client.ts` (sıfırdan oluşturulur)

`etherscan-client.ts` dosyasına dokunulmaz; verification akışı bozulmamalıdır.

#### 3.1.1 Tip Tanımları

```typescript
import { getExplorerConfig } from "@fragmented-art/contracts";

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Etherscan getLogs API yanıtındaki tek log kaydı */
export interface EtherscanLog {
  address: string;
  topics: string[];
  data: string;
  blockNumber: string;    // hex
  timeStamp: string;      // hex — UNIX saniye
  transactionHash: string;
  logIndex: string;       // hex
  blockHash: string;
  gasPrice: string;
  gasUsed: string;
}

/** fetchLogsFromEtherscan seçenekleri */
export interface FetchLogsOptions {
  /** topic0 filtresi (event signature hash) — opsiyonel */
  topic0?: string;
  /** Sayfa başı kayıt sayısı (maks 1000) — varsayılan 1000 */
  pageSize?: number;
  /** Çağrılar arası bekleme ms */
  delayMs?: number;
  /** Rate limit üzerinde retry sayısı — varsayılan 3 */
  retryCount?: number;
}

/** fetchTransactionFromEtherscan yanıtı */
export interface EtherscanTransaction {
  hash: string;
  input: string;       // calldata hex
  from: string;
  to: string | null;
  blockNumber: string; // hex
}
```

#### 3.1.2 `fetchWithRetry` — İç Yardımcı

```typescript
async function fetchWithRetry(
  url: string,
  maxRetries: number,
  delayMs: number,
): Promise<{ status: string; message: string; result: unknown }> {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    const json = await res.json() as { status: string; message: string; result: unknown };

    // Rate limit → üstel geri çekimle tekrar dene
    if (
      typeof json.result === "string" &&
      (json.result.toLowerCase().includes("rate limit") ||
       json.result.toLowerCase().includes("max rate"))
    ) {
      if (attempt < maxRetries) {
        const backoff = delayMs * Math.pow(2, attempt + 1);
        console.warn(`[etherscan-logs] Rate limit, retry in ${backoff}ms (attempt ${attempt + 1}/${maxRetries})`);
        await delay(backoff);
        continue;
      }
      throw new Error(`[etherscan-logs] Rate limit exhausted after ${maxRetries} retries`);
    }

    return json;
  }
  throw new Error("[etherscan-logs] fetchWithRetry: no attempts left");
}
```

#### 3.1.3 `fetchLogsFromEtherscan`

```typescript
/**
 * Etherscan getLogs API ile belirtilen kontrat adresinin loglarını sayfalayarak çeker.
 * Her sayfada maksimum 1000 kayıt; son sayfaya kadar otomatik devam eder.
 * Yanıtta timeStamp mevcut — eth_getBlock çağrısı gerekmez.
 */
export async function fetchLogsFromEtherscan(
  chainId: number,
  address: string,
  fromBlock: number,
  toBlock: number | "latest",
  options: FetchLogsOptions = {},
): Promise<EtherscanLog[]> {
  const cfg = getExplorerConfig(chainId);
  const apiKey = process.env[cfg.apiKeyEnvVar];
  if (!apiKey) {
    throw new Error(`[etherscan-logs] Missing API key env var: ${cfg.apiKeyEnvVar}`);
  }

  const pageSize = options.pageSize ?? 1000;
  const delayMs = options.delayMs ?? 400;
  const maxRetries = options.retryCount ?? 3;

  const allLogs: EtherscanLog[] = [];
  let page = 1;

  while (true) {
    const url = new URL(cfg.apiUrl);
    url.searchParams.set("module", "logs");
    url.searchParams.set("action", "getLogs");
    url.searchParams.set("address", address);
    url.searchParams.set("fromBlock", String(fromBlock));
    url.searchParams.set("toBlock", String(toBlock));
    url.searchParams.set("page", String(page));
    url.searchParams.set("offset", String(pageSize));
    url.searchParams.set("apikey", apiKey);
    if (options.topic0) url.searchParams.set("topic0", options.topic0);

    const result = await fetchWithRetry(url.toString(), maxRetries, delayMs);

    // "No records found" → sonuç yok, hata değil
    if (result.message === "No records found" || !Array.isArray(result.result)) {
      break;
    }

    const logs = result.result as EtherscanLog[];
    allLogs.push(...logs);

    // Sayfada 1000'den az kayıt → son sayfadayız
    if (logs.length < pageSize) break;

    page++;
    if (delayMs > 0) await delay(delayMs);
  }

  return allLogs;
}
```

#### 3.1.4 `fetchBlockNumberFromEtherscan`

```typescript
/**
 * Etherscan proxy eth_blockNumber ile güncel blok numarasını döner.
 * runBackfill() başında currentBlock belirlemek için kullanılır.
 */
export async function fetchBlockNumberFromEtherscan(
  chainId: number,
): Promise<number> {
  const cfg = getExplorerConfig(chainId);
  const apiKey = process.env[cfg.apiKeyEnvVar];
  if (!apiKey) {
    throw new Error(`[etherscan-logs] Missing API key env var: ${cfg.apiKeyEnvVar}`);
  }

  const url = new URL(cfg.apiUrl);
  url.searchParams.set("module", "proxy");
  url.searchParams.set("action", "eth_blockNumber");
  url.searchParams.set("apikey", apiKey);

  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(10_000) });
  const json = await res.json() as { result: string };

  if (!json.result) {
    throw new Error("[etherscan-logs] fetchBlockNumberFromEtherscan: empty result");
  }
  return parseInt(json.result, 16);
}
```

#### 3.1.5 `fetchTransactionFromEtherscan`

```typescript
/**
 * Etherscan proxy eth_getTransactionByHash ile tx bilgisini döner.
 * verify-worker'da decodeConstructorArgsFromTx için kullanılır.
 * tx bulunamazsa veya hata oluşursa null döner.
 */
export async function fetchTransactionFromEtherscan(
  chainId: number,
  txHash: string,
): Promise<EtherscanTransaction | null> {
  const cfg = getExplorerConfig(chainId);
  const apiKey = process.env[cfg.apiKeyEnvVar];
  if (!apiKey) {
    throw new Error(`[etherscan-logs] Missing API key env var: ${cfg.apiKeyEnvVar}`);
  }

  const url = new URL(cfg.apiUrl);
  url.searchParams.set("module", "proxy");
  url.searchParams.set("action", "eth_getTransactionByHash");
  url.searchParams.set("txhash", txHash);
  url.searchParams.set("apikey", apiKey);

  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(15_000) });
  const json = await res.json() as { result: EtherscanTransaction | null };
  return json.result ?? null;
}
```

#### 3.1.6 `fetchCodeFromEtherscan`

```typescript
/**
 * Etherscan proxy eth_getCode ile deployed bytecode döner.
 * verify-worker'da verifyBytecodeHash için kullanılır.
 * Kontrat deploy edilmemişse veya boş ise null döner.
 */
export async function fetchCodeFromEtherscan(
  chainId: number,
  address: string,
): Promise<string | null> {
  const cfg = getExplorerConfig(chainId);
  const apiKey = process.env[cfg.apiKeyEnvVar];
  if (!apiKey) {
    throw new Error(`[etherscan-logs] Missing API key env var: ${cfg.apiKeyEnvVar}`);
  }

  const url = new URL(cfg.apiUrl);
  url.searchParams.set("module", "proxy");
  url.searchParams.set("action", "eth_getCode");
  url.searchParams.set("address", address);
  url.searchParams.set("tag", "latest");
  url.searchParams.set("apikey", apiKey);

  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(10_000) });
  const json = await res.json() as { result: string };

  if (!json.result || json.result === "0x") return null;
  return json.result;
}
```

---

### ADIM 2 — `config.ts` Güncellemesi

**Dosya:** `apps/worker/src/lib/config.ts`

**Kaldırılacak fonksiyonlar** (Alchemy blok tarama parametreleri — artık kullanılmaz):

```typescript
// SİLİNECEK — Etherscan blok aralığı taraması yapmaz
export function getChunkSize(): number { ... }          // ALCHEMY_GETLOGS_BLOCK_RANGE
export function getBlockBatchSize(): number { ... }     // BACKFILL_BLOCK_BATCH_SIZE
export function getBlockDelayMs(): number { ... }       // BACKFILL_BLOCK_DELAY_MS
```

**Korunacak fonksiyonlar** (hâlâ gerekli):

```typescript
// KALIR — chunk delay artık Etherscan sayfa delay'i olarak yeniden kullanılır
export function getChunkDelayMs(): number { ... }       // BACKFILL_CHUNK_DELAY_MS → ETHERSCAN_LOGS_DELAY_MS ile çakışma olmaması için ismi değişebilir (opsiyonel)
export function getEntityDelayMs(): number { ... }      // BACKFILL_ENTITY_DELAY_MS — entity'ler arası bekleme kalır
export function getRetryCount(): number { ... }         // BACKFILL_RETRY_COUNT — Etherscan retry'ı için de kullanılabilir
export function getRetryInitialMs(): number { ... }     // BACKFILL_RETRY_INITIAL_MS
export function getDeploymentBlock(): number { ... }    // CONTRACT_DEPLOYMENT_BLOCK
export function getBackfillAlertStaleThresholdHours(): number { ... }
// getRpcUrl() — backfill'de artık kullanılmaz ama webhook.ts, factory-webhook-handler.ts ve sync-known-contracts.ts (getAllArtSense) için kalır
```

**Eklenecek fonksiyon:**

```typescript
/**
 * Etherscan getLogs sayfa istekleri arası bekleme (ms).
 * Free tier 3 çağrı/sn → 400ms güvenli marj. PAYG: 150-200ms.
 * Varsayılan: 400ms
 */
export function getEtherscanLogsDelayMs(): number {
  const raw = process.env.ETHERSCAN_LOGS_DELAY_MS;
  if (raw != null && raw !== "") {
    const n = parseInt(raw, 10);
    if (!Number.isNaN(n) && n >= 0) return n;
  }
  return 400;
}
```

---

### ADIM 3 — `backfill.ts` Yeniden Yazımı

**Dosya:** `apps/worker/src/lib/backfill.ts`

Eski Alchemy tabanlı `fetchEventsForEntity` fonksiyonu **tamamen kaldırılır** ve yerine Etherscan tabanlı implementasyon yazılır. `processAndPersistChunk`, `runBackfill` döngüsü, alert/lock/SSE mantığı korunur.

#### 3.3.1 Güncel Import Bloğu

```typescript
// KALACAK import'lar:
import { decodeEventLog, type Abi } from "viem";
import { ArtSenseV3ABI, getArtSenseFactoryABI } from "@fragmented-art/contracts";
import {
  addBatchEvents, setLastBackfillBlock, getLastBackfillBlock,
  getKnownContracts, getKnownContract, getKnownContractsList,
  addKnownContract, enqueueVerifyJob, getSystemStatus,
  setBackfillError, clearBackfillError,
  type ParsedEvent, type EventType,
} from "@fragmented-art/db";
import { computeGroups } from "@fragmented-art/event-grouping";
import {
  getChunkDelayMs, getEntityDelayMs, getRetryCount, getRetryInitialMs,
  getBackfillAlertStaleThresholdHours, getDeploymentBlock,
  getFactoryAddress, getWorkerChain, getWorkerNetwork,
  getEtherscanLogsDelayMs,   // ← YENİ
} from "./config.js";
import {
  fetchLogsFromEtherscan,           // ← YENİ
  fetchBlockNumberFromEtherscan,    // ← YENİ
  type EtherscanLog,                // ← YENİ
} from "./etherscan-logs-client.js"; // ← YENİ
import { updateCustomWebhookVariable, getCustomWebhookVariableName } from "./alchemy-notify-api.js";
import { emitNewEvents } from "./sse-emitter.js";
import { checkEventAlert } from "./event-alerts.js";
import { createAlert } from "./alert.js";

// KALDIRILAN import'lar (artık yok):
// import { createPublicClient, http } from "viem";
// import { getLogs, getBlock, getBlockNumber } from "viem/actions";
// import { getRpcUrl, getChunkSize, getBlockBatchSize, getBlockDelayMs } from "./config.js";
```

#### 3.3.2 `fetchEventsForEntity` — Yeni Implementasyon

Eski fonksiyonun tamamı silinir. Yerine:

```typescript
/**
 * Tek kontrat veya Factory için Etherscan getLogs + decode.
 * Factory: sadece ArtSenseCreated. ArtSense: tüm event'ler (Approval hariç).
 * timestamp Etherscan log'undan doğrudan gelir — eth_getBlock çağrısı yapılmaz.
 */
export async function fetchEventsForEntity(
  address: `0x${string}`,
  fromBlock: number,
  toBlock: number,
  isFactory: boolean,
): Promise<FetchEventsForEntityResult> {
  const knownAddressSet = new Set((await getKnownContracts()).map((a) => a.toLowerCase()));
  const factoryABI = getArtSenseFactoryABI(getWorkerNetwork());
  const artsenseABI = ArtSenseV3ABI;
  const chainId = getWorkerChain().id;
  const delayMs = getEtherscanLogsDelayMs();

  // Factory için topic0 filtresi: yalnızca ArtSenseCreated event'leri
  // getEventSelector("ArtSenseCreated(address,address,string,string)") ile hesaplanır
  const ARTSENSE_CREATED_TOPIC = "0x..."; // ← implementasyon sırasında hesaplanıp sabit yazılacak

  const logs: EtherscanLog[] = await fetchLogsFromEtherscan(
    chainId,
    address,
    fromBlock,
    toBlock,
    {
      topic0: isFactory ? ARTSENSE_CREATED_TOPIC : undefined,
      delayMs,
    },
  );

  const parsed: ParsedEvent[] = [];
  const recoveredFromFactory: Array<{ address: string; blockNumber: number }> = [];

  for (const log of logs) {
    const blockNum = parseInt(log.blockNumber, 16);
    const blockTimestamp = parseInt(log.timeStamp, 16); // UNIX saniye — eth_getBlock YOK
    const txHash = log.transactionHash.toLowerCase();
    const logIndex = parseInt(log.logIndex, 16);
    const topics = log.topics as [`0x${string}`, ...`0x${string}`[]];

    if (isFactory && factoryABI) {
      try {
        const decoded = decodeEventLog({
          abi: factoryABI as Abi,
          data: log.data as `0x${string}`,
          topics,
        });
        if (decoded.eventName !== "ArtSenseCreated") continue;

        const args = decoded.args as {
          artsense?: string; deployer?: string; name?: string; symbol?: string;
        };
        const newAddress = (args.artsense ?? "").toLowerCase();
        if (!newAddress) continue;

        if (!knownAddressSet.has(newAddress)) {
          await addKnownContract(newAddress, {
            createdAt: blockNum * 1000,
            createdAtBlock: blockNum,
            creator: args.deployer,
            name: args.name,
            symbol: args.symbol,
          });
          try {
            await updateCustomWebhookVariable(getCustomWebhookVariableName(), { add: [newAddress] });
          } catch (e) {
            console.warn("[backfill] Webhook variable update failed:", newAddress, e);
          }
          knownAddressSet.add(newAddress);
          recoveredFromFactory.push({ address: newAddress, blockNumber: blockNum });

          enqueueVerifyJob({
            chainId,
            artSenseAddress: newAddress,
            artSenseTemplate: "ArtSenseV3",
            txHash,
          }).catch((e: unknown) => {
            console.warn("[backfill] enqueueVerifyJob failed:", newAddress, e);
          });
        }

        parsed.push({
          id: `${txHash}-${logIndex}`,
          type: "ArtSenseCreated",
          contractAddress: log.address,
          transactionHash: txHash as `0x${string}`,
          blockNumber: blockNum,
          blockTimestamp,
          logIndex,
          args: {
            newContractAddress: newAddress,
            deployer: (args.deployer ?? "").toLowerCase(),
            name: args.name ?? "",
            symbol: args.symbol ?? "",
          },
        });
      } catch { /* decode hatası — skip */ }
      continue;
    }

    // ArtSense kontrat event'leri
    try {
      const decoded = decodeEventLog({
        abi: artsenseABI as Abi,
        data: log.data as `0x${string}`,
        topics,
      });
      if (!decoded.eventName || decoded.eventName === "Approval") continue;

      let args: Record<string, unknown> = {};
      if (decoded.args && typeof decoded.args === "object" && !Array.isArray(decoded.args)) {
        const rawArgs = decoded.args as Record<string, unknown>;
        args = Object.fromEntries(
          Object.entries(rawArgs).map(([key, val]) => [
            key,
            typeof val === "bigint" ? val.toString() : val,
          ]),
        );
      }

      parsed.push({
        id: `${txHash}-${logIndex}`,
        type: decoded.eventName as EventType,
        contractAddress: log.address,
        transactionHash: txHash as `0x${string}`,
        blockNumber: blockNum,
        blockTimestamp,   // Etherscan log'dan — eth_getBlock yok
        logIndex,
        args,
      });
    } catch { /* decode hatası — skip */ }
  }

  parsed.sort((a, b) => a.blockNumber - b.blockNumber || a.logIndex - b.logIndex);
  return { events: parsed, recoveredFromFactory };
}
```

> **`ARTSENSE_CREATED_TOPIC` notu:** `viem`'in `getEventSelector` fonksiyonu ile hesaplanır:
> ```typescript
> import { getEventSelector } from "viem";
> const ARTSENSE_CREATED_TOPIC = getEventSelector("ArtSenseCreated(address,address,string,string)");
> ```
> Sonuç `0x...` şeklinde sabit olarak dosyaya yazılır. Event signature değişmediği sürece tekrar hesaplamaya gerek yoktur.

#### 3.3.3 `processAndPersistChunk` İmza Değişikliği

Eski imzada `client: ReturnType<typeof createPublicClient>` parametresi vardı; Etherscan'da client gerekmez. İmza güncellenir:

```typescript
// ÖNCE:
export async function processAndPersistChunk(
  client: ReturnType<typeof createPublicClient>,
  entityAddress: string,
  fromBlock: number,
  toBlock: number,
  isFactory: boolean,
  chunkOptions?: ProcessAndPersistChunkOptions,
): Promise<{ added: number; recovered: number }>

// SONRA:
export async function processAndPersistChunk(
  entityAddress: string,
  fromBlock: number,
  toBlock: number,
  isFactory: boolean,
  chunkOptions?: ProcessAndPersistChunkOptions,
): Promise<{ added: number; recovered: number }>
```

`processAndPersistChunk` içindeki `fetchEventsForEntity` çağrısı da `client` olmadan güncellenir. `runBackfill` içindeki tüm `processAndPersistChunk` çağrılarından `client` parametresi kaldırılır.

#### 3.3.4 `runBackfill` — `getBlockNumber` Değişikliği

`createPublicClient` oluşturma kaldırılır. `getBlockNumber` yerine `fetchBlockNumberFromEtherscan` kullanılır:

```typescript
// KALDIRILAN:
const client = createPublicClient({ chain: getWorkerChain(), transport: http(getRpcUrl()) });
const currentBlock = Number(await getBlockNumber(client));

// YERİNE:
const currentBlock = await fetchBlockNumberFromEtherscan(getWorkerChain().id);
```

---

### ADIM 4 — `sync-known-contracts.ts` Yeniden Yazımı

**Dosya:** `apps/worker/src/lib/sync-known-contracts.ts`

`getAllArtSense()` readContract çağrısı için `createPublicClient` **korunur** — bu eth_call'dır, Etherscan ile yapılamaz. Yalnızca Factory log tarama bölümü değiştirilir.

#### 3.4.1 Güncel Import Bloğu

```typescript
// KALACAK import'lar:
import { createPublicClient, http } from "viem";
import { decodeEventLog, type Abi } from "viem";
import { getArtSenseFactoryABI, type HexAddress } from "@fragmented-art/contracts";
import { addKnownContract, addEvent, getKnownContracts } from "@fragmented-art/db";
import type { ParsedEvent } from "@fragmented-art/db";
import { getDeploymentBlock, getFactoryAddress, getRpcUrl, getWorkerChain, getWorkerNetwork, getEtherscanLogsDelayMs } from "./config.js"; // ← getEtherscanLogsDelayMs EKLENİR
import { updateCustomWebhookVariable, getCustomWebhookVariableName } from "./alchemy-notify-api.js";
import { runBackfill } from "./backfill.js";
import { acquireBackfillLock, releaseBackfillLock } from "./backfill-lock.js";
import { emitNewEvents } from "./sse-emitter.js";
import {
  fetchLogsFromEtherscan,
  fetchBlockNumberFromEtherscan,
  type EtherscanLog,
} from "./etherscan-logs-client.js"; // ← YENİ

// KALDIRILAN import'lar (artık yok):
// import { getLogs, getBlockNumber, getBlock } from "viem/actions";
// getLogsChunkSize() ve getChunkDelayMs() çağrıları da kaldırılır
```

#### 3.4.2 Recovery Bölümü — Eski Chunk Döngüsü Silinir

Eski bölüm (satır 93–138 civarı):

```typescript
// SİLİNECEK — TAMAMEN KALDIRILIR:
const chunkSize = getLogsChunkSize();
const chunkDelayMs = getChunkDelayMs();
const allLogs: Awaited<ReturnType<typeof getLogs>> = [];
for (let start = fromBlock; start <= toBlock; start += chunkSize) {
  const end = Math.min(start + chunkSize - 1, toBlock);
  const chunkLogs = await getLogs(client, {
    address: factoryAddress,
    fromBlock: BigInt(start),
    toBlock: BigInt(end),
  });
  allLogs.push(...chunkLogs);
  if (chunkDelayMs > 0 && end < toBlock) await delay(chunkDelayMs);
}
```

Yerine geçecek kod:

```typescript
// YENİ — tek Etherscan çağrısı (paginated):
const allLogs: EtherscanLog[] = await fetchLogsFromEtherscan(
  getWorkerChain().id,
  factoryAddress,
  fromBlock,
  toBlock,
  { delayMs: getEtherscanLogsDelayMs() },
);
```

#### 3.4.3 `toBlock` Belirleme — `getBlockNumber` Değişikliği

```typescript
// KALDIRILAN:
const toBlock = Number(await getBlockNumber(client));

// YERİNE:
const toBlock = await fetchBlockNumberFromEtherscan(getWorkerChain().id);
```

#### 3.4.4 Log Decode Bölümünde Alan Erişimi

Etherscan loglarında tüm sayısal alanlar hex string; eski kod `log.blockNumber` değerini BigInt olarak okuyordu. Decode döngüsünde:

```typescript
// ÖNCE (Alchemy):
blockNumber: Number(log.blockNumber),
transactionHash: (log.transactionHash ?? "").toLowerCase(),
logIndex: log.logIndex ?? 0,

// SONRA (Etherscan):
blockNumber: parseInt(log.blockNumber, 16),
transactionHash: log.transactionHash.toLowerCase(),
logIndex: parseInt(log.logIndex, 16),
```

`creationInfoByAddress` Map'ine `blockTimestamp` alanı eklenir ve Etherscan log'undan doldurulur:

```typescript
creationInfoByAddress.set(addr, {
  blockNumber: parseInt(log.blockNumber, 16),
  blockTimestamp: parseInt(log.timeStamp, 16),  // ← YENİ, getBlock kaldırıldı
  transactionHash: log.transactionHash.toLowerCase(),
  logIndex: parseInt(log.logIndex, 16),
  deployer: (args.deployer ?? "").toLowerCase(),
  name: args.name ?? "",
  symbol: args.symbol ?? "",
});
```

#### 3.4.5 `getBlock` Çağrısının Kaldırılması

Eski kod (satır 153–159):

```typescript
// SİLİNECEK:
let blockTimestampSec = info.blockNumber;
try {
  const block = await getBlock(client, { blockNumber: BigInt(info.blockNumber) });
  blockTimestampSec = Number(block.timestamp ?? info.blockNumber);
} catch { }
```

Yerine:

```typescript
// YENİ — Map'e zaten kaydettik:
const blockTimestampSec = info.blockTimestamp; // Etherscan log'undan geldi
```

#### 3.4.6 `getLogsChunkSize` Fonksiyonu

`sync-known-contracts.ts` içindeki yerel `getLogsChunkSize()` fonksiyonu artık kullanılmaz; **silinir**.

---

### ADIM 5 — `verify-worker.ts` Güncellemesi

**Dosya:** `apps/worker/src/lib/verify-worker.ts`

Job akışı, retry/backoff, Etherscan verification akışı **değişmez**. Yalnızca iki iç fonksiyon güncellenir.

#### 3.5.1 Güncel Import Bloğu

```typescript
// KALACAK import'lar:
import { encodeAbiParameters, keccak256 } from "viem";
import { decodeFunctionData, type Abi } from "viem";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve, dirname } from "node:path";
import { ... } from "@fragmented-art/db";
import { getArtSenseFactoryABI, getExplorerBaseUrl } from "@fragmented-art/contracts";
import { submitVerification, checkVerificationStatus, isAlreadyVerified } from "./etherscan-client.js";
import { createAlert } from "./alert.js";
import { getWorkerNetwork } from "./config.js";  // ← getWorkerChain, getRpcUrl KALDIRILIYOR
import {
  fetchTransactionFromEtherscan,  // ← YENİ
  fetchCodeFromEtherscan,         // ← YENİ
} from "./etherscan-logs-client.js";

// KALDIRILAN import'lar:
// import { createPublicClient, http } from "viem";
// import { getTransaction } from "viem/actions";
// import { getRpcUrl, getWorkerChain } from "./config.js";
```

#### 3.5.2 `decodeConstructorArgsFromTx` — Alchemy → Etherscan Proxy

Eski fonksiyon içindeki `createPublicClient` + `getTransaction` bloğu silinir:

```typescript
// SİLİNECEK:
const rpcUrl = getRpcUrl();
const client = createPublicClient({ chain: getWorkerChain(), transport: http(rpcUrl) });
const tx = await getTransaction(client, { hash: txHash as `0x${string}` });

// YERİNE:
const tx = await fetchTransactionFromEtherscan(chainId, txHash);
```

Tam yeni implementasyon:

```typescript
async function decodeConstructorArgsFromTx(
  txHash: string,
  chainId: number,
): Promise<RawArgs | null> {
  const factoryABI = getArtSenseFactoryABI(getWorkerNetwork());
  if (!factoryABI) {
    console.warn("[verify-worker] Factory ABI not available; cannot decode tx");
    return null;
  }

  try {
    const tx = await fetchTransactionFromEtherscan(chainId, txHash);
    if (!tx?.input) return null;

    const decoded = decodeFunctionData({
      abi: factoryABI as Abi,
      data: tx.input as `0x${string}`,
    });

    const initParams = (decoded.args as unknown[])[0] as Record<string, unknown>;
    if (!initParams) return null;

    const raw: RawArgs = {};
    for (const [k, v] of Object.entries(initParams)) {
      raw[k] = typeof v === "bigint" ? v.toString() : v;
    }
    return raw;
  } catch (err) {
    console.warn("[verify-worker] decodeConstructorArgsFromTx failed:", err instanceof Error ? err.message : err);
    return null;
  }
}
```

#### 3.5.3 `verifyBytecodeHash` — Alchemy → Etherscan Proxy

Eski fonksiyon içindeki `createPublicClient` + `client.getCode` bloğu silinir:

```typescript
// SİLİNECEK:
const rpcUrl = getRpcUrl();
const client = createPublicClient({ chain: getWorkerChain(), transport: http(rpcUrl) });
const code = await client.getCode({ address: artSenseAddress as `0x${string}` });

// YERİNE:
const code = await fetchCodeFromEtherscan(chainId, artSenseAddress);
```

Tam yeni implementasyon:

```typescript
async function verifyBytecodeHash(
  artSenseAddress: string,
  expectedHash: string,
  chainId: number,
): Promise<boolean> {
  try {
    const code = await fetchCodeFromEtherscan(chainId, artSenseAddress);
    if (!code || code === "0x") return false;

    const actualHash = keccak256(code as `0x${string}`);
    if (actualHash !== expectedHash) {
      console.warn(
        `[verify-worker] Bytecode mismatch for ${artSenseAddress}: expected ${expectedHash}, got ${actualHash}`,
      );
      return false;
    }
    return true;
  } catch (err) {
    console.warn("[verify-worker] verifyBytecodeHash failed:", err instanceof Error ? err.message : err);
    return false;
  }
}
```

---

### ADIM 6 — Env Değişkenleri

**Worker env dosyaları:** `apps/worker/.env.local`, `infra/.env`, `apps/worker/.env.example`

**Eklenecek:**

```env
# Etherscan getLogs sayfa istekleri arası bekleme ms
# Free tier 3 çağrı/sn → 400ms güvenli marj.
# PAYG veya Lite+ planlarda 150-200ms kullanılabilir.
ETHERSCAN_LOGS_DELAY_MS=400
```

**Zaten mevcut (değişmez):**

```env
# Verify-worker ve artık backfill/sync için de kullanılır
ETHERSCAN_SEPOLIA_API_KEY=your_key_here
```

**Kullanılmaz hale gelen env değişkenleri** (silinebilir veya `.env.example`'da deprecated olarak işaretlenir):

```env
# ARTIK KULLANILMIYOR — Alchemy getLogs chunk taraması kaldırıldı
# ALCHEMY_GETLOGS_BLOCK_RANGE=10
# BACKFILL_BLOCK_BATCH_SIZE=5
# BACKFILL_BLOCK_DELAY_MS=120
```

---

## 4. Dosya Değişiklik Özeti

| Dosya | İşlem | Detay |
|-------|-------|-------|
| `apps/worker/src/lib/etherscan-logs-client.ts` | **OLUŞTUR** | 4 yeni export fonksiyon + iç yardımcılar, ~200 satır |
| `apps/worker/src/lib/config.ts` | **GÜNCELLE** | `getEtherscanLogsDelayMs()` ekle; `getChunkSize()`, `getBlockBatchSize()`, `getBlockDelayMs()` kaldır |
| `apps/worker/src/lib/backfill.ts` | **YENİDEN YAZ** | `fetchEventsForEntity` Etherscan'a taşındı; `client` parametresi kaldırıldı; `getLogs`, `getBlock`, `getBlockNumber`, `createPublicClient`, `http`, `getRpcUrl` import'ları silindi |
| `apps/worker/src/lib/sync-known-contracts.ts` | **GÜNCELLE** | Recovery: chunk döngüsü + `getBlock` kaldırıldı, `fetchLogsFromEtherscan` + `fetchBlockNumberFromEtherscan` kullanılıyor; yerel `getLogsChunkSize()` silindi |
| `apps/worker/src/lib/verify-worker.ts` | **GÜNCELLE** | `decodeConstructorArgsFromTx` + `verifyBytecodeHash` Etherscan proxy'ye taşındı; `createPublicClient`, `http`, `getTransaction`, `getRpcUrl`, `getWorkerChain` import'ları silindi |
| `apps/worker/.env.local` | **GÜNCELLE** | `ETHERSCAN_LOGS_DELAY_MS=400` ekle; artık kullanılmayan env'ler kaldır |
| `infra/.env` | **GÜNCELLE** | Aynı değişiklikler |
| `apps/worker/.env.example` | **GÜNCELLE** | Yeni değişken belgelenmeli; kullanılmayanlar deprecated işaretlenmeli |

**Kesinlikle dokunulmayan dosyalar:**

`etherscan-client.ts`, `alchemy-notify-api.ts`, `factory-webhook-handler.ts`, `webhook.ts`, `backfill-lock.ts`, `server.ts`, `index.ts`, `alert.ts`, `event-alerts.ts`, `safe-tx-service.ts`, `packages/contracts/` içindeki tüm dosyalar, Dashboard dosyalarının tamamı.

---

## 5. Uygulama Sırası

Adımlar arasında dependency zinciri var; sırayla uygulanmalı:

```
ADIM 1           ADIM 2           ADIM 3           ADIM 4           ADIM 5           ADIM 6
Yeni modül   →   config.ts    →   backfill.ts   →  sync-known   →   verify-      →   Env
oluştur          güncelle         yeniden yaz      contracts.ts     worker.ts        değişkenler
                                                   güncelle         güncelle
```

Her adımın tamamlanmasının ardından TypeScript derleme kontrolü (`tsc --noEmit`) yapılması önerilir.

---

## 6. Test Planı

### 6.1 Birim Test: `etherscan-logs-client.ts`

```
□ fetchLogsFromEtherscan — boş sonuç ("No records found") → [] döner, exception yok
□ fetchLogsFromEtherscan — tam 1000 kayıt sayfası → page++ ile ikinci sayfa istenir
□ fetchLogsFromEtherscan — son sayfada 1000'den az kayıt → döngü durur
□ fetchLogsFromEtherscan — rate limit yanıtı → exponential backoff, maxRetries sonrası throw
□ fetchLogsFromEtherscan — topic0 filtresi ile URL'de topic0 parametresi var
□ fetchBlockNumberFromEtherscan — hex "0xb1770e" → doğru integer döner
□ fetchBlockNumberFromEtherscan — boş result → throw atar
□ fetchTransactionFromEtherscan — null result → null döner
□ fetchTransactionFromEtherscan — geçerli tx → input hex alanı mevcut
□ fetchCodeFromEtherscan — "0x" result → null döner
□ fetchCodeFromEtherscan — geçerli bytecode → "0x608060..." döner
```

### 6.2 Entegrasyon Testi: Backfill

```
□ runBackfill() başarıyla çalışır — Etherscan'dan log çekilir, decode edilir, DB'ye yazılır
□ Factory recovery: DB'de olmayan KnownContract Etherscan'dan bulunur, eklenir, webhook variable güncellenir
□ Sayfa dönümü: 1000+ event'li kontrat için tüm sayfalar okunur, tek event kaçmaz
□ Timestamp doğruluğu: Etherscan timeStamp değeri doğru UNIX saniyesidir
□ Event ID idempotency: aynı log için oluşturulan id `txHash-logIndex` tutarlı
□ Backfill lock mekanizması çalışır — concurrent run önlenir
□ Alert sistemi çalışır — backfill_summary, backfill_error alertleri oluşur
□ SSE emit çalışır — emitNewEvents yeni event'leri iletir
□ processAndPersistChunk client parametresi olmadan çalışır
```

### 6.3 Entegrasyon Testi: Verify Worker

```
□ decodeConstructorArgsFromTx Etherscan proxy'den tx.input okur ve doğru decode eder
□ verifyBytecodeHash Etherscan proxy'den bytecode okur, keccak256 eşleşmesini kontrol eder
□ verify-worker.ts'de createPublicClient, getTransaction, http import'u kalmamış
```

### 6.4 Regresyon Kontrolü

```
□ Factory webhook (gerçek zamanlı) etkilenmedi — addKnownContract + webhook variable update çalışır
□ ArtSense event webhook — fromAddress enrichment (webhook.ts getTransaction) çalışır
□ factory-webhook-handler getBlock — realtime timestamp doğru alınıyor
□ sync-known-contracts getAllArtSense() readContract — viem client üzerinden çalışıyor
□ Dashboard readContract hook'larının tamamı çalışıyor
□ Safe execution flow değişmedi
□ TypeScript derleme hatası yok (tsc --noEmit)
```

---

## 7. Rate Limit Hesabı — Güvenlik Marjı

**Senaryo:** 10 kontrat, her birinde 5.000 event, tam backfill

```
fetchBlockNumberFromEtherscan:   1 istek
getLogs sayfaları: 10 kontrat × ceil(5.000/1.000) = 50 istek
Toplam: 51 istek

Free tier günlük limit: 100,000
Kullanım: %0.05

Süre (400ms delay): 50 × 400ms = 20 saniye
```

**Senaryo:** 10 kontrat, her birinde 50.000 event (yüksek hacimli)

```
getLogs sayfaları: 10 × 50 sayfa = 500 istek
Günlük limit kullanımı: %0.5
Süre: 500 × 400ms = 3.3 dakika
```

**Verify-worker (aylık):** isAlreadyVerified + verifysourcecode + checkverifystatus + getTransaction + getCode = ~5 çağrı/kontrat. 100 kontrat için 500 çağrı/ay → günlük limitin %0.5'i.

Her iki yük birlikte değerlendirildiğinde Free tier günlük 100.000 çağrı limitine ulaşmak pratikte imkânsızdır.

---

## 8. Referanslar

- Önceki analiz: bu konuşmada oluşturulan `sync-known-contracts`, backfill ve Etherscan API karşılaştırma raporları
- `packages/contracts/src/explorer.ts` — `EXPLORER_CONFIG`, `getExplorerConfig()`
- `apps/worker/src/lib/etherscan-client.ts` — mevcut verify Etherscan entegrasyonu (referans implementasyon)
- [Etherscan API Docs — getLogs](https://docs.etherscan.io/api-reference/endpoint/getlogs)
- [Etherscan Rate Limits](https://docs.etherscan.io/resources/rate-limits) — Free: 3 çağrı/sn, 100k/gün
