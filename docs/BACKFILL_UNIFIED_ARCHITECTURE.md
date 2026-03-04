# Birleşik Backfill Mimarisi – Implementasyon Rehberi

**Tarih:** 4 Mart 2026  
**Amaç:** Tek bir çok işlevli backfill motoru; anlık akıştaki eksik ve hatalara karşı arka planı toplayan genelgeçer recovery. Adım adım implementasyon için hazır.

---

## 1. Genel Bakış

### 1.1 Hedef

Mevcut dağınık backfill sistemini (gap, incremental, factory, stats) **tek bir `runBackfill()` motoruna** evirmek. Tüm senaryolar aynı algoritma ile çözülür:

> **Her kontrat (ve Factory) için:** `lastBackfillBlock + 1 → currentBlock` aralığını zincirden çek, DB'ye yaz.

### 1.2 İki Tetikleyici Türü

| Tetikleyici | Ne zaman? | Amaç |
|-------------|-----------|------|
| **Gap backfill (hemen)** | Server restart, webhook yeniden sağlıklı | DB'deki son event'ten güncel bloğa kadar açığı kapat |
| **Tam toparlayıcı (periyodik)** | 12 veya 24 saatte bir | Deployment'tan güncel bloğa; kaldığı yerden devam eder |

Her ikisi de **aynı motoru** (`runBackfill`) kullanır. Fark sadece tetikleyici zamanlamasıdır.

### 1.3 Stats Backfill – Yok

Event istatistikleri `events` tablosundan türetiliyor; `incrementEventStats` her insert'te çağrılıyor. Ayrı stats backfill yok.

---

## 2. Tetikleyiciler (Detaylı)

### 2.1 Gap Backfill – Hemen Çalışır

**Tetikleyiciler:**

1. **Server restart:** Servis ayağa kalktığında, mümkün olan en kısa sürede (0–10 sn delay) `runBackfill()` çalışır.
2. **Webhook yeniden sağlıklı:** Backfill motorunun webhook'un iyileştiğinden haberi olmalı. `clearWebhookError()` çağrıldığında (webhook başarılı işlem sonrası) ve önceden `webhookLastErrorAt` set edilmişse → **webhook recovery** demektir → `runBackfill()` tetiklenir.

**Uygulama:**

- **Startup:** `index.ts` içinde server başladıktan sonra `setTimeout(..., 0)` veya çok kısa delay ile `runBackfill()` çağrısı.
- **Webhook recovery:** `webhook.ts` route'unda `clearWebhookError()` sonrası, `status.webhookLastErrorAt` doluysa (yani hata durumundan çıkıyoruz) → `runBackfill()` arka planda tetiklenir (fire-and-forget).

### 2.2 Tam Toparlayıcı – 12 veya 24 Saatte Bir

**Tetikleyici:** Cron / `setInterval`. Varsayılan 24 saat; `BACKFILL_FULL_INTERVAL_MS` ile 12 saate indirilebilir.

**Davranış:**

- Her entity için `lastBackfillBlock + 1 → currentBlock` işlenir.
- Deployment'tan başlayan entity'ler (yeni kontrat, Factory) chunk'lar halinde ilerler; her chunk sonunda `lastBackfillBlock` güncellenir.
- Güncel bloğa ulaşınca kaldığı nokta kaydedilir; bir sonraki döngüde oradan devam eder.

---

## 3. State Modeli: lastBackfillBlock

### 3.1 Neden Ayrı Tablo?

`MAX(blockNumber)` kullanılamaz: Webhook backfill'den önce event ekleyebilir; bu durumda ara bloklar eksik kalır. Backfill'in işlediği son blok **ayrıca** tutulmalı.

### 3.2 backfill_state Tablosu

```prisma
model BackfillState {
  contractAddress   String   @id  // lowercase
  lastBackfillBlock BigInt   // Backfill'in işlediği en yüksek blok
  updatedAt         DateTime @updatedAt

  @@map("backfill_state")
}
```

| Entity | lastBackfillBlock kaynağı |
|--------|---------------------------|
| Kayıt var | `backfill_state.lastBackfillBlock` |
| Yeni kontrat | `known_contracts.createdAtBlock - 1` |
| Factory, kayıt yok | `CONTRACT_DEPLOYMENT_BLOCK - 1` |

---

## 4. Alchemy RPC Rate Limit Parametreleri

Alchemy Free tier rate limit'lerine takılmamak için aşağıdaki env değişkenleri kullanılır:

| Parametre | Env | Varsayılan | Açıklama |
|-----------|-----|------------|----------|
| **Chunk size** | `ALCHEMY_GETLOGS_BLOCK_RANGE` | 10 | getLogs başına blok sayısı. Alchemy Free: max 10. PAYG: 100–1000. |
| **Chunk interval** | `BACKFILL_CHUNK_DELAY_MS` | 250 | Chunk'lar arası bekleme (ms). 200–400 önerilir. |
| **Block batch size** | `BACKFILL_BLOCK_BATCH_SIZE` | 5 | getBlock paralel batch boyutu. |
| **Block batch delay** | `BACKFILL_BLOCK_DELAY_MS` | 120 | getBlock batch'leri arası bekleme (ms). |
| **Entity arası delay** | `BACKFILL_ENTITY_DELAY_MS` | 300 | Kontratlar arası bekleme (ms). |
| **Retry sayısı** | `BACKFILL_RETRY_COUNT` | 4 | 429 durumunda tekrar deneme. |
| **Retry backoff (başlangıç)** | `BACKFILL_RETRY_INITIAL_MS` | 1000 | Exponential backoff başlangıç (ms). |

**Retry:** 429 alındığında `BACKFILL_RETRY_INITIAL_MS * 2^attempt` kadar beklenir, en fazla `BACKFILL_RETRY_COUNT` kez denenir.

---

## 5. Factory Adresi Değişimi

Factory adresi **config'ten** gelir (env: `ART_SENSE_FACTORY_ADDRESS` veya deployment config). Değişince config güncellenir; backfill yeni adresi kullanır. Yeni Factory için `backfill_state` kaydı yok → deployment block'tan başlar. Akış sorunsuz.

---

## 6. Akış Diyagramı

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ TETİKLEYİCİLER                                                              │
├─────────────────────────────────────────────────────────────────────────────┤
│ 1. Server startup     → setTimeout(0–10sn) → runBackfill()                  │
│ 2. Webhook recovery  → clearWebhookError() + webhookLastErrorAt dolu       │
│                        → runBackfill() (fire-and-forget)                    │
│ 3. Cron (12/24h)     → setInterval → runBackfill()                         │
└─────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────┐
│ runBackfill()                                                                │
├─────────────────────────────────────────────────────────────────────────────┤
│ for each entity in (getKnownContracts() + Factory):                         │
│   lastBlock = getLastBackfillBlock(entity)  // backfill_state veya creation-1│
│   if lastBlock >= currentBlock: continue                                     │
│   fromBlock = lastBlock + 1, toBlock = currentBlock                         │
│   [Chunk'lar halinde, rate limit parametreleriyle]                          │
│   events = fetchFromChain(entity, fromBlock, toBlock)                        │
│   addBatchFromBackfill(events)  // skipDuplicates                           │
│   setLastBackfillBlock(entity, toBlock)  // sadece başarılı chunk sonunda   │
│   [Factory: ArtSenseCreated → addKnownContract, webhook variable güncelle]  │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 7. Edge Case Özeti

| Senaryo | Çözüm |
|---------|-------|
| Webhook backfill'den önce event ekledi | `lastBackfillBlock` + `skipDuplicates` |
| Servis down, ayağa kalktı | Startup'ta hemen backfill |
| Webhook yeniden sağlıklı | `clearWebhookError` sonrası backfill tetikle |
| Yeni kontrat | `createdAtBlock - 1` kullan |
| Deployment'tan uzun backfill | Chunk + `lastBackfillBlock`; 12/24h cron devam eder |
| Factory adresi değişti | Config güncellemesi |
| 429 / timeout | Retry + backoff; `lastBackfillBlock` güncellenmez, sonraki run tekrar dener |

---

## 8. Worker Logları

```
[backfill] 🔄 Run started | trigger: startup | entities: 5
[backfill] 📍 0x1234...abcd (ArtSense) | blocks 10131 → 10250 | +12 events
[backfill] 📍 0x5678...ef01 (ArtSense) | güncel (skip)
[backfill] 📍 0xFactory... (Factory) | blocks 10100 → 10250 | +2 events
[backfill] ✅ Run complete | 3 processed, 14 events added
[backfill] ❌ 0xabcd... | blocks 10000→10100 failed: Rate limit (429)
```

---

## 9. Frontend: Backfill Durumu

Navbar veya footer'da backfill durumu (ok / running / error). Veri: `GET /api/health` genişletilmiş (`backfill.lastRunAt`, `lastRunSummary`).

---

## 10. Implementasyon Adımları

### Adım 1: Migration ve DB

1. `packages/db/prisma/schema.prisma` → `BackfillState` modeli ekle
2. `npx prisma migrate dev --name add_backfill_state`
3. `packages/db` → `getLastBackfillBlock(contractAddress)`, `setLastBackfillBlock(contractAddress, block)` fonksiyonları

### Adım 2: backfill.ts Modülü

1. `apps/worker/src/lib/backfill.ts` oluştur
2. Rate limit parametreleri: `getChunkSize()`, `getChunkDelayMs()`, `getRetryCount()`, `getRetryInitialMs()` vb. (env'den)
3. `fetchEventsForEntity(address, fromBlock, toBlock)` – tek kontrat veya Factory için getLogs + decode
4. `processAndPersistChunk(entity, fromBlock, toBlock)` – chunk işle, DB'ye yaz, `setLastBackfillBlock`, SSE emit
5. `runBackfill(options?: { trigger?: 'startup' | 'webhook_recovery' | 'cron' | 'manual' })` – ana döngü

### Adım 3: Tetikleyicileri Bağla

1. **Startup:** `index.ts` → `setTimeout(() => runBackfill({ trigger: 'startup' }), 0)` veya 10 sn
2. **Webhook recovery:** `webhook.ts` → `clearWebhookError()` sonrası, `status.webhookLastErrorAt` doluysa `runBackfill({ trigger: 'webhook_recovery' }).catch(...)`
3. **Cron:** `index.ts` → `setInterval(() => runBackfill({ trigger: 'cron' }), BACKFILL_FULL_INTERVAL_MS)` (12 veya 24 saat)

### Adım 4: Eski Modülleri Kaldır / Birleştir

1. `gap-backfill.ts` → `runBackfill` çağrısına dönüştür veya sil
2. `performBackfillForNewContract` → `runBackfill` içinde (yeni kontrat = backfill_state yok)
3. `fetchHistoricalEvents`, `fetchHistoricalEventsIncremental` → `backfill.ts` içinde tek `fetchEventsForEntity`
4. `backfill-factory-events.ts` → Factory, entity listesine dahil
5. Route'lar: `POST /gap-backfill`, `POST /backfill-incremental`, `POST /backfill-factory` → tek `POST /api/backfill` (opsiyonel)
6. `POST /stats/backfill` → kaldır

### Adım 5: Health API Genişlet

1. `GET /api/health` response'a `backfill.lastRunAt`, `backfill.lastRunSummary` ekle
2. Backfill başlarken/bitirirken bu alanları güncelle (DB veya memory)

### Adım 6: Frontend

1. Events sayfasından backfill butonları kaldır
2. `triggerGapBackfill`, `triggerIncrementalBackfill`, `triggerStatsBackfill` kaldır
3. Navbar/footer'da BackfillStatus bileşeni (SystemStatusBanner genişletilerek)

### Adım 7: Env Dokümantasyonu

`.env.example` ve `ENV_SETUP.md` güncelle:

```
# Backfill – Alchemy Free tier için
ALCHEMY_GETLOGS_BLOCK_RANGE=10
BACKFILL_CHUNK_DELAY_MS=250
BACKFILL_BLOCK_BATCH_SIZE=5
BACKFILL_BLOCK_DELAY_MS=120
BACKFILL_ENTITY_DELAY_MS=300
BACKFILL_RETRY_COUNT=4
BACKFILL_RETRY_INITIAL_MS=1000

# Tetikleyici aralıkları
BACKFILL_FULL_INTERVAL_MS=86400000   # 24 saat (12h için 43200000)
```

---

## 11. Dosya Yapısı (Son Durum)

```
apps/worker/src/
  lib/
    backfill.ts          # Ana motor (runBackfill, fetchEventsForEntity, processAndPersistChunk)
    backfill-lock.ts     # Mevcut (aynı anda tek backfill)
    config.ts            # getRpcUrl, getChunkSize, getChunkDelayMs, ...
  routes/
    events.ts            # GET /api/events, GET /api/events/stream, POST /api/backfill (opsiyonel)
    webhook.ts           # clearWebhookError sonrası runBackfill tetikle
  index.ts               # Startup + cron tetikleyicileri

packages/db/
  src/
    backfill-state.ts    # getLastBackfillBlock, setLastBackfillBlock (yeni)
    system-status.ts     # Mevcut (clearWebhookError, setBackfillError, ...)
  prisma/
    schema.prisma        # BackfillState modeli
```

---

## 12. Kontrol Listesi (Implementasyon Öncesi)

- [ ] BackfillState migration
- [ ] backfill.ts: runBackfill, fetchEventsForEntity, processAndPersistChunk
- [ ] Rate limit parametreleri (chunk size, delay, retry, backoff)
- [ ] Startup tetikleyici (0–10 sn delay)
- [ ] Webhook recovery tetikleyici (clearWebhookError sonrası)
- [ ] Cron tetikleyici (12 veya 24 saat)
- [ ] Eski modüller kaldırıldı / birleştirildi
- [ ] Health API genişletildi
- [ ] Frontend backfill butonları kaldırıldı
- [ ] Loglama eklendi
- [ ] Env dokümantasyonu güncellendi
