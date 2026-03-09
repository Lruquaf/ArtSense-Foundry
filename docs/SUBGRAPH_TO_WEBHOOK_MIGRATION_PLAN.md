# Subgraph → Custom GraphQL Webhook Geçiş Planı

Bu doküman, mevcut Subgraph tabanlı event akışından **Factory Webhook + Custom GraphQL Webhook** mimarisine geçiş için detaylı plan ve adımları içerir.

---

## 📋 İçindekiler

1. [Özet ve Hedef Mimari](#özet-ve-hedef-mimari)
2. [Mevcut Durum Analizi](#mevcut-durum-analizi)
3. [Hedef Mimari](#hedef-mimari)
4. [Temizlik Adımları (Subgraph Kaldırma)](#temizlik-adımları-subgraph-kaldırma)
5. [Yeni Çözüm Uygulama Adımları](#yeni-çözüm-uygulama-adımları)
6. [Alchemy Dashboard Yapılandırması](#alchemy-dashboard-yapılandırması)
7. [Kod Değişiklikleri Detayları](#kod-değişiklikleri-detayları)
8. [Test ve Doğrulama](#test-ve-doğrulama)
9. [Factory Backfill Kararı](#factory-backfill-kararı-gap--historical)
10. [Riskler ve Dikkat Edilecekler](#riskler-ve-dikkat-edilecekler)
11. [Uygulama Sırası](#uygulama-sırası)

---

## 🎯 Özet ve Hedef Mimari

### Mevcut Sorun
- **Subgraph rate limit (429)** nedeniyle event akışı kesintiye uğruyor
- Polling tabanlı yaklaşım gerçek zamanlı değil
- Tek kontrat adresi (`getContractAddress()`) ile sınırlı

### Hedef Çözüm
1. **Mevcut Webhook Dönüşümü**: Şu anda kullanılmayan webhook, ArtSense kontratlarının tüm eventlerini (`Purchased`, `Transfer`, `Withdraw`, vb.) dinlemek için Custom GraphQL webhook'a dönüştürülecek
2. **Factory Webhook (Yeni)**: `ArtSenseCreated` eventini real-time takip eder, tek bir critical alert gönderir
3. **Dinamik Adres Yönetimi**: Factory webhook'tan gelen yeni adresler otomatik olarak Custom webhook variable'ına eklenir
4. **Multi-address Support**: Tüm ArtSense kontratları tek bir Custom GraphQL webhook ile izlenir
5. **Factory ABI**: LatestDeployment.json'dan alınacak (tıpkı ArtSenseV3 ABI için yapıldığı gibi)

### Akış Diyagramı

```
┌─────────────────────────────────────────────────────────────────┐
│  FACTORY WEBHOOK (YENİ - Address Activity veya Custom GraphQL) │
│  → Sadece ArtSenseCreated event                                 │
│  → Tek Critical Alert                                           │
│  → Yeni adres parse                                             │
└───────────────────────┬─────────────────────────────────────────┘
                        │
                        │ addKnownContract() + updateCustomWebhookVariable()
                        ▼
┌─────────────────────────────────────────────────────────────────┐
│  CUSTOM GRAPHQL WEBHOOK (MEVCUT WEBHOOK DÖNÜŞTÜRÜLMÜŞ)          │
│  → addresses: $artsenseAddresses (variable)                     │
│  → Tüm ArtSense kontratlarının eventleri                        │
│  → Parse → DB → Alert → SSE                                    │
└─────────────────────────────────────────────────────────────────┘
```

---

## 📊 Mevcut Durum Analizi

### 1. Subgraph Kullanımı

#### Dosyalar
- `apps/worker/src/lib/subgraph-poller.ts` - Ana polling mekanizması
- `apps/worker/src/lib/graphql-client.ts` - GraphQL client ve query'ler
- `apps/worker/src/index.ts` - SubgraphPoller başlatma (satır 6, 82-108)

#### Bağımlılıklar
- `graphql` paketi (`package.json`)
- `graphql-request` paketi (`package.json`)
- `SUBGRAPH_URL`, `SUBGRAPH_POLL_INTERVAL_MS`, `SUBGRAPH_BATCH_SIZE` env değişkenleri

#### Kullanım Yerleri
1. **index.ts**: SubgraphPoller başlatma ve graceful shutdown
2. **subgraph-poller.ts**: 
   - `getNewArtSenseContracts()` - Yeni kontratları bulma
   - `getLatestEvents()` - Son eventleri polling ile çekme
   - `checkForNewContracts()` - Periyodik kontrat kontrolü
   - `poll()` - Ana polling döngüsü

### 2. Webhook Sistemi (Mevcut)

#### Dosyalar
- `apps/worker/src/lib/webhook.ts` - Webhook parsing ve processing
- `apps/worker/src/routes/webhook.ts` - Express route handler (muhtemelen)

#### Mevcut Özellikler
- ✅ Alchemy signature verification
- ✅ Multi-format payload parsing (Custom GraphQL, Address Activity)
- ✅ Event decoding (ArtSenseV3ABI)
- ✅ DB'ye kayıt (`addBatchFromBackfill`)
- ✅ SSE emit (`emitNewEvents`)
- ✅ Alert kontrolü (`checkEventAlert`)

#### Kısıtlamalar
- ❌ Tek kontrat adresi (`getContractAddress()`) kullanıyor
- ❌ Multi-address filtreleme yok
- ❌ Şu anda kullanılmıyor (Subgraph polling aktif)

#### Dönüşüm Planı
- ✅ Mevcut webhook Custom GraphQL webhook'a dönüştürülecek
- ✅ ArtSense kontratlarının tüm eventlerini dinleyecek
- ✅ Multi-address desteği eklenecek

### 3. Alert Sistemi

#### Dosyalar
- `apps/worker/src/lib/event-alerts.ts` - Event bazlı alertler
- `apps/worker/src/lib/alert.ts` - Alert oluşturma ve gönderme

#### Mevcut Alert Tipleri
- `Withdraw`, `Deposit` - Financial alerts
- `Refunded`, `ProceedsPaid` - Spike detection
- `Purchased` - Large purchase alerts
- `PaymentTokenUpdated`, `DueDateUpdated`, `SaleEnabledUpdated` - Admin alerts
- `OwnershipTransferred`, `RoleGranted`, `RoleRevoked` - Critical admin alerts

#### Eklenecek
- ✅ `ArtSenseCreated` - **Tek critical alert** (Factory webhook handler'da gönderilecek, yeni kontrat deploy edildi)

### 4. DB Yapısı

#### KnownContract Tablosu
- `address` - Kontrat adresi (primary key)
- `name`, `symbol` - Metadata
- `createdAt`, `createdAtBlock` - Deploy bilgileri
- `creator` - Deployer adresi

#### Event Tablosu
- `id` - `${transactionHash}-${logIndex}` (unique)
- `type` - Event tipi (`Purchased`, `Transfer`, vb.)
- `contractAddress` - Hangi kontrat
- `transactionHash`, `blockNumber`, `logIndex` - Blockchain bilgileri
- `args` - Event parametreleri (JSON)

### 5. Historical Events ve Gap Backfill

#### Dosyalar
- `apps/worker/src/lib/historical-events.ts` - getLogs ile geçmiş event çekme
- `apps/worker/src/lib/gap-backfill.ts` - Gap detection ve backfill

#### Mevcut Kısıtlamalar
- ❌ Tek kontrat adresi (`getContractAddress()`)
- ❌ Multi-address `getLogs` desteği yok

---

## 🏗️ Hedef Mimari

### 1. Factory Webhook (Yeni Akış)

**Amaç**: Yeni ArtSense kontratlarının deploy edildiğini real-time tespit etmek

**Yapılandırma**:
- **Tip**: Address Activity veya Custom GraphQL (mevcut ArtSense webhook ile benzer yapı)
- **Adres**: Factory adresi (`ART_SENSE_FACTORY_ADDRESS`)
- **Event**: Sadece `ArtSenseCreated` (Factory ABI ile decode)
- **ABI Kaynağı**: LatestDeployment.json (`getArtSenseFactoryABI()` - tıpkı ArtSenseV3 ABI için yapıldığı gibi)

**İşlemler**:
1. Webhook payload'ından Factory adresinden gelen log'ları filtrele
2. Factory ABI (LatestDeployment.json'dan) ile `ArtSenseCreated` eventini decode et
3. `artsense` (veya `newContractAddress`) parametresini çıkar
4. **Tek Critical Alert** gönder: "Yeni ArtSense kontratı deploy edildi"
5. `addKnownContract()` ile DB'ye kaydet
6. Alchemy Notify API ile Custom GraphQL webhook variable'ına adres ekle

### 2. Custom GraphQL Webhook (Mevcut Webhook Dönüştürülmüş)

**Amaç**: Tüm ArtSense kontratlarının eventlerini real-time dinlemek

**Kaynak**: Mevcut kullanılmayan webhook dönüştürülecek

**Yapılandırma**:
- **Tip**: Custom GraphQL
- **Query**: `block { logs(filter: { addresses: $artsenseAddresses }) { ... } }`
- **Variable**: `$artsenseAddresses` - Array of ArtSense contract addresses
- **Event Types**: Tüm ArtSense eventleri (`Purchased`, `Transfer`, `Withdraw`, `Deposit`, vb.)
- **ABI Kaynağı**: LatestDeployment.json (`getArtSenseV3ABI()` - mevcut kullanım)

**İşlemler**:
1. Webhook payload'ından log'ları parse et
2. Her log için `log.address` ile hangi kontrat olduğunu belirle
3. ArtSenseV3ABI ile decode et
4. `addBatchFromBackfill()` ile DB'ye kaydet
5. `emitNewEvents()` ile SSE broadcast
6. `checkEventAlert()` ile alert kontrolü

**Variable Güncelleme**:
- Factory webhook'tan yeni adres geldiğinde
- Alchemy Notify API: `PATCH /update-custom-webhook-variable`
- Body: `{ "add": [newAddress] }`

### 3. Dinamik Adres Yönetimi

**Başlangıç**:
- `syncKnownContractsFromFactory()` ile mevcut kontratlar DB'ye yüklenir
- Custom webhook variable'ına başlangıç adresleri eklenir (manuel veya migration script)

**Runtime**:
- Factory webhook → yeni adres → variable güncelleme
- Gap backfill ve historical events → `getKnownContracts()` kullanır

---

## 🧹 Temizlik Adımları (Subgraph Kaldırma)

### 1. Kod Temizliği

#### Silinecek Dosyalar
```
apps/worker/src/lib/subgraph-poller.ts
apps/worker/src/lib/graphql-client.ts
apps/worker/src/test-subgraph.ts (varsa)
```

#### Kaldırılacak Import'lar

**apps/worker/src/index.ts**:
```typescript
// KALDIRILACAK:
import { SubgraphPoller } from "./lib/subgraph-poller.js";

// KALDIRILACAK (satır 82-108):
const subgraphUrl = process.env.SUBGRAPH_URL;
if (subgraphUrl) {
  console.log("[worker] 🚀 Starting subgraph-based event processor...");
  const poller = new SubgraphPoller({...});
  await poller.initialize();
  poller.start();
  // SIGTERM/SIGINT handlers
}
```

#### Kaldırılacak Bağımlılıklar

**apps/worker/package.json**:
```json
// KALDIRILACAK:
"graphql": "^16.12.0",
"graphql-request": "^7.4.0",
```

**apps/worker/package.json scripts**:
```json
// KALDIRILACAK (varsa):
"test:subgraph": "tsx src/test-subgraph.ts",
```

### 2. Environment Variables Temizliği

#### Kaldırılacak Değişkenler

**apps/worker/.env.local**:
```bash
# KALDIRILACAK:
SUBGRAPH_URL=https://api.studio.thegraph.com/query/...
SUBGRAPH_POLL_INTERVAL_MS=5000
SUBGRAPH_BATCH_SIZE=1000
SUBGRAPH_API_KEY=... (varsa)
```

**infra/docker-compose.dev.yaml**:
```yaml
# KALDIRILACAK:
- SUBGRAPH_URL=${SUBGRAPH_URL:-}
- SUBGRAPH_POLL_INTERVAL_MS=${SUBGRAPH_POLL_INTERVAL_MS:-5000}
- SUBGRAPH_BATCH_SIZE=${SUBGRAPH_BATCH_SIZE:-1000}
```

**infra/ENV_SETUP.md**:
```markdown
# KALDIRILACAK BÖLÜM:
## Subgraph (Faz 4 - event kaynağı)
SUBGRAPH_URL=https://api.studio.thegraph.com/query/...
SUBGRAPH_POLL_INTERVAL_MS=5000
SUBGRAPH_BATCH_SIZE=1000
```

### 3. Dokümantasyon Temizliği

#### Güncellenecek Dosyalar
- `infra/ENV_SETUP.md` - Subgraph bölümü kaldırılacak
- `apps/worker/README.md` (varsa) - Event kaynağı değişikliği açıklanacak
- `docs/WEBHOOK_WATCHCONTRACTEVENT_IMPLEMENTATION_REPORT.md` - Güncel mimariye göre güncellenecek

---

## 🚀 Yeni Çözüm Uygulama Adımları

### Adım 1: Factory ABI Kullanımı

**Dosya**: `packages/contracts/src/deployment.ts`

**Mevcut**: `getArtSenseFactoryABI()` fonksiyonu var ✅

**ABI Kaynağı**: LatestDeployment.json (tıpkı `getArtSenseV3ABI()` için yapıldığı gibi)

**Kullanım**: Factory webhook handler'da `ArtSenseCreated` decode için kullanılacak

**Örnek**:
```typescript
import { getArtSenseFactoryABI } from "@fragmented-art/contracts";

const factoryABI = getArtSenseFactoryABI("sepolia");
// decodeEventLog({ abi: factoryABI, ... })
```

### Adım 2: Alchemy Notify API Client

**Yeni Dosya**: `apps/worker/src/lib/alchemy-notify-api.ts`

**Sorumluluklar**:
- Custom webhook variable güncelleme
- `updateCustomWebhookVariable(webhookId, variableName, { add: Address[], remove: Address[] })`

**API Endpoint**:
```
PATCH https://dashboard.alchemy.com/api/update-custom-webhook-variable
Headers:
  X-Alchemy-Token: ${ALCHEMY_NOTIFY_TOKEN}
Body:
  {
    "webhook_id": "...",
    "variable_name": "artsenseAddresses",
    "add": ["0x..."],
    "remove": [] // opsiyonel
  }
```

**Not**: Alchemy Notify API dokümantasyonunu kontrol et, endpoint ve format değişmiş olabilir.

### Adım 3: Webhook Handler Güncellemeleri

**Dosya**: `apps/worker/src/lib/webhook.ts`

#### 3.1 ArtSenseCreated Desteği (Factory Webhook için)

**Yeni Fonksiyon**: `parseFactoryWebhook(payload: unknown): { newContractAddress: string, blockNumber: number } | null`

**Mantık**:
1. Payload'dan Factory adresinden gelen log'ları filtrele
2. Factory ABI (LatestDeployment.json'dan `getArtSenseFactoryABI()`) ile `ArtSenseCreated` eventini decode et
3. `artsense` (veya `newContractAddress`) parametresini çıkar
4. `blockNumber` ve diğer metadata'yı çıkar

**Kullanım**: Factory webhook handler'da çağrılacak (sadece `ArtSenseCreated` eventi için)

#### 3.2 Multi-Address Filtreleme

**Değişiklik**: `parseAlchemyWebhook()` fonksiyonu

**Mevcut**:
```typescript
const contractAddress = getContractAddress().toLowerCase();
if (logAddress === contractAddress) { ... }
```

**Yeni**:
```typescript
import { getKnownContracts } from "@fragmented-art/db";
import { getArtSenseFactoryAddress } from "@fragmented-art/contracts";

const allowedAddresses = [
  getArtSenseFactoryAddress("sepolia"),
  ...(await getKnownContracts()).map(c => c.address.toLowerCase())
];
if (allowedAddresses.includes(logAddress.toLowerCase())) { ... }
```

**Not**: Factory adresi webhook'tan event almak için değil, sadece filtreleme için kullanılır. Factory eventleri ayrı handler'da işlenir.

#### 3.3 Factory vs ArtSense Ayrımı

**Mantık**:
- Log adresi Factory ise → Factory ABI ile decode, `ArtSenseCreated` kontrolü
- Log adresi ArtSense ise → ArtSenseV3ABI ile decode, normal event işleme

### Adım 4: Factory Webhook Route Handler (Yeni Akış)

**Dosya**: `apps/worker/src/routes/webhook.ts` + `apps/worker/src/lib/factory-webhook-handler.ts`

**Endpoint'ler (iki ayrı URL – uygulandı)**:
- **ArtSense (Custom GraphQL)**: `POST /api/webhook/artsense` – tüm ArtSense kontrat eventleri
- **Factory**: `POST /api/webhook/factory` – sadece ArtSenseCreated

**Mantık**:
1. Signature verification (mevcut `verifyAlchemySignature` - mevcut ArtSense webhook ile aynı)
2. Payload parse (`parseFactoryWebhook` - sadece Factory adresinden gelen log'lar)
3. Factory ABI (LatestDeployment.json'dan) ile `ArtSenseCreated` decode
4. **Tek işlem**: `ArtSenseCreated` eventi varsa:
   - `addKnownContract()` - DB'ye kaydet
   - `updateCustomWebhookVariable()` - Alchemy API ile variable güncelle
   - `createAlert()` - **Tek critical alert** gönder ("Yeni ArtSense kontratı deploy edildi")
   - Yeni kontrat için gap backfill (opsiyonel - creation block'tan current block'a)

**Not**: Bu handler sadece `ArtSenseCreated` eventini işler. ArtSense kontratlarının diğer eventleri Custom GraphQL webhook'tan gelecek.

### Adım 5: Custom GraphQL Webhook Handler (Mevcut Webhook Dönüştürülmüş) ✅

**Dosyalar**: `apps/worker/src/routes/webhook.ts` (POST /artsense), `apps/worker/src/lib/webhook.ts` (`processArtsenseWebhook`)

**Endpoint**: `POST /api/webhook/artsense` – Alchemy Custom GraphQL webhook URL olarak bu adres kullanılır.

**Uygulanan mantık**:
1. Signature verification (`verifyAlchemySignature`)
2. Payload parse (`parseAlchemyWebhook` – multi-address: `getKnownContracts()` + factory allowed set)
3. Her log için: ArtSenseV3ABI ile decode → `addBatchFromBackfill()` → `emitNewEvents()` → `checkEventAlert()`

**Yapılan değişiklikler**:
- `parseAlchemyWebhook()` multi-address (getKnownContracts, Factory log’ları bu handler’da atlanır)
- `processArtsenseWebhook()` – Custom GraphQL handler; route’da retry, setWebhookError, fail’de gap backfill tetiklenir

### Adım 6: Historical Events Multi-Address ✅

**Dosya**: `apps/worker/src/lib/historical-events.ts`

#### 6.1 `fetchHistoricalEvents()` Güncelleme

**Uygulandı**: `getKnownContracts()` ile adres listesi alınır; `getLogs(client, { address: addressList, ... })` ile tüm bilinen ArtSense kontratlarından log çekilir. Adres listesi boşsa `[]` döner. Decode: sadece ArtSense adresleri sorgulandığı için yalnızca ArtSenseV3ABI kullanılır (Factory historical backfill kapsamında değil).

#### 6.2 `fetchHistoricalEventsIncremental()` Güncelleme

**Uygulandı**: Aynı şekilde multi-address (`getKnownContracts()` → `addressList`); adres listesi boşsa boş sonuç döner.

### Adım 7: Gap Backfill Multi-Address ✅

**Dosya**: `apps/worker/src/lib/gap-backfill.ts`

**Durum**: Ek kod değişikliği yok. `performGapBackfill()` zaten `fetchHistoricalEvents()` çağırıyor; Adım 6 ile `fetchHistoricalEvents` multi-address (getKnownContracts) kullandığı için gap backfill otomatik olarak tüm bilinen ArtSense kontratlarını kapsıyor.

**Not – Factory backfill’de neden yok?** Gap ve historical backfill sadece bilinen ArtSense kontrat adreslerini (getKnownContracts) kullanıyor; Factory adresi eklenmiyor. ArtSenseCreated zaten Factory webhook + performBackfillForNewContract ile karşılanıyor. Factory’yi backfill’e eklemenin artı/eksileri dokümanda "Factory Backfill Kararı" bölümünde özetlendi.

### Adım 8: Config Güncellemeleri

**Dosya**: `apps/worker/src/lib/config.ts`

**Yeni Fonksiyonlar**:
```typescript
export function getKnownContractAddresses(): Promise<`0x${string}`[]> {
  // getKnownContracts() ile adres listesi döner
}

export function getFactoryAddress(): `0x${string}` | null {
  // getArtSenseFactoryAddress("sepolia")
}
```

**Deprecate**:
- `getContractAddress()` - Artık kullanılmayacak, fallback olarak bırakılabilir

### Adım 9: Alert Sistemi - ArtSenseCreated

**Dosya**: `apps/worker/src/lib/factory-webhook-handler.ts` (Factory webhook handler içinde)

**Alert**: **Tek critical alert** - Factory webhook handler'da gönderilecek

**Kod**:
```typescript
// Factory webhook handler içinde
const newAddress = decoded.args.artsense ?? decoded.args.newContractAddress;
await createAlert({
  type: "event_admin",
  severity: "critical",
  code: "artsense_created",
  message: `Yeni ArtSense kontratı deploy edildi: ${newAddress}`,
  metadata: {
    eventType: "ArtSenseCreated",
    txHash: log.transactionHash,
    contractAddress: factoryAddress,
    newContractAddress: newAddress,
    deployer: decoded.args.creator ?? decoded.args.deployer,
    blockNumber: log.blockNumber,
  },
});
```

**Not**: 
- Bu alert **sadece Factory webhook handler'da** gönderilecek
- `checkEventAlert()` içinde **eklenmeyecek** (Factory eventleri ArtSense webhook'tan gelmeyecek)
- Factory webhook sadece `ArtSenseCreated` eventini işler, tek bir alert gönderir

### Adım 10: Backfill-Incremental API

**Dosya**: `apps/worker/src/routes/events.ts`

**Değişiklik**: `fetchHistoricalEventsIncremental()` zaten multi-address kullanacak, ek değişiklik gerekmez.

---

## 🔧 Alchemy Dashboard Yapılandırması

### 1. Factory Webhook Oluşturma (Yeni)

**Adımlar**:
1. Alchemy Dashboard → Notify → Create Webhook
2. **Type**: Address Activity veya Custom GraphQL (mevcut ArtSense webhook ile benzer yapı)

**Seçenek A: Address Activity**
- **Addresses**: Factory adresi (`ART_SENSE_FACTORY_ADDRESS`)
- **Webhook URL**: `https://<worker-public-url>/api/webhook/factory` (yeni endpoint) veya mevcut `/api/webhook` ile webhookId routing
- **Signing Key**: Mevcut `ALCHEMY_WEBHOOK_SIGNING_KEY` ile eşleşmeli

**Seçenek B: Custom GraphQL** (Önerilen)
- **Query**:
```graphql
{
  block {
    logs(filter: { addresses: ["FACTORY_ADDRESS"] }) {
      address
      topics
      data
      index
      blockNumber
      transaction {
        hash
      }
    }
  }
}
```
- **Variables**: Yok (sadece Factory adresi)
- **Webhook URL**: `https://<worker-public-url>/api/webhook/factory`
- **Signing Key**: Mevcut `ALCHEMY_WEBHOOK_SIGNING_KEY` ile eşleşmeli

**Not**: 
- Custom GraphQL daha fazla kontrol sağlar, sadece log'ları alırsınız
- Bu webhook **sadece `ArtSenseCreated` eventini** takip edecek
- Mevcut ArtSense webhook ile benzer yapıda olacak

### 2. Custom GraphQL Webhook (Mevcut Webhook Dönüştürülmüş)

**Kaynak**: Mevcut kullanılmayan webhook dönüştürülecek

**Adımlar**:
1. Alchemy Dashboard → Notify → Mevcut webhook'u bul
2. **Type**: Custom GraphQL (zaten Custom GraphQL ise güncelle, değilse dönüştür)
3. **Query**:
```graphql
{
  block {
    logs(filter: { addresses: $artsenseAddresses }) {
      address
      topics
      data
      index
      blockNumber
      transaction {
        hash
      }
    }
  }
}
```
4. **Variables**:
```json
{
  "artsenseAddresses": ["0x...", "0x...", "0x..."]
}
```
5. **Variable Name**: `artsenseAddresses`
6. **Webhook URL**: `https://<worker-public-url>/api/webhook/artsense` (Custom GraphQL – ArtSense eventleri)
7. **Signing Key**: Mevcut `ALCHEMY_WEBHOOK_SIGNING_KEY` ile eşleşmeli

**Başlangıç Adresleri**:
- `syncKnownContractsFromFactory()` ile DB'den alınan adresler
- Manuel olarak variable'a eklenebilir veya migration script ile

**Not**: 
- Mevcut webhook'un yapılandırması güncellenecek (variable eklenmesi, query güncellenmesi)
- Bu webhook ArtSense kontratlarının **tüm eventlerini** dinleyecek (`Purchased`, `Transfer`, `Withdraw`, vb.)

### 3. Variable Güncelleme API

**Endpoint**: Alchemy Notify API (dokümantasyonu kontrol et)

**Örnek**:
```typescript
// apps/worker/src/lib/alchemy-notify-api.ts
async function updateCustomWebhookVariable(
  webhookId: string,
  variableName: string,
  addresses: { add?: string[], remove?: string[] }
) {
  const token = process.env.ALCHEMY_NOTIFY_TOKEN;
  if (!token) throw new Error("ALCHEMY_NOTIFY_TOKEN required");

  const response = await fetch(
    `https://dashboard.alchemy.com/api/update-custom-webhook-variable`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        "X-Alchemy-Token": token,
      },
      body: JSON.stringify({
        webhook_id: webhookId,
        variable_name: variableName,
        add: addresses.add || [],
        remove: addresses.remove || [],
      }),
    }
  );

  if (!response.ok) {
    throw new Error(`Alchemy API error: ${response.status}`);
  }
}
```

**Not**: Alchemy Notify API endpoint'i ve format'ı dokümantasyonda kontrol edilmeli.

---

## 📝 Kod Değişiklikleri Detayları

### 1. Yeni Dosyalar

```
apps/worker/src/lib/alchemy-notify-api.ts          # Alchemy Notify API client
apps/worker/src/lib/factory-webhook-handler.ts    # Factory webhook handler (yeni akış - sadece ArtSenseCreated)
```

### 2. Güncellenecek Dosyalar

| Dosya | Değişiklik |
|-------|------------|
| `apps/worker/src/index.ts` | SubgraphPoller kaldır, Factory webhook handler ekle |
| `apps/worker/src/lib/webhook.ts` | Multi-address, ArtSenseCreated desteği |
| `apps/worker/src/lib/historical-events.ts` | Multi-address getLogs |
| `apps/worker/src/lib/gap-backfill.ts` | (otomatik uyumlu - historical-events'e bağımlı) |
| `apps/worker/src/lib/config.ts` | getKnownContractAddresses(), getFactoryAddress() |
| `apps/worker/src/lib/factory-webhook-handler.ts` | Factory webhook handler (yeni - sadece ArtSenseCreated, tek alert) |
| `apps/worker/src/routes/webhook.ts` | Factory webhook routing (yeni endpoint veya webhookId bazlı) + mevcut webhook dönüşümü |
| `apps/worker/src/routes/events.ts` | (otomatik uyumlu - historical-events'e bağımlı) |

### 3. Silinecek Dosyalar

```
apps/worker/src/lib/subgraph-poller.ts
apps/worker/src/lib/graphql-client.ts
apps/worker/src/test-subgraph.ts (varsa)
```

### 4. Environment Variables

#### Yeni
```bash
# Alchemy Notify API (variable güncelleme için)
ALCHEMY_NOTIFY_TOKEN=... # Alchemy Dashboard'dan alınacak

# Custom GraphQL Webhook ID (variable güncelleme için)
ALCHEMY_CUSTOM_WEBHOOK_ID=... # Webhook oluşturulduktan sonra

# Factory Webhook ID (opsiyonel - routing için)
ALCHEMY_FACTORY_WEBHOOK_ID=... # Webhook oluşturulduktan sonra
```

#### Kaldırılacak
```bash
SUBGRAPH_URL=...
SUBGRAPH_POLL_INTERVAL_MS=...
SUBGRAPH_BATCH_SIZE=...
SUBGRAPH_API_KEY=... (varsa)
```

---

## ✅ Test ve Doğrulama

### Test Senaryoları

#### 1. Factory Webhook Testi
- [ ] Factory webhook'tan `ArtSenseCreated` eventi geldiğinde:
  - [ ] Event parse ediliyor mu?
  - [ ] `addKnownContract()` çağrılıyor mu?
  - [ ] Critical alert gönderiliyor mu?
  - [ ] Custom webhook variable güncelleniyor mu?

#### 2. Custom GraphQL Webhook Testi
- [ ] Mevcut ArtSense kontratlarından event geldiğinde:
  - [ ] Event parse ediliyor mu?
  - [ ] DB'ye kaydediliyor mu?
  - [ ] SSE broadcast ediliyor mu?
  - [ ] Alert kontrolü yapılıyor mu?

#### 3. Yeni Kontrat Senaryosu
- [ ] Yeni kontrat deploy edildiğinde:
  - [ ] Factory webhook tetikleniyor mu?
  - [ ] Yeni adres variable'a ekleniyor mu?
  - [ ] Yeni kontratın eventleri Custom webhook'tan geliyor mu?

#### 4. Multi-Address Testi
- [ ] Birden fazla ArtSense kontratından aynı block'ta event geldiğinde:
  - [ ] Tüm eventler parse ediliyor mu?
  - [ ] Her event doğru kontrat adresi ile ilişkilendiriliyor mu?

#### 5. Gap Backfill Testi
- [ ] Gap backfill çalıştırıldığında:
  - [ ] Tüm bilinen kontratlar için event çekiliyor mu?
  - [ ] Eksik eventler dolduruluyor mu?

#### 6. Historical Events Testi
- [ ] Historical events API çağrıldığında:
  - [ ] Tüm bilinen kontratlar için event çekiliyor mu?
  - [ ] Factory eventleri (`ArtSenseCreated`) ayrı parse ediliyor mu?

### Doğrulama Checklist

- [ ] Subgraph kodları kaldırıldı
- [ ] Subgraph env değişkenleri kaldırıldı
- [ ] Factory webhook Alchemy Dashboard'da oluşturuldu
- [ ] Custom GraphQL webhook Alchemy Dashboard'da oluşturuldu
- [ ] Custom webhook variable'ına başlangıç adresleri eklendi
- [ ] Worker başladığında `syncKnownContractsFromFactory()` çalışıyor
- [ ] Factory webhook'tan `ArtSenseCreated` geldiğinde işlem yapılıyor
- [ ] Custom webhook'tan ArtSense eventleri geliyor ve işleniyor
- [ ] Yeni kontrat eklendiğinde variable güncelleniyor
- [ ] Gap backfill multi-address ile çalışıyor
- [ ] Historical events multi-address ile çalışıyor
- [ ] Dashboard event listesi güncelleniyor
- [ ] SSE stream yeni eventleri gösteriyor
- [ ] Alert sistemi çalışıyor (Factory ve ArtSense eventleri için)

---

## 🔀 Factory Backfill Kararı (Gap / Historical)

Gap backfill ve historical backfill akışlarında **sadece bilinen ArtSense kontrat adresleri** (`getKnownContracts`) kullanılıyor; **Factory adresi dahil değil**.

### Neden Factory şu an dahil değil?
- **ArtSenseCreated** zaten Factory webhook ile real-time işleniyor; yeni kontrat için `performBackfillForNewContract` ile creation→current backfill yapılıyor.
- Gap/historical’ın amacı ArtSense kontratlarından **Purchased, Transfer, Withdraw** vb. event’leri doldurmak; Factory tek seferlik deploy event’i.

### Factory’yi backfill’e dahil edersek

| Artılar | Eksiler |
|--------|--------|
| ArtSenseCreated event’leri events tablosunda görünür (timeline’da “kontrat oluşturuldu”) | `EventType`’a `ArtSenseCreated` eklenmeli |
| Factory webhook kaçırılsa bile historical’dan yakalanabilir | Decode’da `log.address`’e göre Factory vs ArtSense ABI dallanması |
| Tek “tüm olaylar” kaynağı | Factory çok seyrek emit eder; çoğu backfill’de ek maliyet, az fayda |

### Öneri
**Mevcut tasarım (Factory backfill’de yok)** yeterli: Factory webhook + `performBackfillForNewContract` ArtSenseCreated’ı ve yeni kontratın event’lerini karşılıyor. İleride “tüm deploy’ları timeline’da göster” gereksinimi olursa Factory adresini listeye ekleyip, decode’da Factory ABI kullanıp, `ArtSenseCreated`’ı event olarak kaydetmek eklenebilir.

---

## ⚠️ Riskler ve Dikkat Edilecekler

### 1. Webhook Variable Limit

**Risk**: Alchemy Custom GraphQL webhook variable limiti (örn. 10M adres)

**Önlem**: 
- 80-100 kontrat için sorun olmaz
- Limit kontrolü eklenebilir (variable güncelleme öncesi)

### 2. Variable Güncelleme API Hataları

**Risk**: Alchemy API hata verirse yeni kontrat variable'a eklenemez

**Önlem**:
- Retry logic ekle
- Hata durumunda alert gönder
- Fallback: Manuel variable güncelleme veya migration script

### 3. Webhook Signature Verification

**Risk**: Factory ve Custom webhook farklı signing key kullanabilir

**Önlem**:
- Her iki webhook için aynı `ALCHEMY_WEBHOOK_SIGNING_KEY` kullan
- Veya webhook bazlı signing key mapping (webhookId → signingKey)

### 4. Gap Detection

**Risk**: Yeni kontrat eklendikten sonra o kontratın creation block'undan current block'a kadar eventler kaçabilir

**Önlem**:
- Factory webhook handler'da yeni kontrat için gap backfill çalıştır:
  ```typescript
  const creationBlock = event.blockNumber;
  const currentBlock = await getBlockNumber(client);
  await fetchHistoricalEvents({
    address: newAddress,
    fromBlock: creationBlock,
    toBlock: currentBlock,
  });
  ```

### 5. Duplicate Event Detection

**Risk**: Aynı event hem Factory webhook'tan hem Custom webhook'tan gelebilir (Factory'dan ArtSenseCreated, Custom'dan diğer eventler)

**Önlem**:
- `addBatchFromBackfill()` zaten duplicate kontrolü yapıyor (`id` unique constraint)
- Factory webhook sadece `ArtSenseCreated` işler, ArtSense eventleri Custom webhook'tan gelir

### 6. Webhook Payload Format Değişiklikleri

**Risk**: Alchemy webhook payload format'ı değişebilir

**Önlem**:
- `parseAlchemyWebhook()` ve `parseFactoryWebhook()` fonksiyonları multiple format desteği ile yazılmalı
- Logging ile payload format'ı izlenmeli

### 7. Rate Limiting

**Risk**: Alchemy Notify API rate limit

**Önlem**:
- Variable güncelleme için retry logic
- Throttling (aynı adres için tekrar güncelleme önleme)

---

## 📅 Uygulama Sırası

### Faz 1: Hazırlık (Kod Değişikliği Yok)

1. ✅ Alchemy Dashboard'da **yeni Factory webhook** oluştur (sadece ArtSenseCreated için)
2. ✅ Alchemy Dashboard'da **mevcut webhook'u Custom GraphQL webhook'a dönüştür** (ArtSense kontratları için)
3. ✅ Custom webhook variable'ına başlangıç adresleri ekle (manuel veya script)
4. ✅ `ALCHEMY_NOTIFY_TOKEN` ve webhook ID'leri `.env`'e ekle

### Faz 2: Yeni Özellikler (Subgraph Hala Aktif)

1. ✅ `alchemy-notify-api.ts` oluştur
2. ✅ `factory-webhook-handler.ts` oluştur (yeni akış - sadece ArtSenseCreated, tek alert)
3. ✅ `webhook.ts` - Mevcut webhook handler'ı multi-address desteği ile güncelle
4. ✅ `webhook.ts` - Factory ABI (LatestDeployment.json'dan) kullanımı ekle
5. ✅ `routes/webhook.ts` - Factory webhook routing ekle (yeni endpoint veya webhookId bazlı)
6. ✅ Test: Factory webhook'tan ArtSenseCreated geldiğinde işlem yapılıyor mu?

### Faz 3: Multi-Address Desteği

1. ✅ `historical-events.ts` - Multi-address getLogs
2. ✅ `gap-backfill.ts` - (otomatik uyumlu)
3. ✅ `config.ts` - getKnownContractAddresses() ekle
4. ✅ Test: Gap backfill ve historical events multi-address ile çalışıyor mu?

### Faz 4: Subgraph Kaldırma

1. ✅ `index.ts` - SubgraphPoller kaldır
2. ✅ `subgraph-poller.ts` sil
3. ✅ `graphql-client.ts` sil
4. ✅ `package.json` - graphql bağımlılıkları kaldır
5. ✅ `.env` - SUBGRAPH_* değişkenleri kaldır
6. ✅ `docker-compose.dev.yaml` - SUBGRAPH_* env kaldır
7. ✅ `ENV_SETUP.md` - Subgraph bölümü kaldır
8. ✅ Test: Worker başladığında SubgraphPoller çalışmıyor mu?

### Faz 5: Final Test ve Doğrulama

1. ✅ Tüm test senaryolarını çalıştır
2. ✅ Production'a deploy öncesi staging'de test et
3. ✅ Monitoring ve alerting kurulumunu kontrol et
4. ✅ Dokümantasyonu güncelle

---

## 📚 Ek Kaynaklar

- [Alchemy Notify API Dokümantasyonu](https://docs.alchemy.com/reference/notify-api-quickstart)
- [Alchemy Custom GraphQL Webhooks](https://docs.alchemy.com/reference/custom-graphql-webhooks)
- [Alchemy Webhook Variable Management](https://docs.alchemy.com/reference/update-custom-webhook-variable) (dokümantasyonu kontrol et)

---

## 🎯 Sonuç

Bu geçiş planı, Subgraph bağımlılığını kaldırarak daha güvenilir, ölçeklenebilir ve gerçek zamanlı bir event akışı sağlayacaktır. Factory webhook ile yeni kontratlar otomatik tespit edilirken, Custom GraphQL webhook ile tüm ArtSense kontratlarının eventleri real-time izlenecektir.

**Önemli Notlar**:
- **Mevcut webhook dönüşümü**: Kullanılmayan webhook Custom GraphQL webhook'a dönüştürülecek (ArtSense kontratları için)
- **Factory webhook**: Yeni bir akış oluşturulacak (mevcut ArtSense webhook ile benzer yapı)
- **Factory ABI**: LatestDeployment.json'dan alınacak (tıpkı ArtSenseV3 ABI için yapıldığı gibi)
- **ArtSenseCreated**: Factory webhook'ta takip edilecek tek event, gönderilecek tek alert
- Kod değişikliği yapmadan önce Alchemy Dashboard yapılandırmasını tamamlayın
- Her fazı aşamalı olarak test edin
- Production'a geçmeden önce staging'de kapsamlı test yapın
- Monitoring ve alerting kurulumunu ihmal etmeyin
