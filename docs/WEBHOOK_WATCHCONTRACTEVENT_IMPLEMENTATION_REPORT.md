# Webhook + watchContractEvent Implementasyon Raporu

Bu rapor, mevcut Subgraph tabanlı event akışından **Webhook + watchContractEvent** mimarisine geçiş için gerekli analiz ve adımları içerir. Kod değişikliği yapılmamıştır; sadece planlama ve analiz sunulmaktadır.

---

## 1. Mevcut Mimari Özeti

### 1.1 Event Kaynakları (Şu An)

| Kaynak | Dosya | Amaç | Sorun |
|--------|-------|------|-------|
| **Subgraph Poller** | `subgraph-poller.ts`, `graphql-client.ts` | Ana event kaynağı (tüm kontratlar) | Rate limit (429), polling |
| **Alchemy Webhook** | `webhook.ts`, `routes/webhook.ts` | Real-time push | Sadece tek kontrat (`getContractAddress()`) |
| **Gap Backfill** | `gap-backfill.ts` | Eksik event'leri doldurur | Tek kontrat (`getContractAddress()`) |
| **Historical Events** | `historical-events.ts` | getLogs ile geçmiş event | Tek kontrat, backfill-incremental API |

### 1.2 Adres Kaynağı

- **`getContractAddress()`** → `LatestDeployment.json` → Tek ArtSenseV3 adresi
- **`getKnownContracts()`** → `packages/db` → KnownContract tablosu (Factory + sync'ten)
- **`syncKnownContractsFromFactory()`** → Başlangıçta `getAllArtSense()` ile DB'yi doldurur

### 1.3 Bağımlılık Grafi

```
index.ts
├── startServer()           → webhook, events, alerts, health
├── syncKnownContractsFromFactory()
├── performGapBackfill()     → historical-events (getContractAddress)
├── SubgraphPoller           → graphql-client (SUBGRAPH_URL)
└── tick() (POLL_INTERVAL_MS)

webhook.ts
├── getContractAddress()     → LatestDeployment.json (TEK ADRES)
├── parseAlchemyWebhook()    → logAddress === contractAddress filtresi
└── addBatchFromBackfill()

gap-backfill.ts
├── getLastBlockNumber()     → DB Event tablosu
├── fetchHistoricalEvents()  → historical-events (getContractAddress)
└── addBatchFromBackfill()

historical-events.ts
├── getContractAddress()     → TEK ADRES
├── getLogs({ address })     → tek adres
└── decodeEventLog(ArtSenseV3ABI)
```

---

## 2. Hedef Mimari: Webhook + watchContractEvent

### 2.1 Yeni Akış

```
┌─────────────────────────────────────────────────────────────────────────────┐
│  YENİ KONTRAT KEŞFİ (nadir)                                                 │
│  Alchemy Webhook: Factory adresi → ArtSenseCreated event                    │
│  → parse new address → addKnownContract()                                   │
│  → (opsiyonel) Alchemy API: update-webhook-addresses (yeni adresi ekle)     │
│  → ArtSense watcher'ı yeniden başlat (yeni adres listesiyle)                │
└─────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────┐
│  ART SENSE EVENT'LERİ (sık)                                                 │
│  viem watchContractEvent: address: [getKnownContracts()]                     │
│  → onLogs: decode → addBatchFromBackfill → emitNewEvents → checkEventAlert │
└─────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────┐
│  GAP BACKFILL (yedek)                                                       │
│  Webhook/watchContractEvent kaçırırsa veya downtime sonrası                 │
│  → getLogs(address: [Factory, ...getKnownContracts()])                      │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 2.2 Kaldırılacak Bileşenler

- `SubgraphPoller` ve başlatma kodu
- `graphql-client.ts` (SubgraphClient)
- `SUBGRAPH_URL`, `SUBGRAPH_POLL_INTERVAL_MS`, `SUBGRAPH_BATCH_SIZE` env kullanımı

### 2.3 Değiştirilecek Bileşenler

- `webhook.ts` → Multi-address, ArtSenseCreated desteği
- `config.ts` / `get-contract-address.ts` → Multi-address mantığı
- `historical-events.ts` → `address: Address[]` veya getKnownContracts
- `gap-backfill.ts` → Multi-address fetchHistoricalEvents
- `index.ts` → SubgraphPoller kaldır, RpcEventWatcher ekle

### 2.4 Yeni Bileşenler

- `rpc-event-watcher.ts` (veya `watch-contract-events.ts`) → watchContractEvent mantığı
- `alchemy-webhook-api.ts` (opsiyonel) → update-webhook-addresses çağrısı

---

## 3. Detaylı Değişiklik Planı

### 3.1 Adım 1: Alchemy Webhook Yapılandırması (Manuel)

**Konum:** Alchemy Dashboard → Notify → Webhooks

**Yapılacaklar:**
1. **Address Activity** veya **Custom GraphQL** webhook oluştur
2. **Adresler:** Factory adresi (başlangıçta). ArtSense adresleri webhook'a eklenmeyecek; event'ler watchContractEvent ile alınacak.
3. **Webhook URL:** `https://<worker-public-url>/api/webhook` (ngrok veya production URL)
4. **Filter (Custom GraphQL kullanılırsa):**
   - `addresses: [FACTORY_ADDRESS]`
   - `topics: [ArtSenseCreated event signature]` (keccak256 hash)

**Not:** Sadece Factory için webhook yeterli. ArtSense event'leri watchContractEvent ile gelecek.

**Alternatif:** Address Activity webhook ile Factory adresini ekleyin. Block bazlı tüm aktivite gelir; `ArtSenseCreated` log'unu parse edersiniz.

---

### 3.2 Adım 2: Webhook Handler Değişiklikleri

**Dosya:** `apps/worker/src/lib/webhook.ts`

| Değişiklik | Açıklama |
|------------|----------|
| **ArtSenseCreated desteği** | Payload'da Factory adresinden gelen log'ları tespit et. `decodeEventLog` ile ArtSenseFactory ABI kullanarak `artsense` parametresini parse et. |
| **Multi-address filtre** | `getContractAddress()` yerine `[Factory, ...getKnownContracts()]` kullan. Gelen log'un `address`'i bu listede varsa işle. |
| **Yeni kontrat işleme** | ArtSenseCreated görüldüğünde: `addKnownContract(newAddress, {...})` çağır. Opsiyonel: Alchemy `update-webhook-addresses` ile yeni adresi webhook'a ekle (ArtSense event'leri de webhook'tan gelsin isterseniz). |
| **Kontrat keşfi** | Bilinmeyen bir adresten event gelirse (KnownContract'ta yoksa) ve ArtSenseV3 ABI ile decode edilebiliyorsa, `addKnownContract` ile ekle. |

**Yeni bağımlılıklar:**
- Factory ABI (ArtSenseCreated için) — `packages/contracts` veya `foundry/out`
- `getKnownContracts()` — `@fragmented-art/db`
- `getArtSenseFactoryAddress()` — `@fragmented-art/contracts`

**Mevcut `getContractAddress()` kullanımı:**
- `parseAlchemyWebhook` içinde `contractAddress` ile eşleşen log'ları filtreler
- Yeni mantık: `allowedAddresses = [factoryAddress, ...knownContracts]`; `logAddress in allowedAddresses`

---

### 3.3 Adım 3: RPC Event Watcher (Yeni Modül)

**Yeni dosya:** `apps/worker/src/lib/rpc-event-watcher.ts`

**Sorumluluklar:**
1. `getKnownContracts()` ile adres listesini al
2. `watchContractEvent` ile ArtSense event'lerini dinle
3. Factory'den `ArtSenseCreated` geldiğinde (webhook'tan) watcher'ı yeniden başlat
4. Yeni kontrat eklendiğinde: o kontrat için `getLogs(creationBlock, currentBlock)` ile tek seferlik backfill yap (restart sırasında kaçan event'ler için)

**viem kullanımı:**
```typescript
// WebSocket transport (tercih edilir)
import { createPublicClient, webSocket } from 'viem';
import { watchContractEvent } from 'viem/actions';

const client = createPublicClient({
  chain: sepolia,
  transport: webSocket(getWssUrl()), // wss://eth-sepolia.g.alchemy.com/v2/KEY
});

// Veya HTTP (polling)
transport: http(getRpcUrl())
```

**watchContractEvent parametreleri:**
- `address`: `getKnownContracts()` — array destekleniyor
- `abi`: ArtSenseV3ABI
- `events`: Tüm event'ler veya `undefined` (hepsi)
- `onLogs`: (logs) => { decode, addBatchFromBackfill, emitNewEvents, checkEventAlert }
- `pollingInterval`: 1000 (ms) — HTTP kullanılırsa

**Dinamik adres güncellemesi:**
- `unwatch()` ile mevcut watcher'ı durdur
- Yeni adres listesiyle `watchContractEvent` tekrar başlat
- `onNewContractDiscovered(address, creationBlock)` callback — webhook veya watcher dışı bir yerden çağrılacak

**Config:**
- `getWssUrl()` — `wss://eth-sepolia.g.alchemy.com/v2/${ALCHEMY_API_KEY}`
- `getRpcUrl()` — mevcut (HTTP fallback için)

---

### 3.4 Adım 4: Config ve Adres Yönetimi

**Dosya:** `apps/worker/src/lib/config.ts`

| Değişiklik | Açıklama |
|------------|----------|
| **getWssUrl()** | Yeni fonksiyon: Alchemy WebSocket URL |
| **getContractAddress()** | Kaldırılabilir veya deprecated. Webhook/historical artık `getKnownContracts()` kullanacak. |
| **getKnownContractAddresses()** | Yeni: `[Factory, ...getKnownContracts()]` — webhook ve gap-backfill için |

**Dosya:** `apps/worker/src/lib/get-contract-address.ts`

- **Seçenek A:** Dosyayı koru, sadece `getContractAddress()` kullanan yerleri `getKnownContracts()` ile değiştir. Fallback olarak LatestDeployment kullanılabilir (KnownContract boşsa).
- **Seçenek B:** Tamamen kaldır, tüm adres kaynağı DB (KnownContract) olsun.

**Öneri:** Seçenek A — geçiş döneminde KnownContract boşsa `getAllArtSense()` veya LatestDeployment fallback.

---

### 3.5 Adım 5: historical-events.ts Multi-Address

**Dosya:** `apps/worker/src/lib/historical-events.ts`

| Değişiklik | Açıklama |
|------------|----------|
| **fetchHistoricalEvents** | `address: getContractAddress()` → `address: getKnownContracts()` veya `addresses: Address[]`. `getLogs` `address` parametresi array kabul eder. |
| **fetchHistoricalEventsIncremental** | Aynı şekilde multi-address. |
| **Factory event'leri** | `fetchHistoricalEvents` sadece ArtSense event'lerini decode ediyor. Factory (ArtSenseCreated) ayrı bir fonksiyonla veya aynı getLogs'ta `addresses: [Factory, ...artSense]` ile çekilip ayrı parse edilebilir. Gap-backfill için ArtSense event'leri yeterli; ArtSenseCreated webhook'tan gelir. |

**getLogs address parametresi:**
```typescript
getLogs(client, {
  address: addresses, // ['0x...', '0x...'] — viem array destekler
  fromBlock,
  toBlock,
});
```

**Decode:** Her log için `log.address` ile hangi ABI kullanılacağına karar ver: Factory ise ArtSenseCreated (sadece KnownContract ekleme), ArtSense ise ArtSenseV3ABI.

---

### 3.6 Adım 6: gap-backfill.ts

**Dosya:** `apps/worker/src/lib/gap-backfill.ts`

- `fetchHistoricalEvents` zaten multi-address kullanacak
- Ek değişiklik gerekmez; `historical-events` güncellenince otomatik uyumlu olur

---

### 3.7 Adım 7: index.ts Ana Akış

**Dosya:** `apps/worker/src/index.ts`

| Kaldır | Eklenen |
|--------|---------|
| SubgraphPoller import ve başlatma | RpcEventWatcher import ve başlatma |
| SUBGRAPH_URL kontrolü | - |
| SubgraphPoller start/stop | RpcEventWatcher start/stop |
| SIGTERM/SIGINT SubgraphPoller stop | SIGTERM/SIGINT RpcEventWatcher stop |

**Yeni akış sırası:**
1. `startServer()` — webhook, events, alerts
2. `syncKnownContractsFromFactory()` — KnownContract seed
3. `RpcEventWatcher` başlat — watchContractEvent
4. Webhook'tan `ArtSenseCreated` gelince → `addKnownContract` + watcher restart (callback ile)
5. Gap backfill cron (mevcut)
6. tick() (mevcut)

**RpcEventWatcher ↔ Webhook iletişimi:**
- Webhook handler, yeni kontrat ekledikten sonra `eventEmitter.emit('newContract', address)` veya benzeri bir mekanizma ile RpcEventWatcher'a haber verir
- RpcEventWatcher bu event'i dinler, watcher'ı yeniden başlatır

---

### 3.8 Adım 8: events.ts (Backfill-Incremental)

**Dosya:** `apps/worker/src/routes/events.ts`

- `fetchHistoricalEventsIncremental` multi-address kullanacak
- `getContractAddress()` → `getKnownContracts()` veya benzeri
- `getDeploymentBlock()` — Factory deploy block veya en düşük KnownContract createdAtBlock kullanılabilir

---

### 3.9 Adım 9: packages/db — KnownContract Factory Kaydı

**Mevcut:** KnownContract sadece ArtSense adresleri için. Factory adresi eklenmemeli (Factory ArtSense değil).

**addKnownContract:** ArtSenseCreated'dan gelen `creator` (deployer) mevcut. `createdAtBlock` için event'in blockNumber'ı kullanılır. Factory'den name/symbol gelir.

---

### 3.10 Adım 10: packages/contracts — Factory ABI

**Dosya:** `packages/contracts` veya doğrudan ABI import

- ArtSenseCreated için Factory ABI gerekli
- `foundry/out/ArtSenseFactory.sol/ArtSenseFactory.json` veya `subgraph/abis/ArtSenseFactory.json`
- `packages/contracts` içinde `ArtSenseFactoryABI` export edilebilir

---

## 4. Ortam Değişkenleri

### 4.1 Kaldırılacak

| Değişken | Dosya |
|----------|-------|
| SUBGRAPH_URL | .env.local, docker-compose |
| SUBGRAPH_POLL_INTERVAL_MS | .env.local, docker-compose |
| SUBGRAPH_BATCH_SIZE | .env.local, docker-compose |
| SUBGRAPH_API_KEY | .env.local (opsiyonel) |

### 4.2 Yeni / Güncellenecek

| Değişken | Açıklama |
|----------|----------|
| ALCHEMY_API_KEY | Mevcut (RPC + WebSocket için) |
| ALCHEMY_WEBHOOK_SIGNING_KEY | Mevcut |
| ART_SENSE_FACTORY_ADDRESS | Mevcut (Factory adresi) |
| ALCHEMY_NOTIFY_TOKEN | (Opsiyonel) update-webhook-addresses API için |

### 4.3 Dokümantasyon Güncellemeleri

- `infra/ENV_SETUP.md` — SUBGRAPH_* kaldır, yeni akışı açıkla
- `apps/worker/README.md` (varsa) — event kaynağı değişikliği

---

## 5. Alchemy Dashboard Yapılandırması

### 5.1 Webhook Oluşturma

1. Alchemy Dashboard → Notify → Create Webhook
2. **Type:** Address Activity veya Custom GraphQL
3. **Address Activity:** Factory adresini ekleyin
4. **Custom GraphQL:** 
   - Query: `block` → `logs(filter: { addresses: [FACTORY_ADDRESS] })`
   - `skip_empty_messages: true`
5. **Webhook URL:** Production/ngrok URL + `/api/webhook`
6. **Signing Key:** Mevcut `ALCHEMY_WEBHOOK_SIGNING_KEY` ile eşleşmeli

### 5.2 update-webhook-addresses (Opsiyonel)

ArtSense event'lerini de webhook'tan almak isterseniz:
- Endpoint: `PATCH https://dashboard.alchemy.com/api/update-webhook-addresses`
- Header: `X-Alchemy-Token`
- Body: `{ "webhook_id": "...", "addresses_to_add": ["0x..."] }`
- ArtSenseCreated işlendiğinde bu API çağrılır

**Not:** watchContractEvent kullanıyorsanız bu adım gerekmez.

---

## 6. Dosya Değişiklik Özeti

| Dosya | İşlem |
|-------|-------|
| `apps/worker/src/index.ts` | SubgraphPoller kaldır, RpcEventWatcher ekle |
| `apps/worker/src/lib/rpc-event-watcher.ts` | **Yeni** |
| `apps/worker/src/lib/webhook.ts` | Multi-address, ArtSenseCreated |
| `apps/worker/src/lib/config.ts` | getWssUrl, getKnownContractAddresses |
| `apps/worker/src/lib/get-contract-address.ts` | Deprecate veya fallback |
| `apps/worker/src/lib/historical-events.ts` | Multi-address getLogs |
| `apps/worker/src/lib/gap-backfill.ts` | (historical-events'e bağımlı) |
| `apps/worker/src/routes/events.ts` | fetchHistoricalEventsIncremental multi-address |
| `apps/worker/src/lib/subgraph-poller.ts` | **Silinecek** |
| `apps/worker/src/lib/graphql-client.ts` | **Silinecek** |
| `packages/contracts` | Factory ABI export (gerekirse) |
| `apps/worker/.env.local` | SUBGRAPH_* kaldır |
| `infra/docker-compose.dev.yaml` | SUBGRAPH_* env kaldır |
| `infra/ENV_SETUP.md` | Güncelle |

---

## 7. Uygulama Sırası Önerisi

1. **Hazırlık:** Factory ABI export, config'e getWssUrl ekle
2. **historical-events:** Multi-address desteği
3. **gap-backfill:** (otomatik uyumlu)
4. **events.ts backfill-incremental:** Multi-address
5. **webhook.ts:** ArtSenseCreated + multi-address
6. **rpc-event-watcher.ts:** Yeni modül
7. **index.ts:** SubgraphPoller → RpcEventWatcher
8. **Temizlik:** subgraph-poller, graphql-client sil
9. **Env ve dokümantasyon:** .env, ENV_SETUP.md
10. **Alchemy webhook:** Dashboard'da Factory webhook oluştur

---

## 8. Test Kontrol Listesi

- [ ] Worker başladığında syncKnownContractsFromFactory çalışıyor
- [ ] watchContractEvent mevcut ArtSense adreslerini dinliyor
- [ ] Yeni event (Purchased, Transfer vb.) → DB'ye yazılıyor, SSE emit ediliyor
- [ ] Alchemy webhook: Factory'dan ArtSenseCreated → addKnownContract
- [ ] Yeni kontrat eklendikten sonra watcher yeniden başlıyor
- [ ] Yeni kontratın aynı block'taki event'leri backfill ile alınıyor
- [ ] Gap backfill multi-address ile çalışıyor
- [ ] Backfill-incremental API multi-address ile çalışıyor
- [ ] Dashboard event listesi güncelleniyor
- [ ] SSE stream yeni event'leri gösteriyor

---

## 9. Riskler ve Dikkat Edilecekler

| Risk | Önlem |
|------|-------|
| WebSocket bağlantı kopması | Reconnect logic, fallback HTTP transport |
| Watcher restart sırasında kaçan event | Yeni kontrat için getLogs backfill |
| KnownContract boş başlangıç | syncKnownContractsFromFactory önce çalışmalı |
| Alchemy rate limit | watchContractEvent pollingInterval makul tutulmalı (1000ms) |
| Factory webhook yanlış yapılandırma | Payload log'ları ile doğrula |

---

## 10. Sonuç

Bu rapor, Webhook + watchContractEvent mimarisine geçiş için gerekli tüm değişiklikleri listeler. Uygulama adımları sırasıyla takip edildiğinde, Subgraph bağımlılığı kaldırılmış, rate limit riski olmayan ve gerçek zamana yakın bir event akışı elde edilecektir.
