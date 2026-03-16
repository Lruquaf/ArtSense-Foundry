# Role Batch Mode – Uygulama Planı

**Tarih:** 13 Mart 2026  
**Versiyon:** 1.1  
**Durum:** Araştırma ve Planlama  
**Giriş:** `apps/dashboard/app/actions/page.tsx` – Admin Actions sayfası

---

## 1. Özet

Bu doküman, `grantRole`, `revokeRole` ve `renounceRole` fonksiyonları için **role batch modu** tasarımını ve uygulama planını içerir. Bu mod, mevcut batch altyapısına **tam entegre** olacak; ayrı hook’lar, akışlar veya bileşenler yerine mevcut modüller genişletilecektir.

**Temel kararlar:**
- **Entegrasyon:** Mevcut `useBatchTxBuilder`, `BatchTransactionModal`, `encoding` modülleri genişletilir
- **Batch mode tipi:** `batchModeType: "multi-row" | "multi-contract"` ile iki batch türü tek çatı altında
- **renounceRole:** `callerConfirmation` bağlı cüzdan ile otomatik ve zorunlu doldurulur (değiştirilemez)
- **Görsel ayrım:** grant/revoke → yeşil–bordo gradient; renounceRole → bordo çerçeve

---

## 2. Mevcut Sistem Analizi

### 2.1 Actions Sayfası Akışı

```
apps/dashboard/app/actions/page.tsx
    └── CategorySection (her kategori için)
            └── TransactionCard (her fonksiyon için)
                    ├── Single mode: ParameterInput + Execute
                    └── Batch mode (supportsBatchMode && !requiresSafe): batchRows + Execute batch
```

- **CategorySection:** Kategori başlığı ve fonksiyon kartlarını render eder
- **TransactionCard:** Fonksiyon parametreleri, batch toggle, execute butonu ve modalleri yönetir

### 2.2 Mevcut Batch Modu (purchaseForWeb2User)

| Özellik | Değer |
|---------|-------|
| `supportsBatchMode` | `true` |
| `requiresSafe` | `false` |
| Batch input | Birden fazla satır: `{ to, quantity }[]` |
| Hedef kontrat | `selectedContract` (tek kontrat) |
| Akış | EOA → BatchTransactionModal → `useBatchTxBuilder.sendBatchTransaction` |
| Teknik | EIP-5792 `wallet_sendCalls` veya sıralı `sendTransaction` |

**Kod referansları:**
- `apps/dashboard/lib/tx-builder/functions.ts` – `purchaseForWeb2User` tanımı
- `apps/dashboard/components/tx-builder/TransactionCard.tsx` – batch toggle, batchRows, BatchTransactionModal
- `apps/dashboard/lib/hooks/useBatchTxBuilder.ts` – `buildBatchCallsForEIP5792` / `buildBatchPreparedTransactions`
- `apps/dashboard/lib/tx-builder/encoding.ts` – tek kontrat adresine birden fazla çağrı

### 2.3 Role Fonksiyonları Mevcut Durumu

| Fonksiyon | Params | requiresSafe | supportsBatchMode |
|-----------|-------|--------------|--------------------|
| grantRole | role (bytes32), account (address) | true | - |
| revokeRole | role (bytes32), account (address) | true | - |
| renounceRole | role (bytes32), callerConfirmation (address) | false | - |

- **grantRole / revokeRole:** Admin/signer verir/alır → Safe multisig gerekli
- **renounceRole:** Kendi rolünü bırakır (`msg.sender == callerConfirmation`) → multisig değil, direkt EOA

### 2.4 Bilinen Kontrat Listesi

Kontrat listesi iki kaynaktan gelir:

1. **Worker API** (`/api/known-contracts`) – DB’deki known contracts (webhook/sync ile güncellenir)
2. **Fallback:** Factory `getAllArtSense()` – API ulaşılamazsa

**Kod referansları:**
- `apps/dashboard/lib/hooks/useArtSenseContractList.ts` – `list: ArtSenseContractItem[]`
- `apps/dashboard/lib/context/SelectedContractContext.tsx` – `list`, `selectedContract`
- `ArtSenseContractItem`: `{ artsense, name, symbol, deployedAt }`

### 2.5 Safe Akışı

**Propose:**
- `proposeSafeTransaction(contractAddress, signerAddress, functionName, paramValues)`
- `createTransaction({ transactions: [singleTx] })` → Safe Transaction Service’e gönderilir
- Tek transaction: `{ to, value, data, operation }`

**Batch desteği (Safe SDK):**
- `createTransaction({ transactions: [tx1, tx2, ...] })` → MultiSend otomatik kullanılır
- Tüm işlemler atomik: hepsi başarılı veya hepsi iptal

**Kod referansları:**
- `apps/dashboard/lib/safe/proposal.ts` – `proposeSafeTransaction`, `createTransaction`
- `apps/dashboard/lib/safe/signing.ts` – `tx.transactions` array ile batch destekli
- `apps/dashboard/lib/safe/execution.ts` – aynı şekilde batch destekli
- `apps/dashboard/lib/hooks/useSafeProposals.ts` – batch tx’leri filtreler, ilk ArtSense tx’i gösterir

---

## 3. Role Batch Modu Tasarımı

### 3.1 Temel Farklar

| Özellik | purchaseForWeb2User Batch | Role Batch |
|---------|---------------------------|------------|
| Input | Çoklu satır (to, quantity) | Tek role + tek address |
| Hedef | `selectedContract` (1 kontrat) | `list` (tüm bilinen kontratlar) |
| Param rows oluşturma | Kullanıcı manuel ekler | Otomatik: `list.map(c => ({ role, account }))` |
| grantRole/revokeRole | - | Safe propose → sign → execute |
| renounceRole | - | EOA direkt batch execute |

### 3.2 grantRole / revokeRole Batch Akışı

```
1. Kullanıcı batch modunu açar
2. role (bytes32) ve account (address) girer
3. "Propose Transaction" butonuna basar
4. Modal açılır: tüm kontratlar listelenir, detaylar gösterilir
5. Onay → proposeSafeBatchTransaction çağrılır
   - transactions: list.map(addr => ({ to: addr, value: "0", data: encodeTransaction(...), operation: 0 }))
   - createTransaction({ transactions }) → Safe API
6. İmza sonrası proposal Safe’e düşer
7. Standart Safe akışı: diğer signer’lar imzalar → execute
```

### 3.3 renounceRole Batch Akışı

```
1. Kullanıcı batch modunu açar
2. role (bytes32) girer – callerConfirmation otomatik doldurulur (bağlı cüzdan, zorunlu, değiştirilemez)
3. "Execute batch" butonuna basar
4. Modal açılır: tüm kontratlar listelenir
5. Onay → useBatchTxBuilder (genişletilmiş) çağrılır
   - batchModeType === "multi-contract" → buildMultiContractBatchCalls(list, "renounceRole", { role, callerConfirmation })
   - EIP-5792 veya sıralı sendTransaction
6. Direkt on-chain execute (Safe yok)
```

### 3.4 renounceRole Özel Durumu – Otomatik callerConfirmation

- `renounceRole(role, account)` – OpenZeppelin AccessControl’de `account` parametresi `msg.sender` ile eşleşmeli
- Yani sadece **kendi rolünü** bırakabilirsin; başka bir adres yazılamaz
- **UI:** `callerConfirmation` alanı bağlı cüzdan adresi ile **otomatik ve zorunlu** doldurulur
- Alan **read-only** veya **disabled** gösterilir; "Bağlı cüzdan: 0x…" metni ile gösterilir
- Cüzdan bağlı değilse batch modu kullanılamaz veya uyarı gösterilir

---

## 4. Teknik Uygulama Planı

### 4.1 FunctionDefinition Genişletmesi – batchModeType

Mevcut `supportsBatchMode` korunur; batch tipi `batchModeType` ile ayrılır:

```ts
// types.ts
supportsBatchMode?: boolean;  // Mevcut – batch toggle gösterilir
batchModeType?: "multi-row" | "multi-contract";  // Varsayılan: "multi-row"
```

| batchModeType | Kullanım | Input | Hedef |
|--------------|----------|-------|-------|
| `"multi-row"` (veya undefined) | purchaseForWeb2User, refundForWeb2User, payProceeds | Çoklu satır, manuel | selectedContract |
| `"multi-contract"` | grantRole, revokeRole, renounceRole | Tek role + account/callerConfirmation | list (tüm kontratlar) |

**functions.ts:**
- grantRole, revokeRole, renounceRole: `supportsBatchMode: true`, `batchModeType: "multi-contract"`
- purchaseForWeb2User vb.: `supportsBatchMode: true`, `batchModeType: "multi-row"` (veya belirtilmezse varsayılan)

**Batch toggle görünürlüğü:**
- `supportsBatchMode === true` → batch toggle her zaman gösterilir (requiresSafe olsa bile)
- Böylece grant/revoke için de batch modu açılabilir

### 4.2 UI Değişiklikleri (TransactionCard)

**Batch toggle:**
- `supportsBatchMode` true ise gösterilir (requiresSafe kontrolü kaldırılır)

**multi-contract modunda input:**
- `batchRows` kullanılmaz
- grant/revoke: `{ role, account }` – iki parametre
- renounce: `{ role }` + callerConfirmation otomatik (bağlı cüzdan, read-only)
- "Tüm bilinen kontratlara uygula (N kontrat)" bilgisi gösterilir

**Buton metni:**
- grantRole/revokeRole batch: "Propose Transaction" (Safe)
- renounceRole batch: "Execute batch (N contracts)"

### 4.2.1 Kart Çerçeve Stilleri

| Fonksiyon | Çerçeve |
|-----------|---------|
| grantRole, revokeRole (tek mod) | Yeşil (`border-green-500`) – mevcut |
| grantRole, revokeRole (batch mod) | Yeşil–bordo gradient (`border` + `from-green-500 to-rose-800` veya benzeri) |
| renounceRole (tek veya batch) | Bordo (`border-rose-700` / `border-rose-800`) |

**Tailwind örnekleri:**
- renounceRole: `border-2 border-rose-700 bg-rose-50/30 dark:bg-rose-950/20 dark:border-rose-700`
- grant/revoke batch: `border-2 border-transparent bg-gradient-to-r from-green-500/20 via-green-500/10 to-rose-700/20 dark:from-green-950/40 dark:to-rose-950/30` + `[border-image:linear-gradient(...)]` veya `ring-2 ring-green-500 ring-rose-700` gibi bir çözüm

**Gradient border implementasyonu (Tailwind):**
- Seçenek 1: `bg-gradient-to-r from-green-500/20 via-green-400/10 to-rose-700/20` + `border-l-4 border-green-500` (sol kenar vurgu)
- Seçenek 2: `relative` + `before:absolute before:inset-0 before:rounded-xl before:p-[2px] before:bg-gradient-to-r before:from-green-500 before:to-rose-700 before:-z-10` (gradient çerçeve)
- Seçenek 3: `ring-2 ring-green-500` + batch modda `ring-rose-600` override veya `ring-offset-2` ile çift renk hissi

### 4.3 Mevcut Modüllere Tam Entegrasyon

**Ayrı hook/modal yok** – tüm işlem mevcut modüllerde yapılır:

| Modül | Genişletme |
|-------|------------|
| `encoding.ts` | `buildMultiContractBatchTransactions`, `buildMultiContractBatchCallsForEIP5792` eklenir; `useBatchTxBuilder` bunları `batchModeType === "multi-contract"` iken kullanır |
| `useBatchTxBuilder.ts` | `batchModeType` ve `contractList` parametreleri eklenir; multi-contract ise `list` kullanılır, multi-row ise mevcut `selectedContract` + `paramRows` |
| `proposal.ts` | `proposeSafeBatchTransaction` eklenir; `proposeSafeTransaction` tek tx için, batch için yeni fonksiyon |
| `BatchTransactionModal.tsx` | `batchModeType`, `contractList`, `isSafeFlow` props ile genişletilir; multi-contract’ta kontrat listesi tablosu gösterilir |
| `TransactionCard.tsx` | Tüm batch mantığı burada; `batchModeType`’a göre `buildBatchParamRows` / `handleExecuteBatch` / `handleExecuteWithModal` dallanır |

### 4.4 Encoding – Multi-Contract Batch

```ts
// encoding.ts - Yeni fonksiyon
export function buildMultiContractBatchTransactions(
  client,
  chain,
  contractAddresses: `0x${string}`[],
  functionName: OwnerFunction,
  paramValues: Record<string, any>
): PreparedTransaction[] {
  const params = prepareTransactionParams(functionName, paramValues);
  const data = encodeTransaction(functionName, params);
  return contractAddresses.map((to) =>
    prepareTransaction({ client, chain, to, data, value: 0n })
  );
}
```

Aynı mantık EIP-5792 için:
```ts
export function buildMultiContractBatchCallsForEIP5792(
  client, chain,
  contractAddresses: `0x${string}`[],
  functionName: OwnerFunction,
  paramValues: Record<string, any>
): PreparedSendCall[]
```

### 4.5 Safe Proposal – Batch

```ts
// proposal.ts - Yeni fonksiyon
export async function proposeSafeBatchTransaction(
  contractAddresses: `0x${string}`[],
  signerAddress: string,
  functionName: OwnerFunction,
  paramValues: Record<string, unknown>,
  wallet?: Wallet,
  chainId?: number
): Promise<string> {
  const params = prepareTransactionParams(functionName, paramValues);
  const data = encodeTransaction(functionName, params);
  
  const transactions = contractAddresses.map((addr) => ({
    to: getAddress(addr),
    value: "0",
    data,
    operation: 0,
  }));

  const safeTransaction = await safeSdk.createTransaction({
    transactions,
  });
  // ... sign, proposeTransactionDirect (mevcut akış)
}
```

### 4.6 useSafeProposals Uyumluluğu

Mevcut `useSafeProposals` batch tx’leri zaten destekliyor:
- `tx.transactions` array’inden ArtSense hedefli tx’leri buluyor
- Role batch proposal’da tüm tx’ler ArtSense’e gideceği için ilk tx parse edilecek
- Görüntüleme: "grantRole (batch × N)" gibi bir açıklama eklenebilir (opsiyonel)

### 4.7 Audit Log

- **grant/revoke batch:** `mode: "safe"`, `safeActionType: "propose"`, `params: { batch: true, itemCount: N, contracts: [...], role, account }`
- **renounce batch:** `mode: "eoa"`, `params: { batch: true, itemCount: N, contracts: [...], role, callerConfirmation }`

---

## 5. Uygulama Adımları

### Faz 1: Altyapı (Encoding + Safe)

1. `types.ts`: `batchModeType?: "multi-row" | "multi-contract"` ekle
2. `encoding.ts`: `buildMultiContractBatchTransactions` ve `buildMultiContractBatchCallsForEIP5792` ekle
3. `proposal.ts`: `proposeSafeBatchTransaction` ekle
4. `description.ts`: `generateRoleBatchDescription(functionName, contractCount)` ekle

### Faz 2: Mevcut Batch Modüllerini Genişletme

5. `useBatchTxBuilder.ts`: `batchModeType` ve `contractList` parametreleri; multi-contract ise `buildMultiContractBatch*` kullan
6. `TransactionCard.tsx`: `buildBatchParamRows` – multi-contract ise `list.map(c => ({ role, account/callerConfirmation }))` döndür; `handleExecuteBatch` – multi-contract + requiresSafe ise `proposeSafeBatchTransaction`, değilse mevcut `sendBatchTransaction`

### Faz 3: UI Bileşenleri

7. `functions.ts`: grantRole, revokeRole, renounceRole → `supportsBatchMode: true`, `batchModeType: "multi-contract"`
8. `TransactionCard.tsx`: Batch toggle `supportsBatchMode` ile (requiresSafe kontrolü kaldır); multi-contract input alanları; renounceRole’de callerConfirmation otomatik + read-only
9. `BatchTransactionModal.tsx`: `batchModeType`, `contractList`, `isSafeFlow` props; multi-contract’ta kontrat listesi tablosu

### Faz 4: Çerçeve Stilleri

10. `TransactionCard.tsx`: renounceRole → bordo çerçeve; grant/revoke batch → yeşil–bordo gradient (veya çift çerçeve)
11. Kart border class’ları: `getCardBorderClass(functionDef, batchMode)` helper

### Faz 5: Entegrasyon ve Test

12. `handleExecuteWithModal`: multi-contract + requiresSafe → SafeTransactionModal (batch data ile); multi-contract + !requiresSafe → BatchTransactionModal
13. Audit log payload’larını güncelle
14. Safe batch proposal, renounceRole batch, useSafeProposals uyumluluğunu test et

---

## 6. Riskler ve Dikkat Edilecekler

| Risk | Açıklama | Önlem |
|------|----------|-------|
| Boş kontrat listesi | `list` boşsa batch anlamsız | "En az bir kontrat gerekli" uyarısı, buton disable |
| Gas limiti | Çok sayıda kontrat = büyük batch | Safe batch’te Safe’in gas limiti; EOA’da EIP-5792 veya sıralı fallback |
| renounceRole validasyonu | callerConfirmation ≠ msg.sender revert | callerConfirmation otomatik doldurulur (read-only), başka seçenek yok |
| Safe API batch limiti | Çok fazla tx olabilir | Safe docs’a göre limit kontrolü (varsa) |

---

## 7. Dosya Özeti

| Dosya | Değişiklik |
|-------|------------|
| `lib/tx-builder/types.ts` | `batchModeType` (multi-row / multi-contract) |
| `lib/tx-builder/functions.ts` | grantRole, revokeRole, renounceRole → `supportsBatchMode: true`, `batchModeType: "multi-contract"` |
| `lib/tx-builder/encoding.ts` | `buildMultiContractBatchTransactions`, `buildMultiContractBatchCallsForEIP5792` |
| `lib/safe/proposal.ts` | `proposeSafeBatchTransaction` |
| `lib/hooks/useBatchTxBuilder.ts` | `batchModeType`, `contractList` desteği; multi-contract branch |
| `lib/tx-builder/description.ts` | `generateRoleBatchDescription` |
| `components/tx-builder/TransactionCard.tsx` | batchModeType UI, renounceRole callerConfirmation auto-fill, çerçeve stilleri |
| `components/tx-builder/BatchTransactionModal.tsx` | `batchModeType`, `contractList`, `isSafeFlow` props; kontrat listesi görünümü |

---

## 8. Referanslar

- `apps/dashboard/app/actions/page.tsx` – Ana sayfa
- `apps/dashboard/components/tx-builder/TransactionCard.tsx` – Batch mode implementasyonu
- `apps/dashboard/lib/hooks/useBatchTxBuilder.ts` – Mevcut batch builder
- `apps/dashboard/lib/safe/proposal.ts` – Safe propose
- `apps/dashboard/lib/context/SelectedContractContext.tsx` – `list` (tüm kontratlar)
- [Safe SDK createTransaction – Batch](https://docs.safe.global/reference-sdk-protocol-kit/transactions/createtransaction)
