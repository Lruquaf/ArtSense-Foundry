# Actions Sayfası Tx History → Audit Log Dönüşümü: Analiz ve Çözüm Dokümanı

**Tarih:** 25 Şubat 2025  
**Amaç:** Mevcut tx history akışlarını ve Recent Transactions alanını inceleyip, tüm Safe/EOA işlemleri için veritabanı tabanlı kapsamlı bir audit log sistemine dönüşüm seçeneklerini ve akışları anlatan analiz dokümanı.  
**Kod değişikliği yapılmamıştır; sadece analiz ve öneriler sunulmaktadır.**

---

## 1. Mevcut Yapı Özeti

### 1.1 Actions Sayfası Düzeni

- **Konum:** `apps/dashboard/app/actions/page.tsx`
- **Üst bölüm (flex):**
  - **Sol 2/3:** Safe Proposal (Pending) – `SafeProposalList`
  - **Sağ 1/3:** Recent Transactions – `TransactionHistoryWidget`
- **Alt bölüm:** Kategorilere ayrılmış action kartları (`CategorySection` → her kategori için owner fonksiyonlar)

Yani “tx history” dediğimiz şey şu an **sadece sağdaki “Recent Transactions” widget’ı** ve bunu besleyen **localStorage tabanlı** akıştır.

### 1.2 Mevcut Tx History Veri Modeli (Frontend)

**Tip:** `TransactionHistoryItem` (`apps/dashboard/lib/tx-builder/types.ts`)

| Alan | Tip | Açıklama |
|------|-----|----------|
| `id` | string | Benzersiz id (`hash-Date.now()`) |
| `functionName` | OwnerFunction | Örn. ownerMint, withdraw, setSaleEnabled |
| `hash` | string | EOA: on-chain tx hash; Safe: safeTxHash |
| `status` | TxStatus | idle \| pending \| success \| error |
| `timestamp` | number | Eklenme zamanı (Date.now()) |
| `params` | Record<string, any>? | Fonksiyon parametreleri (opsiyonel) |
| `mode` | TransactionMode? | "eoa" \| "safe" |
| `safeTxHash` | string? | Safe proposal hash (Safe modunda) |
| `executedTxHash` | string? | Safe execute sonrası on-chain hash |
| `from` | string? | İşlemi başlatan cüzdan adresi |

**Saklama:**  
- **localStorage** anahtarı: `artsensev3_tx_history`  
- Maksimum **100** kayıt (en yeniden eskiye), aynı sekme ve cross-tab senkron için custom event: `artsensev3_tx_history_updated`

### 1.3 Mevcut Tx History Akışları

#### A) EOA (Doğrudan imza) Akışı

1. Kullanıcı Actions’ta bir fonksiyon kartında “Execute” tıklar.
2. `useTransactionCard` → `handleExecute`:
   - `detectTransactionMode` → mode: `"eoa"`.
   - `sendTransaction(functionDef, params)` (Thirdweb) → on-chain tx gönderilir, **hash** döner.
   - `addTransaction(functionName, hash, params, "eoa", undefined, account.address)` ile **tx history’e eklenir** (pending).
3. **useTxHistory** bu kaydı localStorage’a yazar; **TransactionHistoryWidget** listeyi gösterir.
4. **useTxHistory** içinde EOA için **polling** (waitForReceipt) ile receipt gelince `updateTransaction(hash, { status: "success" \| "error" })` çağrılır.
5. **useTransactionStatus** (receipt) + `updateTransaction` ile kart ve widget’taki status güncellenir.

**Özet:** EOA tx’i sadece frontend’de; hash, functionName, params, from, timestamp localStorage’da. Backend’e gönderilmiyor.

#### B) Safe (Multisig proposal) Akışı

1. Kullanıcı Safe gerektiren veya Safe ile seçilen modda işlem yapar.
2. `useTransactionCard` → `handleExecute`:
   - `detectTransactionMode` → mode: `"safe"`.
   - `proposeSafeTransaction(contract, signer, functionName, params, wallet, chainId)` → Safe Transaction Service’e proposal oluşturulur, **safeTxHash** döner.
   - `addTransaction(functionName, safeTxHash, params, "safe", safeTxHash, account.address)` ile **tx history’e eklenir** (pending).
3. **SafeProposalList** pending proposal’ı gösterir; kullanıcı “Sign” / “Execute” yapar.
4. **Execute** sonrası `useSafeTransaction().executeTransaction(safeTxHash)` → on-chain **executedTxHash** alınır.
5. **SafeProposalList** `updateTransaction(safeTxHash, { status: "success", executedTxHash })` ile **tx history’i günceller**.
6. Widget’ta artık “executedTxHash” varsa Etherscan linki bu hash’e gider.

**Özet:** Safe tarafı da tamamen frontend + localStorage; backend’de bu işlemlere dair bir kayıt yok.

### 1.4 Recent Transactions Widget İçeriği

**Dosya:** `apps/dashboard/components/tx-builder/TransactionHistoryWidget.tsx`

- **Başlık:** “Recent Transactions” + kayıt sayısı.
- **Her satırda:**
  - Status ikonu (pending / success / error)
  - **functionName** (örn. ownerMint, withdraw)
  - Safe ise “Safe” badge
  - Hash (kısaltılmış) → Etherscan linki (EOA veya executed Safe tx)
  - **from** (kısaltılmış)
  - **formatTimeAgo(timestamp)** (X s/m/h/d ago)
  - Status metni (pending / success / error)
- Veri kaynağı: `useTxHistory().history` (localStorage’dan).

### 1.5 Backend Tarafı: Event vs “İşlem”

**Worker + DB:**

- **Event tablosu** (`packages/db/prisma/schema.prisma`): Kontrat **event** log’ları (Transfer, Purchased, Withdraw, RoleGranted vb.) saklanıyor.
- **Kaynak:** Alchemy webhook (Custom GraphQL – block.logs) + gap backfill. Log’lar **decodeEventLog(ArtSenseV3ABI)** ile decode edilip `addBatchFromBackfill` ile yazılıyor.
- **Event** = “kontratın yaydığı log”; **transaction / function call** değil. Yani “kim, hangi fonksiyonu, hangi parametrelerle çağırdı” bilgisi Event tablosunda **yok**. Sadece event tipi, kontrat adresi, txHash, blockNumber, blockTimestamp, logIndex, args (event argümanları) var.

Sonuç:  
- **Tx history (Recent Transactions):** Sadece frontend, localStorage, sadece bu uygulama üzerinden yapılan işlemler.  
- **Event tablosu:** Backend’de sadece kontrat event’leri; “audit log” (her fonksiyon çağrısı, zaman, kontrat, açıklama) yok.

---

## 2. Hedef: Audit Log Sistemi

### 2.1 Amaç (Sizin Cümlelerinizle)

- **Mevcut tx history akışlarını kaldırmak** (localStorage tabanlı Recent Transactions).
- Yerine **tx history odaklı ama kapsamlı bir audit log**:
  - **Herhangi bir kontratta**, **herhangi bir fonksiyon** çağrıldığında bu işlemin veritabanında **audit log** olarak yayınlanması.
  - Zaman, kontrat bilgisi, işlem içeriği, açıklama gibi **detaylı** kayıt.

Yani:

- Tüm **Safe / EOA** işlemleri bu audit log’a düşmeli.
- Veri **kalıcı**, **veritabanında** ve (isterseniz) **tüm kontratlar / tüm fonksiyonlar** için genişletilebilir olmalı.

### 2.2 Audit Log’da Olması İstenen Bilgiler (Öneri)

| Alan | Açıklama | Kaynak (öneri) |
|------|----------|-----------------|
| **Zaman** | İşlem zamanı (on-chain block timestamp veya oluşturulma) | blockTimestamp / createdAt |
| **Kontrat** | Hangi ArtSense (veya kontrat) | contractAddress + isteğe KnownContract name/symbol |
| **İşlem içeriği** | Hangi fonksiyon, hangi parametreler | functionName / selector, params (JSON) |
| **Açıklama** | İnsan okunur özet (örn. “ownerMint(0x…, 10)”) | description (üretilmiş veya sabit metin) |
| **Tx hash** | On-chain tx hash (EOA veya Safe execute sonrası) | transactionHash |
| **Safe tx hash** | Varsa Safe proposal hash | safeTxHash (nullable) |
| **Mod** | EOA / Safe | mode |
| **İşlemi yapan** | EOA signer veya Safe adresi | from / executor |
| **Durum** | pending / success / error | status |
| **Block** | blockNumber (varsa) | blockNumber |

Bunlar hem “tx history” hem “audit” ihtiyacını karşılayacak şekilde tek tabloda toplanabilir.

---

## 3. Veri Kaynağı Seçenekleri (Nereden Audit Log Doldurulacak?)

Üç ana yaklaşım var. Her biri akışı ve mimariyi değiştirir.

### 3.1 Seçenek A: Backend – Zincir Üzerinden Transaction Decode

**Mantık:**  
Worker, bilinen ArtSense kontratlarına giden **transaction**’ları izler (Alchemy webhook’ta “transactions” veya block’taki tx listesi; veya getLogs yerine/getTransaction ile). Her tx için:

- `to` = bilinen kontrat adreslerinden biri,
- `input` = calldata → **decodeFunctionData(ArtSenseV3ABI, input)** ile functionName + args çıkarılır.

Böylece **herhangi bir cüzdan** (dashboard dışından da) kontrata fonksiyon çağrısı yaptığında kayıt oluşur.

**Artıları:**  
- Tek gerçek kaynak = zincir; dashboard’a girmeyen işlemler de (örn. başka UI, script) audit’e düşer.  
- Frontend’e güvenmeye gerek yok.

**Eksileri:**  
- Alchemy webhook payload’ında “transactions” ve `input` alanının gelmesi gerekir (Custom GraphQL / Address Activity yapılandırması).  
- Veya: Webhook’ta sadece log’lar geliyorsa, her log’un `transactionHash`’i ile ayrıca **getTransaction(hash)** çağrısı yapıp `input` decode etmek gerekir (ek RPC, gecikme, rate limit).  
- Safe üzerinden yapılan execute’ta “asıl” çağrı Safe’in gönderdiği tx’te; Safe’in tx’ini decode edince “execDelegateCall” / “execTransaction” içindeki hedef kontrat + data görülür, onu decode etmek gerekir (biraz daha karma).

**Akış özeti:**  
Webhook (veya watchContractEvent benzeri) → gelen tx veya txHash → getTransaction → `to` ∈ knownContracts → decodeFunctionData(input) → AuditLog tablosuna insert (contractAddress, functionName, args, transactionHash, blockNumber, blockTimestamp, from, status vb.).

### 3.2 Seçenek B: Frontend – İşlem Sonrası API ile Bildirim

**Mantık:**  
Dashboard’da EOA veya Safe işlemi başarıyla “gönderildi” / “propose edildi” anında (ve isteğe bağlı execute sonrası) bir **backend API**’ye POST atılır. Body’de: functionName, contractAddress, params, mode, hash (veya safeTxHash), from, timestamp, sonradan executedTxHash vb.

**Artıları:**  
- Basit; mevcut `addTransaction` noktalarına ek bir `await fetch('/api/audit-log', { method: 'POST', body: ... })` eklenmesi yeterli.  
- Parametreler ve açıklama zaten frontend’de var (FUNCTION_DEFINITIONS, description).  
- Safe execute sonrası `updateTransaction` benzeri bir noktada aynı API’ye PATCH/POST ile executedTxHash ve status güncellenebilir.

**Eksileri:**  
- Sadece **bu dashboard** üzerinden yapılan işlemler kaydedilir. Başka bir client veya script ile yapılan çağrılar audit’e **düşmez**.  
- İstemci manipülasyonu (yanlış/eksik veri) riski vardır; kritik raporlar için zincir kanıtı ile çapraz doğrulama istenebilir.

**Akış özeti:**  
handleExecute (EOA/Safe) → hash/safeTxHash alındıktan sonra → POST /api/audit-log (dashboard’ın backend’i veya worker’a proxy) → Worker veya API route AuditLog tablosuna insert. Safe execute sonrası SafeProposalList → PATCH/POST ile aynı kaydı güncelle.

### 3.3 Seçenek C: Hibrit (Frontend Bildirimi + Backend Doğrulama)

**Mantık:**  
- Frontend yine işlem sonrası API’ye “audit log” kaydı açar (hızlı görünürlük, tx history hissi).  
- Worker, webhook veya periyodik tarama ile aynı **transactionHash** (veya safeTxHash → executedTxHash) için zincirden tx’i alıp decode eder; mevcut kaydı “on-chain doğrulandı” veya “zincirde yok” diye güncelleyebilir / çakışan kayıtları birleştirir.

**Artıları:**  
- Hem hızlı UI (frontend bildirimi) hem ileride “sadece zincirden” raporlama imkânı.  
- Dashboard dışı işlemler sonradan backend tarafında eklenebilir (gap backfill benzeri: belirli block aralığındaki tx’leri decode edip eksik audit kayıtlarını doldurmak).

**Eksileri:**  
- İki kaynak (frontend + zincir) senkron ve idempotency kuralları gerekir (aynı tx iki kez yazılmamalı).

---

## 4. Önerilen Veri Modeli (Audit Log Tablosu)

Mevcut **Event** tablosundan bağımsız, **audit / tx history** odaklı bir tablo önerisi (Prisma örneği):

```prisma
model AuditLog {
  id                String   @id @default(uuid())
  // Zincir / işlem kimliği
  transactionHash    String?  @db.VarChar(66)   // On-chain tx hash (EOA veya Safe execute)
  safeTxHash        String?  @db.VarChar(66)   // Safe proposal hash (Safe modunda)
  blockNumber       BigInt?
  blockTimestamp    BigInt?
  // Kontrat ve işlem
  contractAddress   String   @db.VarChar(42)
  functionName     String   @db.VarChar(80)   // ownerMint, withdraw, ...
  params           Json?                        // Decode edilmiş parametreler
  description      String?  @db.Text          // İnsan okunur özet
  // Kim, nasıl
  mode              String   @db.VarChar(10)   // eoa | safe
  fromAddress      String?  @db.VarChar(42)   // İmzalayan / proposer
  status            String   @db.VarChar(20)  // pending | success | error
  // Zaman
  createdAt         DateTime @default(now())

  @@index([contractAddress, createdAt(sort: Desc)])
  @@index([transactionHash])
  @@index([safeTxHash])
  @@index([fromAddress, createdAt(sort: Desc)])
  @@index([createdAt(sort: Desc)])
  @@map("audit_logs")
}
```

- **Tx history** için: `contractAddress` + `createdAt` (ve isteğe `fromAddress`) ile filtreleyip “Recent Transactions” listesini API’den doldurursunuz.  
- **Audit** için: Aynı tablo; raporlama, filtreleme, export hep buradan yapılır.

---

## 5. Akış Özeti: Mevcut vs Hedef

### 5.1 Kaldırılacak / Değiştirilecek (Mevcut)

- **localStorage** ile tx history tutma → kaldırılacak.
- **useTxHistory**: addTransaction / updateTransaction artık sadece yerel state için değil, **API’ye yazma + API’den okuma** ile değiştirilebilir (veya yeni bir hook: useAuditLog).
- **TransactionHistoryWidget**: Veri kaynağı **API** (GET /api/audit-log veya worker’dan proxy) olacak; gösterim alanları (zaman, kontrat, işlem içeriği, açıklama) audit log alanlarına göre genişletilebilir.
- **SafeProposalList** içindeki `updateTransaction(safeTxHash, { status, executedTxHash })` → yerine audit log API’de ilgili kaydın güncellenmesi (PATCH) tetiklenecek.

### 5.2 Eklenecek (Hedef)

- **Veritabanı:** `AuditLog` (veya benzeri) tablosu; migration.
- **Backend:**  
  - Seçenek A: Worker’da webhook/tx işleme + decodeFunctionData + AuditLog insert (ve gerekirse gap backfill ile geçmiş tx’ler).  
  - Seçenek B: Dashboard veya worker’da POST/PATCH audit-log API’si; frontend’in add/update çağrıları.
  - Seçenek C: Her ikisi + idempotency (transactionHash/safeTxHash ile tekilleştirme).
- **Frontend:**  
  - Actions sayfasında “Recent Transactions” artık API’den; isteğe “Audit Log” sayfası veya filtre (kontrat, tarih, fonksiyon, from) eklenebilir.  
  - EOA/Safe işlem sonrası audit log’a yazma (ve güncelleme) bu API üzerinden.

---

## 6. Kısa Özet ve Sonuç

- **Mevcut tx history:** Sadece Actions sayfasındaki **Recent Transactions** widget’ı; veri **localStorage**’da; **EOA** (execute → addTransaction → receipt polling → update) ve **Safe** (propose → addTransaction; execute → updateTransaction) akışları tamamen frontend.
- **Backend’de** yalnızca kontrat **event**’leri (Event tablosu) var; “kim hangi fonksiyonu çağırdı” audit’i yok.
- **Hedef:** Tüm Safe/EOA işlemleri için **veritabanında**, zaman/kontrat/işlem içeriği/açıklama içeren **audit log**; mevcut tx history’i bu yapıya taşımak.

**Veri kaynağı seçenekleri:**  
- **A)** Sadece backend (zincirden tx decode) → tam kapsam, daha karmaşık.  
- **B)** Sadece frontend (işlem sonrası API) → sadece dashboard, basit.  
- **C)** Hibrit (frontend bildirimi + backend doğrulama/backfill) → dengeli.

**Pratik adım sırası önerisi:**  
1. `AuditLog` tablosunu ve migration’ı ekleyin.  
2. Worker veya dashboard’da **audit-log API** (POST/PATCH + GET list) tanımlayın.  
3. Frontend’de EOA/Safe akışında **addTransaction** yerine (veya yanında) bu API’ye yazın; **updateTransaction** (özellikle Safe execute) için PATCH kullanın.  
4. **TransactionHistoryWidget**’ı bu API’den besleyin; localStorage’ı kademeli kaldırın.  
5. İsterseniz sonra worker tarafında zincirden tx decode (Seçenek A/C) ile hem doğrulama hem dashboard dışı işlemleri audit’e ekleyin.

Bu doküman, kod değişikliği yapmadan mevcut akışları ve audit log’a dönüşüm seçeneklerini özetlemek için hazırlanmıştır. Uygulama detayları (API route’ları, env, decode edilecek ABI listesi) bir sonraki teknik taslakta netleştirilebilir.
