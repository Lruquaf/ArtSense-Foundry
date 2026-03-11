# Etherscan Verify Otomasyonu – Tasarım Dokümanı

Her yeni `ArtSenseV3` kontratının Factory üzerinden deploy edilmesinin ardından,
`ArtSenseCreated` event'i algılandığında (webhook veya backfill) Etherscan üzerinde
otomatik kaynak kodu doğrulamasının nasıl yürütüleceğini adım adım anlatır.

---

## 1. Neden tüm kontratlar için ayrı verify?

Etherscan, aynı bytecode'a sahip ikinci bir kontrat deploy edildiğinde "Similar Match Source
Code" uyarısıyla kodu gösterir. Görünürde yeterli gibi duran bu özelliğin kritik bir sınırı
vardır:

> "The constructor portion of the code might be different and could alter the actual
> behaviour of the contract."

`ArtSenseV3` instance'larının her biri farklı `InitParams` (maxSupply, dueDate,
preSalePrice, multisigAdmin…) ile başlatılır. Bu parametreler constructor üzerinden
değil, `initialize()` benzeri bir Factory akışı üzerinden da geçse bile Etherscan, hangi
değerlerin o spesifik instance'a ait olduğunu "Similar Match" ile bilemez.

**Sonuç:** Her kontrat için tam verify çalıştırmak:
- On-chain denetlenebilirlik (auditor'lar, kullanıcılar).
- Constructor arg'larının Etherscan API'sinde doğru görünmesi.
- Kendi araçlarımızın (ve üçüncü parti tooling'in) güvenilir veri okuması.

açısından zorunludur.

---

## 2. Gereken veri tipleri

Etherscan `verifysourcecode` endpoint'i için üç türde veriye ihtiyaç var:

### 2.1 Statik şablon bilgisi (ArtSenseV3 template)

Her deploy'da aynı kalır; tek seferlik hazırlanır:

| Alan | Kaynak | Örnek |
|---|---|---|
| `contractName` | Sabit | `"ArtSenseV3"` |
| `compilerVersion` | `foundry.toml` → `out/ArtSenseV3.sol/ArtSenseV3.json` | `"v0.8.23+commit.f704f362"` |
| `optimizationUsed` | `foundry.toml` (optimizer) | `1` |
| `runs` | `foundry.toml` | `200` |
| `evmVersion` | `foundry.toml` | `"paris"` |
| `licenseType` | SPDX ya da Etherscan enum | `"MIT"` |
| `sourceCode` | Flatten edilmiş sol ya da standard-json-input | — |

**Nasıl üretilir?**

```bash
# Foundry ile flatten (en basit yol)
forge flatten src/ArtSenseV3.sol > contracts/templates/ArtSenseV3.flat.sol

# Veya standard-json-input (daha sağlam, multi-file destekler)
forge build --extra-output-files metadata
# out/ArtSenseV3.sol/ArtSenseV3.metadata.json içindeki "input" alanı
# standard-json-input olarak kullanılabilir.
```

Bu çıktılar versiyona kilitlenmiş şekilde `packages/contracts/verify-templates/` gibi bir
dizinde saklanmalı. Kontrat değiştiğinde (ArtSenseV4 gibi) yeni bir template eklenir,
eskisi silinmez.

### 2.2 Dinamik deploy bilgisi (her instance için)

| Alan | Kaynak |
|---|---|
| `chainId` | Webhook payload / backfill config |
| `contractAddress` | `ArtSenseCreated` event args → `newContractAddress` |
| `constructorArguments` | ⬇️ aşağıda detaylandırılıyor |
| `txHash` | Event log |

### 2.3 Constructor arguments – nasıl elde edilir?

`ArtSenseV3` Factory pattern'ı `InitParams` struct'ını alır. Etherscan için bu struct'ın
ABI-encode edilmiş hex halini göndermek gerekir.

**Canlı deploy akışı (factory/page.tsx):**

`FactoryInitForm` şu alanları toplar:
```
name, symbol, baseTokenURI, finalTokenURI,
multisigAdmin, operators[],
paymentToken, maxSupply, reserveSupply, publicSupply,
dueDate, refundFeeBps, maxPerWallet,
preSaleQty, openSaleQty, preSalePrice, openSalePrice
```

`buildInitParams(values)` fonksiyonu bu değerleri zaten uygun tiplere çevirir
(BigInt, address vs.). Safe proposal oluşturulduğunda (`handleModalConfirm`) bu
`FactoryInitFormValues` verisi elimizdedir. Bu noktada bir backend API'sine
(örn. `POST /api/deploy-intents`) şu veriyi kaydedebiliriz:

```typescript
// Taslak veri yapısı
{
  safeTxHash: string,        // Safe proposal hash (aynı AuditLog'a zaten gönderiliyor)
  chainId: number,
  artSenseTemplate: "ArtSenseV3",
  constructorArgsRaw: FactoryInitFormValues  // JSON, ham form değerleri
}
```

Bu kayıt `ArtSenseCreated` event'i geldiğinde eşleştirme için kullanılır.
(`safeTxHash` → `AuditLog` → `transactionHash`) bağlantısı kurulabilir.

**Backfill akışı (geçmiş deploy'lar):**

Form verisi yok; on-chain'den türetmek gerekir:

1. `ArtSenseCreated` event'inden `txHash` alınır.
2. `eth_getTransactionByHash` ile tx input okunur.
3. Factory ABI kullanılarak `decodeFunctionData("createArtSense", input)` çalıştırılır.
4. Dönen `InitParams` struct'ı `constructorArgsRaw` olarak JSON'a çevrilir ve kaydedilir.

Her iki senaryoda da Verify Worker aşağıdaki işlemi yapar:

```
constructorArgsRaw (JSON)
    + ArtSenseV3 ABI (constructor fragment)
    ──────────────────────────────────────
    → abi.encode(constructorArgs)
    → hex string (0x'siz)
    → Etherscan "constructorArguments" parametresi
```

---

## 3. Veritabanı değişiklikleri

Mevcut schema'ya (`packages/db/prisma/schema.prisma`) iki bileşen eklenir:

### 3.1 DeployIntent tablosu

Canlı deploy akışında form verisi `handleModalConfirm` sonrasında, on-chain tx
gerçekleşmeden önce kaydedilir. Backfill'de ise tx decode sonrası doldurulur.

```prisma
model DeployIntent {
  id                   String   @id @default(uuid())
  chainId              Int
  artSenseTemplate     String   @db.VarChar(40)  // "ArtSenseV3"

  // Eşleştirme için bağlantılar
  safeTxHash           String?  @db.VarChar(66)  // Safe proposal hash
  txHash               String?  @db.VarChar(66)  // On-chain execute hash (sonradan dolar)
  artSenseAddress      String?  @db.VarChar(42)  // ArtSenseCreated sonrası dolar

  // Ham constructor parametreleri (JSON)
  constructorArgsRaw   Json

  createdAt            DateTime @default(now())
  updatedAt            DateTime @updatedAt

  // İlişki
  verifyJob            VerifyJob?

  @@index([safeTxHash])
  @@index([txHash])
  @@index([artSenseAddress])
  @@map("deploy_intents")
}
```

### 3.2 VerifyJob tablosu

Verify sürecinin tüm durumlarını izler; Worker bu tabloyu kuyruk gibi kullanır.

```prisma
enum VerifyStatus {
  PENDING          // Job oluşturuldu, işlem başlamadı
  SUBMITTED        // verifysourcecode isteği gönderildi, guid alındı
  POLLING          // checkverifystatus döngüsünde
  VERIFIED         // Etherscan onayladı
  ALREADY_VERIFIED // "Contract source code already verified" – başarı sayılır
  FAILED_TRANSIENT // Geçici hata (rate limit, timeout); retry edilecek
  FAILED_PERMANENT // Kalıcı hata (yanlış args, mismatch); manuel müdahale gerekir
}

model VerifyJob {
  id                String       @id @default(uuid())
  chainId           Int
  artSenseAddress   String       @db.VarChar(42)  // Doğrulanacak kontrat
  artSenseTemplate  String       @db.VarChar(40)  // "ArtSenseV3"
  txHash            String       @db.VarChar(66)  // Deploy tx hash

  // Etherscan verify süreci
  status            String       @db.VarChar(30)  // VerifyStatus değerleri
  etherscanGuid     String?      @db.VarChar(128) // verifysourcecode'dan dönen guid
  etherscanUrl      String?      @db.Text         // Verify sonrası Etherscan linki
  lastError         String?      @db.Text         // Son hata mesajı
  retryCount        Int          @default(0)
  nextRetryAt       DateTime?    // Backoff: bir sonraki deneme zamanı

  // Kaynak – constructor args nereden geliyor
  deployIntentId    String?      @unique          // DeployIntent bağlantısı (varsa)
  deployIntent      DeployIntent? @relation(fields: [deployIntentId], references: [id])

  createdAt         DateTime     @default(now())
  updatedAt         DateTime     @updatedAt

  @@unique([chainId, artSenseAddress])  // Aynı kontrat için tek job
  @@index([status, nextRetryAt])        // Worker sorgusu için kritik
  @@index([artSenseAddress])
  @@map("verify_jobs")
}
```

`KnownContract` tablosuna `verificationStatus` alanı eklenmesi frontend için
faydalı olacaktır:

```prisma
// KnownContract modeline eklenecek alan
verificationStatus  String?  @db.VarChar(30)  // VerifyStatus yansıması
etherscanUrl        String?  @db.Text
```

---

## 4. Canlı deploy akışı – adım adım

```
factory/page.tsx
    │
    ├─ [1] Kullanıcı FactoryInitForm'u doldurup "Create Safe proposal" tıklar
    │       handleFormSubmit → setPendingFormValues(values)
    │
    ├─ [2] Modal açılır, kullanıcı onaylar → handleModalConfirm(note)
    │       proposeFactoryCreateArtSense() çalışır → safeTxHash döner
    │
    ├─ [3] createAuditLog() çağrısının yanında (veya içinde):
    │       POST /api/deploy-intents  ← YENİ
    │       {
    │         safeTxHash,
    │         chainId,
    │         artSenseTemplate: "ArtSenseV3",
    │         constructorArgsRaw: pendingFormValues
    │       }
    │       → DeployIntent DB kaydı oluşturulur (artSenseAddress henüz null)
    │
    └─ [4] Safe üzerinde diğer imzacılar imzalar, tx execute edilir
            → ArtSenseCreated event emit edilir
```

---

## 5. Webhook akışı – ArtSenseCreated geldiğinde

```
Alchemy Webhook
    │
    ├─ [1] verifyAlchemySignature() – imza doğrulama (mevcut)
    │
    ├─ [2] parseFactoryWebhook(payload) – mevcut
    │       → FactoryWebhookResult { newContractAddress, txHash, blockNumber, ... }
    │
    ├─ [3] addKnownContract() – mevcut
    │       KnownContract kaydı oluşturulur / güncellenir
    │
    └─ [4] enqueueVerifyJob(result)  ← YENİ (mevcut factory webhook handler'ına eklenir)
            │
            ├─ DeployIntent tablosunda txHash veya safeTxHash ile eşleştir
            │   (AuditLog.transactionHash üzerinden de bağlantı kurulabilir)
            │
            ├─ constructorArgsRaw'ı DeployIntent'ten al
            │   (bulunamazsa: tx decode fallback – aşağıda açıklandı)
            │
            └─ VerifyJob oluştur (INSERT ON CONFLICT DO NOTHING):
                {
                  chainId,
                  artSenseAddress: newContractAddress,
                  artSenseTemplate: "ArtSenseV3",
                  txHash,
                  status: "PENDING",
                  deployIntentId   // varsa
                }
```

**Önemli:** Webhook handler'ı burada durur ve hızlıca 200 döner.
Verify işleminin kendisi ayrı bir Worker loop'unda gerçekleşir.
Bu sayede SSE event'leri ve alert'ler gecikme olmadan frontend'e ulaşır.

---

## 6. Backfill akışı

```
runBackfill() – apps/worker/src/lib/backfill.ts
    │
    ├─ Factory logs'ı çek (getLogs, Factory ABI decode)
    │
    ├─ ArtSenseCreated event'i bulunursa:
    │   addKnownContract() – mevcut
    │
    └─ enqueueVerifyJob(event)  ← YENİ
            │
            ├─ DeployIntent'te txHash ile ara (genelde backfill'de yok)
            │
            ├─ Bulunamazsa → tx decode fallback:
            │   eth_getTransactionByHash(txHash)
            │   decodeFunctionData(factoryABI, "createArtSense", tx.input)
            │   → InitParams JSON olarak constructorArgsRaw = decoded args
            │   → DeployIntent kaydı oluştur (kaynak: "backfill")
            │
            └─ VerifyJob oluştur (INSERT ON CONFLICT DO NOTHING)
```

---

## 7. Verify Worker – iç akış

Worker, belirli aralıklarla (örn. her 30 saniye) `PENDING` ve `FAILED_TRANSIENT`
durumundaki job'ları DB'den çeker ve işler.

### 7.1 Temel sorgu

```sql
SELECT * FROM verify_jobs
WHERE status IN ('PENDING', 'FAILED_TRANSIENT')
  AND (next_retry_at IS NULL OR next_retry_at <= NOW())
ORDER BY created_at ASC
LIMIT 5;  -- Rate limit koruması için batch küçük tutulur
```

### 7.2 Job işleme adımları

```
Job: { chainId, artSenseAddress, artSenseTemplate, txHash, deployIntentId }
    │
    ├─ [A] Template yükle
    │       packages/contracts/verify-templates/ArtSenseV3.json
    │       { contractName, compilerVersion, optimizationUsed, runs,
    │         evmVersion, licenseType, sourceCode }
    │
    ├─ [B] Constructor args encode
    │       deployIntent.constructorArgsRaw (JSON)
    │       + ArtSenseV3 ABI constructor fragment
    │       → encodePacked / abi.encode(tuple(InitParams))
    │       → hex string (0x'siz)
    │
    ├─ [C] (Opsiyonel) Bytecode doğrulama
    │       eth_getCode(artSenseAddress)          → onChainBytecode
    │       template.deployedBytecodeHash         → expectedHash
    │       keccak256(onChainBytecode) !== expectedHash → status = FAILED_PERMANENT
    │       (yanlış template, yanlış chain, EOA adresi gibi durumları erkenden yakala)
    │
    ├─ [D] Etherscan verifysourcecode isteği
    │       POST https://api-{network}.etherscan.io/api
    │       action=verifysourcecode
    │       {
    │         module: "contract",
    │         action: "verifysourcecode",
    │         contractaddress: artSenseAddress,
    │         sourceCode: template.sourceCode,  // flatten veya standard-json
    │         codeformat: "solidity-single-file" | "solidity-standard-json-input",
    │         contractname: "ArtSenseV3",
    │         compilerversion: template.compilerVersion,
    │         optimizationUsed: template.optimizationUsed,
    │         runs: template.runs,
    │         constructorArguements: encodedArgs,  // [sic] Etherscan typo
    │         evmversion: template.evmVersion,
    │         licenseType: template.licenseType,
    │         apikey: ETHERSCAN_API_KEY
    │       }
    │       Başarılı → result: guid string → status = SUBMITTED, etherscanGuid = guid
    │       "Contract source code already verified" → status = ALREADY_VERIFIED
    │       Hata → aşağıdaki retry kararına gider
    │
    └─ [E] Polling döngüsü (status = SUBMITTED ise)
            GET https://api-{network}.etherscan.io/api
            ?module=contract&action=checkverifystatus&guid={guid}&apikey={key}
            │
            ├─ result = "Pass - Verified"
            │   status = VERIFIED
            │   etherscanUrl = https://{network}.etherscan.io/address/{artSenseAddress}#code
            │   KnownContract.verificationStatus güncelle
            │
            ├─ result = "Fail - ..."
            │   Kalıcı mı geçici mi? (aşağıda karar tablosu)
            │
            └─ result = "Pending in queue"
                Bekle, bir sonraki Worker döngüsünde tekrar poll et
```

### 7.3 Hata karar tablosu

| Durum | Etherscan mesajı / HTTP kodu | Aksiyon |
|---|---|---|
| Rate limit | `429` / "Max rate limit reached" | `FAILED_TRANSIENT` + backoff |
| Timeout / network | Herhangi timeout hatası | `FAILED_TRANSIENT` + backoff |
| Pending in queue | result = "Pending in queue" | `POLLING` + kısa bekle |
| Already verified | "Contract source code already verified" | `ALREADY_VERIFIED` (başarı) |
| Bytecode mismatch | Step C başarısız | `FAILED_PERMANENT` |
| Invalid constructor | "Invalid constructor arguments" | `FAILED_PERMANENT` |
| Source mismatch | "Bytecode does not match" | `FAILED_PERMANENT` |
| Unknown API error | Diğer | `FAILED_TRANSIENT` (max 10 deneme) |

### 7.4 Exponential backoff

```
retryCount 1 →  30 saniye
retryCount 2 →  2 dakika
retryCount 3 →  10 dakika
retryCount 4 →  30 dakika
retryCount ≥ 5 → FAILED_PERMANENT (manuel müdahale)
```

---

## 8. Etherscan API istemcisi – soyutlama katmanı

Farklı chain'leri destekleyebilmek için bir `ScanClient` soyutlaması önerilir:

```
chainId  →  ScanClient config
─────────────────────────────
1        →  https://api.etherscan.io    + ETHERSCAN_MAINNET_API_KEY
11155111 →  https://api-sepolia.etherscan.io  + ETHERSCAN_SEPOLIA_API_KEY
8453     →  https://api.basescan.org   + BASESCAN_API_KEY
84532    →  https://api-sepolia.basescan.org  + BASESCAN_SEPOLIA_API_KEY
```

API key'leri yalnızca worker sürecindeki ENV'de tutulur; asla client'a düşmez.

---

## 9. Frontend – verification durumu gösterimi

`KnownContract.verificationStatus` alanı sayesinde UI, her kontrat kartında
bir rozet / durum badge'i gösterebilir:

| Status | UI |
|---|---|
| `PENDING` / `SUBMITTED` / `POLLING` | "Verifying…" (dönen ikon) |
| `VERIFIED` / `ALREADY_VERIFIED` | "Verified ✓" (Etherscan linki ile) |
| `FAILED_PERMANENT` | "Verify failed" (admin uyarısı) |
| `null` | Rozet yok (eski kontratlar) |

Detay panelinde Etherscan linki:
```
https://sepolia.etherscan.io/address/{artSenseAddress}#code
```

---

## 10. Güvenlik notları

- **API key'ler**: Yalnızca `apps/worker` ENV'inde; `.env.local` veya secrets manager.
- **Webhook doğrulama**: `verifyAlchemySignature()` mevcut; job enqueue'si sadece
  doğrulanmış event'ten yapılır.
- **Idempotency**: `VerifyJob` üzerindeki `UNIQUE(chainId, artSenseAddress)` constraint
  ile aynı kontrat için birden fazla job oluşmasının önüne geçilir.
- **"Already Verified" senaryosu**: Etherscan bu cevabı döndürdüğünde hata değil başarı
  olarak işlenir; `ALREADY_VERIFIED` durumuna geçilir.
- **Rate limit koruması**: Worker batch size'ı küçük tutulur (≤5 concurrent job);
  Etherscan'ın ücretsiz planı dakikada 5 istek destekler.

---

## 11. Çoklu contrat versiyonu (ileride)

`ArtSenseV4` gibi bir versiyon geldiğinde:

1. `packages/contracts/verify-templates/ArtSenseV4.json` oluşturulur (yeni Foundry build).
2. Factory ABI güncellenir, `ArtSenseCreated` event'i veya `buildInitParams` versiyonu
   taşıyorsa Worker doğru template'i seçer.
3. Eski `ArtSenseV3` job'ları eski template ile çalışmaya devam eder; geriye dönük
   uyumluluk bozulmaz.

---

## 12. Özet: hangi dosya neyi üstlenir

| Bileşen | Dosya / Paket | Sorumluluk |
|---|---|---|
| Deploy formu | `apps/dashboard/app/factory/page.tsx` | Form değerlerini backend'e gönd |
| Deploy intent API | `apps/dashboard/app/api/deploy-intents/route.ts` (YENİ) | DeployIntent kaydı oluştur |
| Webhook handler | `apps/worker/src/lib/webhook.ts` → factory route | VerifyJob enqueue et |
| Backfill motoru | `apps/worker/src/lib/backfill.ts` | Factory tx decode + VerifyJob enqueue |
| Verify Worker | `apps/worker/src/lib/verify-worker.ts` (YENİ) | Job döngüsü, Etherscan API |
| Etherscan client | `apps/worker/src/lib/etherscan-client.ts` (YENİ) | Multi-chain API wrapper |
| DB modelleri | `packages/db/prisma/schema.prisma` | DeployIntent + VerifyJob tabloları |
| DB fonksiyonları | `packages/db/src/verify.ts` (YENİ) | Job CRUD, status güncelleme |
| Contract templates | `packages/contracts/verify-templates/` (YENİ) | ArtSenseV3.json (Foundry artifact) |
| Frontend rozet | `apps/dashboard/components/` | verificationStatus badge |

---

## 13. "Makefile + forge verify-contract" yaklaşımının analizi

### 13.1 Öneri nedir?

`foundry/Makefile`'a yeni bir hedef eklenerek worker'ın bu komutu subprocess ile
çalıştırması:

```makefile
verify-artsense:
	forge verify-contract \
		--chain-id $(CHAIN_ID) \
		--constructor-args $(ENCODED_ARGS) \
		$(CONTRACT_ADDRESS) \
		src/ArtSenseV3.sol:ArtSenseV3
```

Worker event'i aldığında `exec("make verify-artsense ...")` veya
`exec("forge verify-contract ...")` şeklinde shell komutu çalıştırır.

---

### 13.2 Gerçek avantajları

**Compiler ayarları otomatik doğru olur.**  
`forge verify-contract`, `foundry.toml` dosyasını okur:

```toml
# foundry/foundry.toml
optimizer        = true
optimizer_runs   = 2000
via_ir           = true
```

Bu değerleri Etherscan'a otomatik iletir. Manuel olarak "compilerVersion'ı nereden
alayım, viaIR'ı eklemeyi unutursam ne olur" gibi sorunlar yaşanmaz.
Bu, Makefile yaklaşımının en güçlü yanıdır.

**Constructor args encoding forge'un işi.**  
`--constructor-args` bayrağına ham hex vermek yeterli; forge kalan detayları çözer.

**Kaynak kod yönetimi forge'un işi.**  
Flatten ya da standard-json-input seçimi, import çözümleme, remapping, hepsi
`forge verify-contract` tarafından halledilir.

---

### 13.3 Ciddi dezavantajları

**1. Worker container'ında forge kurulu olması gerekir.**

Worker bir Node.js sürecidir ve Docker gibi bir ortamda çalışır. `forge` ikili
dosyası Rust tabanlı, ~100 MB+ bağımlılık ağırlığına sahiptir. Worker image'ına
eklenmesi:
- Docker image boyutunu önemli ölçüde artırır.
- Worker, Foundry toolchain'inin belirli bir versiyonuna kilitlenir.
- CI/CD pipeline'ı karmaşıklaşır.

**2. Worker'ın foundry kaynak dosyalarına erişimi gerekir.**

`forge verify-contract` yerel kaynak dosyalarını kullanır. Bu demektir:
- Worker runtime ortamında `foundry/src/ArtSenseV3.sol` ve tüm bağımlılıkları
  (`lib/openzeppelin-contracts/`, `lib/ERC721A/` vb.) bulunmalıdır.
- Worker mono-repodaki `foundry/` klasörüne filesystem bağımlılığı kazanır.
- Kontrat kaynak kodu değiştiğinde worker container'ının da güncellenmesi gerekir.

Bu durum, production altyapısında son derece alışılmadık ve riskli bir bağımlılıktır.
Worker'ın bağımsız bir servis olarak konuşlanmasını engeller.

**3. Subprocess hata yönetimi yapılandırılmamıştır.**

API çağrısı yerine shell subprocess:
- Çıkış kodu (`exit 0` / `exit 1`) bazen yanıltıcıdır.
  `forge verify-contract` başarıyla submit ettiğinde 0 döner ama verification
  henüz "Pending in queue" aşamasındadır; gerçek sonuç bilinmez.
- Hata mesajları stdout/stderr'dan parse edilmelidir; bu kırılgan bir yaklaşımdır.
- Rate limit, "already verified", "bytecode mismatch" gibi durumları
  process çıkış kodu üzerinden ayırt etmek mümkün değildir.

**4. Polling yönetimi imkânsızlaşır.**

Bölüm 7'de tanımlanan polling döngüsü (`SUBMITTED → POLLING → VERIFIED`)
subprocess tabanlı bir yaklaşımla sağlıklı yönetilemez:
- `forge verify-contract` komutu submit sonrası durur; polling için ayrı
  bir mekanizma yine gerekir.
- `VerifyJob` tablosundaki `status`, `retryCount`, `nextRetryAt` gibi state
  işlemlerini subprocess üzerinden koordine etmek mümkün değildir.

**5. Makefile bir geliştirici aracıdır, production servisi değildir.**

Mevcut `foundry/Makefile` deploy, test, admin işlemleri için kurulmuş bir
**dev/ops aracıdır**. Bunu production worker'ın çalışma döngüsüne dahil etmek
sorumluluk sınırlarını önemli ölçüde karıştırır.

---

### 13.4 Hangi senaryoda Makefile yaklaşımı mantıklıdır?

Makefile üzerinde `forge verify-contract` mantıklıdır **deploy sırasında**:

```makefile
deploy: require-auth require-verify-key require-mainnet-confirm
    $(call FORGE_DEPLOY_SCRIPT,$(DEPLOY_SCRIPT_V3))
    @$(MAKE) update-latest-deployment
```

Mevcut Makefile'da zaten `VERIFY=true` ile deployment + verification aynı anda
yapılabilmektedir. Bu, Factory'nin kendisini veya `ArtSenseV3` implementation
kontratını deployment anında verify etmek için mükemmel bir yöntemdir.

Ancak Factory üzerinden dinamik olarak deploy edilen her yeni instance için bu
yöntem uygun değildir; çünkü her yeni instance bir Makefile çağrısı değil,
bir on-chain event'tir.

---

### 13.5 Sonuç

| Yaklaşım | Uygun olduğu yer | Uygun olmadığı yer |
|---|---|---|
| `make deploy VERIFY=true` | Factory veya ArtSenseV3 *impl* deploy'u | Factory'den çıkan her instance |
| `forge verify-contract` (Makefile hedefi) | Manuel / tek seferlik verify | Worker otomasyonu |
| Etherscan API (worker içi) | Her yeni ArtSense instance'ı | — |

**Öneri:** İki yaklaşımı bir arada kullan.
- Factory veya implementation kontratlarını deploy ederken: `VERIFY=true` flag
  ile `make deploy` (zaten mevcut).
- Her yeni `ArtSenseCreated` event'i için: Worker içindeki Etherscan API istemcisi.

---

## 14. "Foundry artifact compiler ayarları = on-chain bytecode" garantisi

### 14.1 Soru

> Factory, frontend arayüzü üzerinden çağrıldığında deploy edilen ArtSenseV3'ün
> bytecode'u, Foundry ile build ettiğimiz artifact'taki değerlerle aynı olduğunu
> nasıl bilebiliriz?

Bu doğru ve önemli bir soru. Yanıt, Solidity ve EVM'in derleme modelinde saklıdır.

---

### 14.2 Creation code'un Factory içine gömülmesi

Solidity'de `new ArtSenseV3(params)` ifadesi derlendiğinde:

```solidity
// ArtSenseFactory.sol (basitleştirilmiş)
function createArtSense(ArtSenseV3.InitParams memory params)
    external returns (ArtSenseV3)
{
    ArtSenseV3 artsense = new ArtSenseV3(params);
    // ...
}
```

Compiler bu ifadeyi şöyle çevirir:

1. `ArtSenseV3`'ün **creation code** (init bytecode)'u, derleme anında Factory
   kontratının bytecode'una **doğrudan gömülür**.
2. Runtime'da `createArtSense()` çağrıldığında EVM bu gömülü creation code'u
   alır, constructor arg'larını ekler ve `CREATE` opcode ile yeni kontratı deploy
   eder.
3. Ortaya çıkan **deployed/runtime bytecode** = `ArtSenseV3`'ün Foundry artifact'ında
   bulunan `deployedBytecode` alanıyla birebir aynıdır.

**Kritik sonuç:**  
Factory'yi compile eden Foundry build hangi `optimizer_runs`, `via_ir` ve
`compilerVersion` ayarlarını kullandıysa, o build'in ürettiği `ArtSenseV3.json`
artifact'ı, bu Factory'den deploy edilecek tüm instance'ların runtime bytecode'u
ile matematiksek olarak eşdeğerdir.

---

### 14.3 Garantinin zinciri

```
foundry.toml
  optimizer = true
  optimizer_runs = 2000
  via_ir = true
        │
        ▼
forge build
        │
        ├──► ArtSenseV3.json (artifact)
        │    ├── deployedBytecode: "0x608060..."  ← beklenen runtime bytecode
        │    ├── compilerVersion: "v0.8.23+commit.f704f362"
        │    ├── optimizer: true / runs: 2000 / viaIR: true
        │    └── abi: [...]
        │
        └──► ArtSenseFactory.json (artifact)
             └── bytecode içine gömülü: ArtSenseV3 creation code
                        │
                        ▼
              forge script DeployArtSenseFactory.s.sol --broadcast
                        │
                        ▼
              On-chain Factory (Sepolia / Mainnet)
              factory.createArtSense(params) çağrıldığında
                        │
                        ▼
              Yeni ArtSenseV3 instance
              runtime bytecode = ArtSenseV3.json.deployedBytecode   ✓
```

Frontend'deki `proposeFactoryCreateArtSense()` ve ardından Safe üzerindeki
execution, tamamen bu Factory kontratının `createArtSense()` fonksiyonunu
çağırır. Factory kontratı on-chain'de olduğu için, hangi arayüzden çağrılırsa
çağrılsın, üretilen ArtSenseV3 bytecode değişmez.

---

### 14.4 Garantinin geçersiz olduğu durumlar

Bunu bilerek takip etmek gerekir:

| Senaryo | Sonuç | Tespit yöntemi |
|---|---|---|
| Factory güncellendi (yeni versiyon deploy edildi) | Yeni ArtSenseV3 instance'ları farklı bytecode üretir | Bytecode hash check (bkz. Bölüm 7.2 Adım C) |
| `foundry.toml` değiştirildi, artifact güncellenmedi | Lokal artifact ≠ on-chain bytecode | Bytecode hash check |
| Factory yanlış branch/commit'ten build edildi | Artifact ile uyumsuz | Bytecode hash check |
| Minimal proxy (EIP-1167) veya upgradeable proxy | Runtime bytecode = proxy bytecode, implementation farklı | Ayrı implementation verify akışı gerekir |

Tüm bu durumlar **Bölüm 7.2 Adım C**'deki bytecode karşılaştırması ile
otomatik olarak yakalanır. Hash eşleşmezse verify job `FAILED_PERMANENT` olur
ve hata logu "bytecode mismatch" olarak kaydedilir.

---

### 14.5 Artifact'ı "ground truth" olarak kilitlemek

Factory'nin deployment'ı sırasında, o anda kullanılan `ArtSenseV3.json`
artifact'ındaki `deployedBytecode` hash'ini kayıt altına almak güçlü bir
güvence sağlar:

```json
// packages/contracts/verify-templates/ArtSenseV3.json
{
  "contractName": "ArtSenseV3",
  "compilerVersion": "v0.8.23+commit.f704f362",
  "optimizationUsed": 1,
  "runs": 2000,
  "viaIR": true,
  "evmVersion": "paris",
  "licenseType": "MIT",
  "sourceCode": "...",
  "deployedBytecodeHash": "0xabc123...",   ← Factory deploy anında hesaplanır
  "factoryAddress": "0x...",               ← Bu template hangi Factory'e aittir
  "factoryDeployTxHash": "0x..."           ← Factory deployment tx
}
```

Bu dosya artık şunu garanti eder:
- "Bu Factory'den çıkan tüm ArtSenseV3'lerin runtime bytecode hash'i bu olmalıdır."
- Bir sonraki Factory versiyonu deploy edildiğinde yeni bir template eklenir.
- Bytecode check'te bu `deployedBytecodeHash` referans alınır.

---

### 14.6 `via_ir = true` – özellikle dikkat edilmesi gereken ayar

`foundry.toml`'da `via_ir = true` bulunmaktadır. Bu ayar:

- Solidity compiler'ın kaynak kodu önce **Yul intermediate representation**'a,
  oradan EVM bytecode'a çevirmesi anlamına gelir.
- Bu pipeline olmadan compile edilen bytecode farklı olur; Etherscan verify
  başarısız olur.

Etherscan'ın standard-json-input API'sinde bu ayar şöyle iletilir:

```json
{
  "settings": {
    "viaIR": true,
    "optimizer": { "enabled": true, "runs": 2000 },
    "outputSelection": { ... }
  }
}
```

`forge verify-contract` bu ayarı `foundry.toml`'dan otomatik okur.
Etherscan API doğrudan kullanılıyorsa (worker içi) bu alan **manuel olarak**
`standard-json-input` settings bloğuna eklenmek zorundadır. Unutulması halinde
bytecode üretilir ama on-chain bytecode ile eşleşmez ve verify başarısız olur.

Bu nedenle verify template dosyasında `"viaIR": true` bir alan olarak
tutulmalı ve worker bunu standard-json-input settings'e mutlaka eklemelidir.

---

### 14.7 Özet yanıt

> "Frontend arayüzünden Factory'ye yapılan çağrıda compiler ayarlarının doğru
> olduğunu nereden bileceğiz?"

**Bilmemize gerek yok** — çünkü arayüzden gelen çağrı sadece Factory'nin
`createArtSense()` fonksiyonunu tetikler. Hangi bytecode deploy edileceğini
arayüz değil, Factory'nin **on-chain** bytecode'u belirler. Factory'nin
bytecode'u ise tamamen derleme anında, yani `forge build` sırasında sabitlenmiştir.

Tek güvence adımı: Factory deploy edildiğinde, o build'in `ArtSenseV3.json`
artifact'ındaki `deployedBytecodeHash` değeri `verify-templates/ArtSenseV3.json`'a
kaydedilir. Bundan sonra her verify job'unda Adım C çalışır:

```
eth_getCode(artSenseAddress) → keccak256 → karşılaştır → deployedBytecodeHash
```

Eşleşme → artifact doğru, verify başlatılabilir.  
Eşleşmeme → yanlış template veya Factory değişmiş, `FAILED_PERMANENT` olarak işaretle.
