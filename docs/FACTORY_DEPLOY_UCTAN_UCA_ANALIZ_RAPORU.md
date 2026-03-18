# Factory Deploy Contract — Uçtan Uca Analiz Raporu

> **Tarih:** 18 Mart 2026  
> **Kapsam:** Factory sekmesi deploy akışı — Webhook, Alert, Audit Log, Etherscan Verify  
> **Mod:** Salt Analiz (kod değişikliği yapılmamıştır)

---

## İçindekiler

1. [Genel Mimari Haritası](#1-genel-mimari-haritası)
2. [Uçtan Uca Akış](#2-uçtan-uca-akış)
   - [Faz 1 – Frontend: Form & Validasyon](#faz-1--frontend-form--validasyon)
   - [Faz 2 – Modal: Review & Confirm](#faz-2--modal-review--confirm)
   - [Faz 3 – Safe Proposal Gönderimi](#faz-3--safe-proposal-gönderimi)
   - [Faz 4 – DeployIntent Kaydı](#faz-4--deployintent-kaydı)
   - [Faz 5 – Audit Log Yazımı](#faz-5--audit-log-yazımı)
   - [Faz 6 – Safe İmzalama & Yürütme](#faz-6--safe-i̇mzalama--yürütme)
   - [Faz 7 – Alchemy Webhook](#faz-7--alchemy-webhook)
   - [Faz 8 – factory-webhook-handler](#faz-8--factory-webhook-handler)
   - [Faz 9 – Verify Worker (Etherscan)](#faz-9--verify-worker-etherscan)
   - [Faz 10 – Factory Events Paneli](#faz-10--factory-events-paneli)
3. [Veri Modeli Akışı](#3-veri-modeli-akışı)
4. [Alert Akışı Analizi](#4-alert-akışı-analizi)
5. [Audit Log Akışı Analizi](#5-audit-log-akışı-analizi)
6. [Etherscan Verify Akışı Detaylı Analizi](#6-etherscan-verify-akışı-detaylı-analizi)
7. [Kritik Sorunlar ve Eksiklikler](#7-kritik-sorunlar-ve-eksiklikler)
8. [Optimizasyon ve İyileştirme Önerileri](#8-optimizasyon-ve-i̇yileştirme-önerileri)
9. [Diğer Sistemlere Zarar Verme Riski](#9-diğer-sistemlere-zarar-verme-riski)
10. [Özet Değerlendirme Tablosu](#10-özet-değerlendirme-tablosu)

---

## 1. Genel Mimari Haritası

### Frontend (Dashboard)

| Rol | Dosya |
|-----|-------|
| Factory sayfası | `apps/dashboard/app/factory/page.tsx` |
| Deploy formu (18 alan) | `apps/dashboard/components/factory/FactoryInitForm.tsx` |
| Review & confirm modal | `apps/dashboard/components/factory/FactoryProposalModal.tsx` |
| Events listesi (sağ panel) | `apps/dashboard/components/factory/FactoryEventsList.tsx` |
| Safe proposal builder | `apps/dashboard/lib/factory/safe.ts` |
| Worker API istemcisi | `apps/dashboard/lib/api.ts` |
| Audit log proxy route | `apps/dashboard/app/api/audit-log/route.ts` |

### Worker (Backend)

| Rol | Dosya |
|-----|-------|
| Webhook router | `apps/worker/src/routes/webhook.ts` |
| Factory webhook handler | `apps/worker/src/lib/factory-webhook-handler.ts` |
| Webhook parse/process | `apps/worker/src/lib/webhook.ts` |
| Alert servisi | `apps/worker/src/lib/alert.ts` |
| Etherscan istemcisi | `apps/worker/src/lib/etherscan-client.ts` |
| Verify worker (state machine) | `apps/worker/src/lib/verify-worker.ts` |
| Deploy intents route | `apps/worker/src/routes/deploy-intents.ts` |
| Audit log route | `apps/worker/src/routes/audit-log.ts` |
| Alchemy variable updater | `apps/worker/src/lib/alchemy-notify-api.ts` |

### Shared Packages

| Rol | Dosya |
|-----|-------|
| DB şeması | `packages/db/prisma/schema.prisma` |
| Verify job DB operasyonları | `packages/db/src/verify.ts` |
| Etherscan konfigürasyonu | `packages/contracts/src/explorer.ts` |
| ArtSenseV3 verify şablonu | `packages/contracts/verify-templates/ArtSenseV3.json` |

---

## 2. Uçtan Uca Akış

### Faz 1 – Frontend: Form & Validasyon

`/factory` sayfası açıldığında `FactoryPage` birkaç ön koşulu kontrol eder:

- Cüzdan bağlı olmalı (`useActiveAccount`)
- Safe imzacısı olunmalı (`isSafeSigner`)
- Doğru zincirde olunmalı (`SAFE_CONFIG.CHAIN_ID`)
- Bekleyen Safe proposal olmamalı (`useSafeProposals`)

`FactoryInitForm`, `InitParams` struct'ına karşılık gelen 18 alan içerir:
`name`, `symbol`, `baseTokenURI`, `finalTokenURI`, `contractURI`, `multisigAdmin`, `operators`, `paymentToken`, `maxSupply`, `reserveSupply`, `publicSupply`, `dueDate`, `refundFeeBps`, `maxPerWallet`, `preSaleQty`, `openSaleQty`, `preSalePrice`, `openSalePrice`

**Client-side validasyon kuralları:**
- `reserveSupply + publicSupply == maxSupply`
- `preSaleQty + openSaleQty == publicSupply`
- `0 ≤ refundFeeBps < 10000`
- `paymentToken` → canlı on-chain ERC20 metadata kontrolü (tam 6 decimal olmalı)
- `dueDate` gelecekte olmalı

Form submit edildiğinde `handleFormSubmit` yalnızca calldata'yı encode eder ve `FactoryProposalModal`'ı açar.

---

### Faz 2 – Modal: Review & Confirm

`FactoryProposalModal` kullanıcıya şunları gösterir:
- Fonksiyon detayları ve 18 parametre
- Safe adresi ve Factory adresi
- Raw calldata (açılır toggle)
- Opsiyonel not alanı

"Propose Transaction" tıklandığında `handleModalConfirm` → `page.tsx`'de 4 işlem tetiklenir:

```
A → Safe proposal oluştur (await)
B → DeployIntent kaydet (fire-and-forget)
C → Audit log yaz (await)
D → Custom event dispatch (window events)
```

---

### Faz 3 – Safe Proposal Gönderimi

`proposeFactoryCreateArtSense` (`apps/dashboard/lib/factory/safe.ts`):

1. Factory adresini `LatestDeployment.json`'dan alır, `getAddress()` ile EIP-55 checksum uygular (Safe Transaction Service API, checksumsuz adresleri 422 ile reddeder).
2. `buildInitParams(values)` ile form string değerlerini BigInt'e dönüştürür. Fiyat alanları için `parseTokenAmountToRaw` fonksiyonu `10^6` (USDC) ile çarpar.
3. `encodeFunctionData` ile `createArtSense(InitParams)` calldata'sı encode edilir.
4. Safe SDK örneği alınır (`getSafeSDK`).
5. EIP-712 ile Safe transaction imzalanır.
6. `proposeTransactionDirect()` ile Safe Transaction Service API'ye POST edilir.
7. `safeTxHash` döndürülür.

---

### Faz 4 – DeployIntent Kaydı

`createDeployIntent` (`lib/api.ts`) → `POST NEXT_PUBLIC_API_URL/api/deploy-intents`

Worker'daki `routes/deploy-intents.ts` şu alanları `DeployIntent` tablosuna yazar:
- `chainId`, `artSenseTemplate = "ArtSenseV3"`
- `constructorArgsRaw` (18 alanlı tam JSON)
- `safeTxHash` (ileriki linkage için)
- `source = "form"`

Bu kayıt, verify worker'ın constructor argümanlarını on-chain tx decode etmeden bulabilmesi için kritiktir.

---

### Faz 5 – Audit Log Yazımı

Akış:
```
Browser → POST /api/audit-log (Next.js proxy)
        → adds x-api-key (AUDIT_LOG_API_KEY) header server-side
        → POST /api/audit-log (Express worker)
           → rate limit (100 req/min)
           → timing-safe API key doğrulama
           → optional KnownContract FK lookup
           → prisma.auditLog.create(...)
```

Yazılan kayıt:
- `contractAddress`: factory adresi (lowercase)
- `contractName`: `"ArtSenseFactory"`
- `functionName`: `"createArtSense"`
- `params`: tam `FactoryInitFormValues` JSON
- `mode: "safe"`, `safeActionType: "propose"`, `safeTxHash`
- **`status: "pending"`** ← bu asla güncellenmez (bkz. Sorun #1)

---

### Faz 6 – Safe İmzalama & Yürütme

Diğer Safe imzacıları imzalar. Eşik sağlandığında biri execute eder. On-chain tx, yeni `ArtSenseV3` kontratı deploy eder ve Factory kontratından şu event emit edilir:

```
ArtSenseCreated(address artsense, address deployer, string name, string symbol)
```

---

### Faz 7 – Alchemy Webhook

Alchemy, Factory adresindeki `ArtSenseCreated` event'ini algılar ve şuraya POST eder:
`POST /api/webhook/factory` (worker)

`routes/webhook.ts`:
1. Raw body string alır (HMAC için kritik — `req.body` ham string olmalı).
2. `ALCHEMY_FACTORY_WEBHOOK_SIGNING_KEY`'i okur.
3. `processFactoryWebhook(body, signature, signingKey)` çağırır.

---

### Faz 8 – factory-webhook-handler

`apps/worker/src/lib/factory-webhook-handler.ts` — 10 adımlı süreç:

| # | İşlem | Hata Davranışı |
|---|-------|----------------|
| 1 | HMAC-SHA256 imza doğrulaması | `operational/high/webhook_signature_invalid` alert |
| 2 | `parseFactoryWebhook` — ABI decode | Boş webhook ise `{ success: true }` döner (idempotent) |
| 3 | RPC ile block timestamp alımı | RPC hata → block number fallback |
| 4 | `addKnownContract` — DB insert | UNIQUE constraint → idempotent |
| 5 | `addEvent(ArtSenseCreated)` — Factory adresiyle | — |
| 6 | SSE emit — bağlı dashboard'lara anlık push | — |
| 7 | `enqueueVerifyJob` — UNIQUE(chainId, address) | Duplicate → idempotent |
| 8 | Alchemy variable update — yeni adresi dinlemeye ekle | Hata → `operational/high/webhook_variable_update_failed` |
| 9 | `artsense_created` critical alert oluştur | — |
| 10 | Backfill kilidini al ve çalıştır | — |

**Not:** Adım 7'de `findDeployIntentByTxHash(txHashLower)` çağrısı form akışında her zaman `null` döner. Bunun nedeni `DeployIntent`'in yalnızca `safeTxHash` alanını taşıması; `txHash` (on-chain execute tx) farklı bir hash'tir. Bu kritik bir kopukluktur (bkz. Sorun #2).

---

### Faz 9 – Verify Worker (Etherscan)

Worker startup'ta `startVerifyWorker(60_000)` çağrılır — her 60 saniyede `runVerifyWorkerOnce()` tetiklenir.

`getPendingVerifyJobs(5)` şu durumdaki işleri getirir: `PENDING`, `FAILED_TRANSIENT`, `SUBMITTED`, `POLLING`

Her `PENDING`/`FAILED_TRANSIENT` iş için `processJob`:

**Adım 1 — Ön Kontrol (isAlreadyVerified)**
Etherscan `getabi` endpoint'ine sorgu atar. Zaten verify edilmişse `ALREADY_VERIFIED` olarak işaretler ve `KnownContract` tablosunu atomik günceller.

**Adım 2 — Template Yükleme**
`packages/contracts/verify-templates/ArtSenseV3.json` okunur. İçerik:
`contractName`, `compilerVersion`, `optimizationUsed`, `runs`, `viaIR`, `evmVersion`, `licenseType`, `codeFormat`, `sourceCode`, `deployedBytecodeHash`, `constructorAbi`

**Adım 3 — Constructor Args Temini**
- Önce `getConstructorArgsForJob(deployIntentId)` — form'dan kaydedilen veri
- Yoksa fallback: `decodeConstructorArgsFromTx(txHash, chainId)` — RPC'den tx alır, Factory ABI ile `decodeFunctionData`
- Backfill decode başarılıysa `source: "backfill"` ile yeni `DeployIntent` oluşturulur (**duplicate risk**, bkz. Sorun #2)

**Adım 4 — ABI Encoding**
`encodeConstructorArgs(rawArgs, template)` → `encodeAbiParameters` (viem)
Template'deki `constructorAbi` tek `tuple` parametresi tanımlar.
String sayılar BigInt'e çevrilir.
Sonuç: `0x` prefix'siz hex string.

**Adım 5 — Bytecode Hash Kontrolü**
RPC'den deployed bytecode alınır → `keccak256` hash hesaplanır.
Template'deki `deployedBytecodeHash` ile karşılaştırılır.
**Eşleşmeme → `FAILED_PERMANENT`** (non-recoverable)

**Adım 6 — Etherscan'a Gönderim**
`submitVerification()` → `POST https://api-sepolia.etherscan.io/api`
Parametreler: `module=contract&action=verifysourcecode`, API key, kaynak kodu, compiler version, vb.
Dikkat: `constructorArguements` (Etherscan'ın kendi typo'su — kasıtlı)
Başarı → `{ ok: true, guid }`, job `SUBMITTED` durumuna alınır.

**Adım 7 — Polling**
`nextRetryAt = now + 30s`
Sonraki çalışmada: `checkVerificationStatus(chainId, guid)` → Etherscan `checkverifystatus`
- `pass` → `VERIFIED`, `KnownContract.etherscanUrl` ve `verificationStatus` güncellenir
- `pending` → `POLLING`, bir sonraki retry planlanır
- Hata → retry/backoff

**Retry/Backoff Tablosu:**

| Deneme | Bekleme Süresi |
|--------|----------------|
| 1 | 30 saniye |
| 2 | 2 dakika |
| 3 | 10 dakika |
| 4 | 30 dakika |
| 5 | `FAILED_PERMANENT` |

---

### Faz 10 – Factory Events Paneli

`FactoryEventsList` → `useEventStream({ filterType: "ArtSenseCreated", filterAddress: "", pollingIntervalMs: 8000 })`

Worker'a `GET /api/events?type=ArtSenseCreated` sorgusu her 8 saniyede bir atılır.
Event, Factory adresiyle saklandığı için doğru panelde görünür.

---

## 3. Veri Modeli Akışı

Akış boyunca dokunulan tablolar sırasıyla:

```
[Form Submit]
    ↓
deploy_intents      ← constructorArgsRaw + safeTxHash (txHash henüz yok)
    ↓
audit_logs          ← status: "pending" (asla güncellenmez ← SORUN #1)
    ↓
[Safe Execute — On-Chain]
    ↓
known_contracts     ← addKnownContract (webhook gelince)
    ↓
events              ← ArtSenseCreated event (contractAddress = Factory adresi)
    ↓
alerts              ← artsense_created / critical
    ↓
verify_jobs         ← PENDING, deployIntentId = null (SORUN #2)
    ↓
[60s verify worker döngüsü]
    ↓
verify_jobs         ← SUBMITTED (guid alındı)
    ↓
verify_jobs         ← VERIFIED
    ↓
known_contracts     ← verificationStatus + etherscanUrl güncellendi
```

---

## 4. Alert Akışı Analizi

### Tetiklenen Alert'lar

| Ne Zaman | Kategori | Severity | Kod | Kanal |
|----------|----------|----------|-----|-------|
| Webhook HMAC geçersiz | `operational` | `high` | `webhook_signature_invalid` | Slack, Email |
| Alchemy variable update başarısız | `operational` | `high` | `webhook_variable_update_failed` | Slack, Email |
| Yeni kontrat deploy edildi | `event_admin` | **`critical`** | `artsense_created` | Slack, Email, SSE |

### Alert Servisi Davranışı

```
alert.ts:
  1. DB'ye yaz (AlertLog tablosu)
  2. SSE push (bağlı tüm dashboard client'larına)
  3. Slack Block Kit payload gönder (tüm severity'lerde)
  4. Email gönder (sadece critical ve high için, Resend API)
```

### Alert Analizi Bulguları

**Olumlu:**
- Duplicate webhook için tekrar critical alert oluşturulmuyor (`eventInserted` kontrolü).
- SSE anlık push, kullanıcılar sekmeyi açık bıraksa bile bildirim alır.
- Slack payload'ı Block Kit kullanıyor, `<URL|label>` ile zengin link formatı.

**Eksiklik:**
- `artsense_created` alert'ında `verify_job_id` referansı yok. Alert üzerinden verify durumuna erişmek mümkün değil.
- Verify `FAILED_PERMANENT` olduğunda herhangi bir alert üretilmiyor (bkz. Sorun #7).
- `ALREADY_VERIFIED` durumu için de bir bildirim mekanizması yok.

---

## 5. Audit Log Akışı Analizi

### Mevcut Durum

```
Kullanıcı → Safe propose
         → createAuditLog(status: "pending", safeActionType: "propose", safeTxHash)
         → [BURADA AKIŞ BİTİYOR]
```

Safe proposal imzalanıp yürütüldüğünde audit log'u güncelleyecek hiçbir mekanizma yoktur.

### Beklenen Durum

```
Safe propose   → audit_log status: "pending"
Safe execute   → audit_log status: "success", txHash: <on-chain hash>
               VEYA
Tx revert      → audit_log status: "failed", errorMessage: <reason>
```

### Eksiklik Seviyesi: KRİTİK

Factory deploy için audit log, belgeleme amacını tam karşılamamaktadır. Hangi deploy'ların başarıyla tamamlandığı log'dan takip edilememektedir.

### İkincil Eksiklik

`AuditLog.knownContractId` FK'sı form gönderimi sırasında `null` kalır çünkü yeni kontrat henüz `KnownContract` tablosunda yoktur. Webhook geldiğinde `KnownContract` oluşturulur ama audit log geri döndürülüp güncellenmez. Dolayısıyla factory deploy audit log'u hiçbir zaman bir `KnownContract` kaydına bağlı olmaz.

---

## 6. Etherscan Verify Akışı Detaylı Analizi

### Akış Diyagramı

```
enqueueVerifyJob(chainId=11155111, artSenseAddress, txHash, deployIntentId=null)
        ↓ [her 60 saniye]
runVerifyWorkerOnce()
        ↓
getPendingVerifyJobs(limit=5)
        ↓
processJob(job)
        ↓
  ┌─ isAlreadyVerified? ──Yes──→ ALREADY_VERIFIED → KnownContract update
  │
  No
  ↓
loadVerifyTemplate("ArtSenseV3")
        ↓
getConstructorArgs
  ├─ via deployIntent (form data)  [deployIntentId=null ise bu yol kapalı]
  └─ via tx decode (RPC fallback)  [her zaman bu yol kullanılır]
        ↓
encodeConstructorArgs (viem ABI encoding)
        ↓
verifyBytecodeHash (RPC → keccak256 → template hash karşılaştırma)
  └─ Mismatch → FAILED_PERMANENT (non-recoverable)
        ↓
submitVerification (Etherscan API POST)
  └─ Başarı → SUBMITTED + guid
        ↓ [30s sonra]
checkVerificationStatus (Etherscan polling)
  ├─ pass → VERIFIED → KnownContract.verificationStatus + etherscanUrl
  ├─ pending → POLLING → sonraki retry
  └─ fail → retry/backoff → 5. denemede FAILED_PERMANENT
```

### Güçlü Yönler

1. **Idempotency**: UNIQUE(chainId, artSenseAddress) kısıtı duplicate job oluşumunu engeller.
2. **Bytecode hash pre-check**: Yanlış template ile Etherscan'a istek gönderilmeden önce yakalanır.
3. **`ALREADY_VERIFIED` path**: Kontrat başka bir yolla zaten verify edilmişse sistem bunu tanır.
4. **Exponential backoff**: 5 deneme boyunca artan bekleme süreleri; Etherscan rate limit'ini aşmaz.
5. **Atomik DB güncelleme**: `VERIFIED` durumuna geçişte `verify_jobs` + `known_contracts` aynı transaction'da güncellenir.
6. **Kasıtlı typo**: `constructorArguements` (Etherscan'ın API'sindeki yanlış yazım) korunmuş, doğru davranış sergiliyor.

### Sorunlar

Aşağıdaki bölümde detaylandırılmıştır.

---

## 7. Kritik Sorunlar ve Eksiklikler

### Sorun #1 — Audit Log Asla `success`'e Güncellenmez ⚠️ KRİTİK

**Bulgu:** `createAuditLog` `status: "pending"` ile çağrılır. Safe proposal yürütüldükten sonra log'u güncelleyecek hiçbir mekanizma yoktur.

**Etki:** Tüm factory deploy audit log'ları sonsuza dek `"pending"` durumunda kalır. Audit sorguları gerçek deploy başarısını yansıtmaz. Compliance veya operasyonel izleme için bu log'a güvenemezsiniz.

**Kök neden:** Webhook handler (`factory-webhook-handler.ts`), `KnownContract` oluşturduğunda `AuditLog` tablosunu aramaz. `txHash` veya `safeTxHash` üzerinden eşleşme yapıp `status` güncellemesi yapılmıyor.

**Öneri:** `processFactoryWebhook` içinde, `KnownContract` başarıyla eklendikten sonra `safeTxHash` üzerinden ilgili `AuditLog` kaydı bulunup `{ status: "success", transactionHash: txHash, executedAt: blockTimestamp }` ile güncellenmelidir.

---

### Sorun #2 — DeployIntent–txHash Bağlantısı Her Zaman Başarısız Olur ⚠️ KRİTİK

**Bulgu:** `factory-webhook-handler.ts` adım 7'de `findDeployIntentByTxHash(txHashLower)` çağrılır. Ancak form akışında oluşturulan `DeployIntent` kaydı yalnızca `safeTxHash` taşır; on-chain execute `txHash`'i farklı bir hash'tir. Bu yüzden lookup her zaman `null` döner.

**Etki:**
- `deployIntentId` her zaman `null` olarak `enqueueVerifyJob`'a geçilir.
- Verify worker, form'dan kaydedilen constructor args'ı kullanamaz; her zaman RPC fallback yolunu (`decodeConstructorArgsFromTx`) kullanır.
- Backfill decode başarılıysa `source: "backfill"` ile yeni bir `DeployIntent` oluşturulur → **aynı deploy için çift kayıt** oluşur.
- `findDeployIntentBySafeTxHash` fonksiyonu `packages/db/src/verify.ts`'de zaten mevcut ama hiç çağrılmıyor.

**Öneri:** `factory-webhook-handler.ts`'de şu sıra uygulanmalı:
1. `findDeployIntentByTxHash(txHash)` dene
2. Null ise → `findDeployIntentBySafeTxHash(safeService.getSafeTxHash())` dene (Safe Transaction Service API'den alınabilir)
3. Hâlâ null ise → `decodeConstructorArgsFromTx` fallback

---

### Sorun #3 — chainId Hardcode Edilmiş (11155111 Sepolia) ⚠️ YÜKSEK

**Bulgu:** `factory-webhook-handler.ts` içinde `enqueueVerifyJob` çağrısında `chainId: 11155111` sabit kodlanmış.

**Etki:** Mainnet veya Base'e deploy edildiğinde verify job'ları yanlış zincir için oluşturulur. Etherscan Mainnet API'sine `api-sepolia` endpointiyle istek atılır ve sessizce başarısız olur (ya da yanlış kontratı doğrular).

**Öneri:** `getWorkerChain().id` veya merkezi bir config değeri kullanılmalı.

---

### Sorun #4 — DeployIntents Route'unda Kimlik Doğrulama Yok ⚠️ ORTA

**Bulgu:** `createDeployIntent` browser'dan doğrudan `NEXT_PUBLIC_API_URL/api/deploy-intents`'e POST atar (Next.js proxy olmadan). Bu route'ta herhangi bir API key veya kimlik doğrulama yoktur.

**Etki:** Worker URL'sini bilen herkes `DeployIntent` tablosuna rastgele kayıt oluşturabilir; bu da verify queue'sunu kirletebilir veya nedensellik analizini zorlaştırabilir. `createAuditLog`'un API key ile korunan proxy'si gibi bir güvenlik katmanı burada eksik.

---

### Sorun #5 — `processFactoryWebhook`'ta Retry Mekanizması Yok ⚠️ ORTA

**Bulgu:** `processArtsenseWebhook` 3 deneme yeniden deneme döngüsüne sahipken `processFactoryWebhook`'ta hiç retry yoktur.

**Etki:** DB veya Alchemy API'ye geçici bir hata olduğunda Alchemy webhook'u 500 alır ve yeniden dener. İkinci denemede `addKnownContract` UNIQUE constraint hatası verir (kontrat zaten eklenmeye çalışıldı ama adım 7 veya 8 başarısız oldu). Bu; partial state bırakma, alert çoğaltma veya silent failure'a yol açabilir.

---

### Sorun #6 — `parseTokenAmountToRaw` Kayan Nokta Aritmetiği Kullanıyor ⚠️ ORTA

**Bulgu:** `apps/dashboard/lib/factory/safe.ts`'deki `parseTokenAmountToRaw`:
```
const num = Number(trimmed);
const factor = 10 ** TOKEN_DECIMALS; // 1000000
const raw = Math.floor(num * factor + 0.5);
```

**Etki:** `0.001` gibi değerler IEEE-754 float hassasiyeti nedeniyle `999.9999...` üretebilir. `+ 0.5` bir rounding hack'tir ancak tüm ondalıklı giriş değerleri için güvenilir değildir. Yanlış fiyat encode edilirse kullanıcı farklı bir fiyata sahip kontrat deploy edebilir.

**Öneri:** Decimal string'i nokta üzerinden parçalayıp, kesir kısmını 6 haneye kadar doldurmak/kesmek daha güvenli bir yaklaşımdır.

---

### Sorun #7 — Verify `FAILED_PERMANENT` Alert Üretmiyor ⚠️ ORTA

**Bulgu:** Bir verify job beşinci denemede de başarısız olduğunda `FAILED_PERMANENT` durumuna geçer. Bu noktada herhangi bir alert veya bildirim oluşturulmaz.

**Etki:** Ekip, kontratın Etherscan'da doğrulanmadığını manuel inceleme yapmadan bilemez. Verify başarısızlığı sessizce geçer.

---

### Sorun #8 — `FactoryEventsList` Factory Adresini Filtre Olarak Kullanmıyor ⚠️ DÜŞÜK

**Bulgu:**
```
filterAddress: ""  // ← boş string, factory adresi değil
```

**Etki:** Teorik olarak başka bir kontrat `ArtSenseCreated` event'i emit etseydi (veya gelecekte başka bir factory eklenseydi) bu event'ler de factory panelinde görünürdü. Şu an tek factory olduğundan pratik etkisi yok, ancak bu bir kırılganlıktır.

---

### Sorun #9 — `viaIR` Verify Gönderiminde Kullanılmıyor ⚠️ DÜŞÜK

**Bulgu:** `VerifyTemplate` interface'inde ve `ArtSenseV3.json`'da `viaIR: boolean` alanı var. Ancak `submitVerification()` bu değeri Etherscan API'sine gönderilen `URLSearchParams`'a eklemiyor. Etherscan'ın `verifysourcecode` endpoint'i `viaIR=1` parametresini destekliyor.

**Etki:** Kontrat `viaIR` compiler optimizasyonuyla derlenmişse kaynak kodu görüntüleme yanlış çıkabilir (verify geçse bile). Bytecode karşılaştırması yine de doğru olur, ama kaynak mapping'i bozulabilir.

---

### Sorun #10 — `FactoryProposalModal`'da Kullanılmayan `error` Prop ⚠️ DÜŞÜK (Refactor)

**Bulgu:** Modal bileşeni `error?: string | null` prop'u alıyor ancak `FactoryPage` bu prop'u hiç geçirmiyor. Hata yönetimi modal içindeki `localError` state'i üzerinden yapılıyor.

**Etki:** Dead code, bileşenin dışarıdan hata durumu kabul ettiğini vaat ediyor ama bu vaat asla tutulmamış.

---

## 8. Optimizasyon ve İyileştirme Önerileri

### Öneri 1 — Audit Log Lifecycle Tamamlanması

Webhook handler'da `safeTxHash` üzerinden audit log lookup + güncelleme:
```
processFactoryWebhook içinde:
  if (KnownContract başarıyla eklendi):
    const auditLog = await findAuditLogBySafeTxHash(safeTxHash)
    if (auditLog):
      await updateAuditLog(auditLog.id, {
        status: "success",
        transactionHash: txHash,
        knownContractId: newContract.id
      })
```

Bu tek değişiklik factory audit log'larını anlamlı hâle getirir.

---

### Öneri 2 — DeployIntent Lookup Zinciri

```
factory-webhook-handler.ts adım 7:
  let intent = await findDeployIntentByTxHash(txHash)
  if (!intent) intent = await findDeployIntentBySafeTxHash(safeTxHash) // ← EKLE
  if (!intent) { /* decode fallback */ }
```

`safeTxHash` webhook payload'ında doğrudan olmayabilir ama Safe Transaction Service API'ye `txHash` ile sorgu atıp `safeTxHash` alınabilir. Alternatif olarak: `linkDeployIntentToTx`'i Safe Transaction Service API'ye `txHash` ile sorgu yaparak `safeTxHash` → `txHash` eşlemesini önceden kurabilirsiniz.

---

### Öneri 3 — ChainId Merkezileştirmesi

```
// Şu an
chainId: 11155111

// Olması gereken
chainId: getWorkerChain().id
```

`getWorkerChain()` veya eşdeğeri zaten projede var; sadece kullanılması gerekiyor.

---

### Öneri 4 — DeployIntents Authentication

- Option A: Audit log gibi Next.js proxy'den geçirip API key ekleyin.
- Option B: Worker'da deploy-intents route'una `DEPLOY_INTENT_API_KEY` ekleyin.

---

### Öneri 5 — processFactoryWebhook Retry Mekanizması

`processArtsenseWebhook` ile paralel hâle getirin: 3 deneme, exponential backoff, son denemede `webhookLastError` kaydı.

---

### Öneri 6 — Verify Failure Alert

`verify-worker.ts`'de `FAILED_PERMANENT`'e geçişte:
```
await createAlert({
  category: "operational",
  severity: "high",
  code: "verify_failed_permanent",
  message: `Contract ${artSenseAddress} verify failed after max retries`,
  metadata: { chainId, artSenseAddress, template }
})
```

---

### Öneri 7 — viaIR Parametresi Gönderimi

`submitVerification` içinde:
```
if (template.viaIR) {
  params.append("viaIR", "1")
}
```

---

### Öneri 8 — parseTokenAmountToRaw String Parsing

```typescript
function parseTokenAmountToRaw(value: string): bigint {
  const [intPart, fracPart = ""] = value.split(".")
  const paddedFrac = fracPart.slice(0, TOKEN_DECIMALS).padEnd(TOKEN_DECIMALS, "0")
  return BigInt(intPart + paddedFrac)
}
```

Bu yaklaşım floating-point aritmetiğinden tamamen bağımsızdır.

---

### Öneri 9 — FactoryEventsList filterAddress

```typescript
const { factoryAddress } = getFactoryAddress(chainId)
// ...
filterAddress: factoryAddress ?? ""
```

---

### Öneri 10 — FactoryProposalModal error Prop Temizliği

Ya prop'u kaldırın ya da `FactoryPage`'de fiilen kullanın. Dead prop interface'i bileşen API'sini yanıltıcı kılar.

---

## 9. Diğer Sistemlere Zarar Verme Riski

### Verify Worker → Diğer Sistemlere Etkisi

| Sistem | Risk | Değerlendirme |
|--------|------|---------------|
| Alchemy API | Fazladan webhook variable update | Her factory webhook'ta 1 PATCH; Alchemy rate limit'i yüksek, risk düşük |
| Etherscan API | Rate limit | 5 job limit + backoff ile korunmuş; **güvenli** |
| RPC (Alchemy) | Bytecode + block timestamp sorguları | Job başına 2 RPC çağrısı; **güvenli** |
| KnownContract tablosu | Verify sonrası atomik güncelleme | Standart SELECT+UPDATE; Actions/Events sayfalarını etkilemez |
| SSE stream | Yeni event push | Factory'ye özgü event tipi; diğer sekmelere filtreleme doğruysa etki yok |

### Backfill → Etkisi

Webhook handler'daki `runBackfill({ trigger: "manual" })` çağrısı potansiyel olarak mevcut sistemlere etki edebilir:
- Backfill kilidi (`acquireBackfillLock`) varsa çakışma olmaz.
- Kilit alınamazsa backfill atlanır — güvenli davranış.
- **Risk:** Factory deploy sırasında tetiklenen backfill, diğer bağlı kontratlar üzerindeki geçmiş event'leri de taramaya başlayabilir. Bu, events tablosuna toplu insert yapabilir ve SSE stream'ı yoğun mesajlarla doldurabilir. Mevcut `events` sorgu endpoint'leri pagination ile korunuyor; **düşük risk**.

### Duplicate Webhook → Chain Reaction Riski

Alchemy aynı event'i iki kez gönderirse:
1. `addKnownContract` → UNIQUE constraint, ikinci çağrı hata verir
2. `addEvent` → tekrar eklenmeli mi kontrol edilmeli (mevcut kontrol belirsiz)
3. `enqueueVerifyJob` → UNIQUE(chainId, address) korur, ikinci job oluşmaz
4. Alert → `eventInserted` false gelirse alert tekrar oluşmaz (korunmuş)

**Sonuç:** Duplicate webhook genel olarak güvenle yönetiliyor.

### Verify Worker Paralel Çalışma

Worker birden fazla instance çalıştırılırsa (örn. Dockerfile scale=2):
- `getPendingVerifyJobs` aynı job'ları döndürebilir
- İki instance aynı anda `SUBMITTED` durumuna geçirip iki kez Etherscan'a gönderebilir
- Etherscan, aynı kontrat için iki ayrı guid döndürür; biri `VERIFIED`, diğeri `already verified` hatasıyla sonlanır
- **Pratik etki düşük** ama birden fazla Etherscan API çağrısı yapılır.
- **Öneri:** `getPendingVerifyJobs` içine `SELECT ... FOR UPDATE SKIP LOCKED` eklenebilir.

---

## 10. Özet Değerlendirme Tablosu

| # | Sorun | Seviye | Alan | Öneri Var mı |
|---|-------|--------|------|--------------|
| 1 | Audit log `"pending"` kalıyor | **KRİTİK** | Audit Log | ✅ |
| 2 | DeployIntent–txHash lookup kopukluğu | **KRİTİK** | Verify | ✅ |
| 3 | chainId hardcode (11155111) | **YÜKSEK** | Verify | ✅ |
| 4 | DeployIntents auth yok | **ORTA** | Güvenlik | ✅ |
| 5 | Factory webhook retry mekanizması yok | **ORTA** | Güvenilirlik | ✅ |
| 6 | Float aritmetiği fiyat encoding'de | **ORTA** | Frontend | ✅ |
| 7 | Verify FAILED_PERMANENT sessiz | **ORTA** | Monitoring | ✅ |
| 8 | FactoryEventsList filter adresi boş | **DÜŞÜK** | Frontend | ✅ |
| 9 | `viaIR` Etherscan'a gönderilmiyor | **DÜŞÜK** | Verify | ✅ |
| 10 | Modal'da kullanılmayan `error` prop | **DÜŞÜK** | Refactor | ✅ |

### Genel Değerlendirme

**Verify akışının doğru çalıştığı durumlar:**
- Etherscan API erişilebilir olduğunda
- Bytecode template ile eşleştiğinde
- Backfill decode başarılı olduğunda

Verify akışı temelde sağlamdır. Idempotency, backoff, bytecode pre-check, atomik DB güncellemeleri doğru tasarlanmıştır. Ancak Sorun #2 nedeniyle form verisi hiçbir zaman kullanılmamakta, verify her zaman daha yavaş ve daha kırılgan olan RPC decode yolundan geçmektedir.

**Diğer sistemlere zarar:** Verify worker bağımsız bir döngüdür ve yalnızca kendi tablolarını günceller. Alchemy/Etherscan rate limit'lerine saygılıdır. Backfill kilidi mekanizması sayesinde çakışma riski minimize edilmiştir. **Mevcut hâliyle diğer sistemlere zarar verme riski düşüktür.**

**En acil düzeltilmesi gereken:** Sorun #1 (audit log lifecycle) ve Sorun #2 (deployIntent lookup), çünkü bu iki eksiklik verinin anlamlı bir şekilde izlenememesine yol açmaktadır.

---

*Rapor oluşturma tarihi: 18 Mart 2026*  
*Analiz kapsamı: Uçtan uca statik kod analizi, çalıştırma yapılmamıştır.*
