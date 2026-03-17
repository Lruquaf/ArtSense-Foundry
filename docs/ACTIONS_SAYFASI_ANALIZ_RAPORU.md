# /actions Sayfası — Uçtan Uca Teknik Analiz Raporu

**Tarih:** 16 Mart 2026  
**Kapsam:** `apps/dashboard/app/actions/page.tsx` ve bağlı tüm katmanlar  
**Yöntem:** Kaynak kod statik analizi — veritabanı şemasından frontend bileşenine kadar

---

## 1. Genel Mimari Özeti

```
Browser (Next.js Client)
│
├── /actions/page.tsx
│   ├── ConnectButton (thirdweb)
│   ├── SafeProposalList
│   │   ├── useSafeProposals         → Safe Transaction Service API
│   │   └── SafeProposalCard
│   │       └── SafeTransactionModal
│   ├── TransactionHistoryWidget
│   │   └── useAuditLog              → Worker API /api/audit-log
│   └── CategorySection × 5
│       └── TransactionCard × 22 (fonksiyon başına 1 kart)
│           ├── useTransactionCard   → thirdweb sendTransaction / Safe proposal
│           ├── useFunctionAccessGuard → ArtSenseV3 hasRole() on-chain
│           ├── useSafeSignerGuard   → Safe TX Service owners endpoint
│           ├── useContractState     → ArtSenseV3 readChecks on-chain
│           ├── useGasEstimate       → thirdweb estimateGas
│           ├── useWalletMintCapacity→ ArtSenseV3 maxPerWallet + balanceOf
│           ├── useTokenDetails      → ArtSenseV3 getTokenDetails
│           ├── useErc20Metadata     → ERC20 decimals/symbol
│           └── useBatchTxBuilder    → EIP-5792 / sequential fallback
│
Worker API (Express + Prisma)
│   ├── POST   /api/audit-log        → AuditLog.create
│   ├── PATCH  /api/audit-log/:id    → AuditLog.update
│   └── GET    /api/audit-log        → AuditLog.findMany
│
PostgreSQL
    └── audit_logs tablo
```

---

## 2. Tespit Edilen Sorunlar ve İyileştirme Önerileri

### 2.1 SAYFA SEVİYESİ (`actions/page.tsx`)

---

#### SORUN A-1 — `hasPendingSafeProposal` global blok mantığı hatalı
**Ciddiyet:** Yüksek  
**Konum:** `page.tsx:32`, `TransactionCard.tsx:184`

```
const hasPendingSafeProposal = proposals.length > 0;
```

`proposals`, **tüm kontratlara** ait bekleyen Safe önerilerini içerir. Seçili kontrat değiştiğinde bile herhangi bir kontratta bekleyen öneri varsa Safe gerektiren tüm fonksiyonlar bloke edilir. Örneğin; Kontrat A'da bekleyen `withdraw` önerisi varken Kontrat B için `deposit` çalıştırılamaz.

**Öneri:** `hasPendingSafeProposal`, `selectedContract.address` ile filtrelenerek sadece seçili kontrattaki bekleyen önerileri saymalıdır:
```ts
const hasPendingSafeProposal = proposals.some(
  p => p.to.toLowerCase() === selectedContract?.address?.toLowerCase()
);
```

---

#### SORUN A-2 — Zincir adı ve ağ hard-code edilmiş
**Ciddiyet:** Orta  
**Konum:** `page.tsx:41,44,89`

```jsx
<span>ArtSenseV3 • Actions • Sepolia</span>
// ...
chain.id !== 11155111
```

Ağ adı statik metin, zincir ID sayı sabiti. Mainnet geçişi veya başka testnet desteği gerektiğinde birden fazla dosyada değişiklik gerekir.

**Öneri:** `SAFE_CONFIG.CHAIN_ID` ve chain'den dinamik ad türetilmeli; string sabit için merkezi network config oluşturulmalı.

---

#### SORUN A-3 — Sayfa yüklenirken proposal yükleme durumu gösterilmiyor
**Ciddiyet:** Düşük  
**Konum:** `page.tsx`

`useSafeProposals` hook'u ilk yüklemede 1 saniyelik gecikme uygular. Bu sürede `hasPendingSafeProposal = false` olacağından Safe gerektiren fonksiyon kartları yanlışlıkla erişilebilir görünür ve hemen bloklanır. Kullanıcı kafa karışıklığı yaşabilir.

---

### 2.2 `CategorySection` BİLEŞENİ

---

#### SORUN B-1 — Klavye erişilebilirliği yok
**Ciddiyet:** Orta  
**Konum:** `CategorySection.tsx:24-43`

```jsx
<div
  className="..."
  onClick={() => setCollapsed(!collapsed)}
>
```

Kategori başlığı tıklanabilir `<div>`, ancak `role="button"` veya `onKeyDown` eksik. Tab ile odaklanamaz, Enter/Space ile açıp kapatılamaz.

**Öneri:** `role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setCollapsed(!collapsed); }}`

---

#### SORUN B-2 — Çökme durumu kalıcı değil
**Ciddiyet:** Düşük  
**Konum:** `CategorySection.tsx:19`

`useState(false)` — kategori çökme durumu component state'inde tutulur, localStorage/sessionStorage'a yazılmaz. Sayfa yenilenince tüm kategoriler açık gelir.

---

### 2.3 `TransactionCard` BİLEŞENİ

---

#### SORUN C-1 — 1563 satırlık devasa bileşen
**Ciddiyet:** Yüksek  
**Konum:** `TransactionCard.tsx`

Tek dosya 1563 satır içeriyor ve şunları birleştiriyor:
- Batch mode UI mantığı (400+ satır)
- Single mode UI mantığı
- Modal yönetimi (3 farklı modal)
- Guard hesaplamaları (uiWarnings/uiHardBlock)
- CSV import işlemleri
- Tüm render mantığı

**Öneri:** Aşağıdaki alt bileşenlere/hook'lara bölünmeli:
- `useBatchMode` hook — batch rows, guards, CSV import state
- `BatchModeSection` bileşeni — batch UI rendering
- `SingleModeSection` bileşeni — single param UI
- `GuardDisplay` bileşeni — warnings/hard blocks rendering

---

#### SORUN C-2 — `batchRowGuards` indeks kayması
**Ciddiyet:** Yüksek  
**Konum:** `TransactionCard.tsx:692-698`

```ts
const handleRemoveBatchRow = useCallback((index: number) => {
  setBatchRows((prev) => prev.filter((_, i) => i !== index));
  setBatchRowGuards((prev) => {
    const next = { ...prev };
    delete next[index];
    return next;
  });
}, []);
```

Örneğin 3 satır varsa ve index=0 silinirse: yeni satırlar 0 ve 1, ama guards hâlâ 1 ve 2 için tutuluyor. Eski 1. sıra artık 0. sıra oldu; guard uyumsuz.

**Öneri:** Satır silme işleminde guard map'i yeniden indeksle veya guard'ı satır UUID'si üzerinden tut.

---

#### SORUN C-3 — `alert()` kullanımı
**Ciddiyet:** Orta  
**Konum:** `useTransactionCard.ts:155`

```ts
if (!account) {
  alert("Please connect your wallet");
  return;
}
```

`alert()` browser native dialog'u kötü UX sağlar, mobilde özellikle sorunlu. Zaten sayfada cüzdan uyarı banner'ı var; buna gerek yoktur.

**Öneri:** `setErrors({ _general: "Please connect your wallet" })` ile hata state'e yazılmalı.

---

#### SORUN C-4 — Retry işlemi notu korumaz
**Ciddiyet:** Orta  
**Konum:** `useTransactionCard.ts:304-310`

```ts
const handleRetry = () => {
  setLocalTxStatus("idle");
  setTxHash(null);
  setErrors({});
  handleExecute(); // note undefined
};
```

Kullanıcı modal'da not girdikten sonra işlem başarısız olursa ve Retry'a basarsa not kaybolur. Audit log'a boş note yazılır.

**Öneri:** `pendingNote` state'i `handleRetry` içinde de kullanılmalı: `handleExecute({ note: pendingNote })`.

---

#### SORUN C-5 — EOA batch: yalnızca son tx hash izleniyor
**Ciddiyet:** Orta  
**Konum:** `useBatchTxBuilder.ts:113-121`, `TransactionCard.tsx:821-835`

Sequential fallback modunda her transaction ayrı gönderilir; yalnızca son `transactionHash` döner. Eğer 5. satır başarısız olursa ilk 4 satır onchain gerçekleşmiş ama audit log'da sadece son başarısız hash görünür.

**Öneri:** Tüm tx hash'lerini biriktiren bir dizi döndürülmeli; audit log `params` alanına tüm hash'ler yazılmalı.

---

#### SORUN C-6 — EIP-5792 fallback, kullanıcı reddini de yakalar
**Ciddiyet:** Orta  
**Konum:** `useBatchTxBuilder.ts:104,172`

```ts
try {
  // EIP-5792 çağrısı
} catch {
  // Tüm hatalar — user rejection dahil — sequential fallback'i tetikler
  const transactions = buildBatchPreparedTransactions(...);
  ...
}
```

Kullanıcı MetaMask'ta reddederse ikinci kez (sequential) MetaMask açılır.

**Öneri:** Catch bloğunda `error.message.includes("rejected")` veya `error.code === 4001` kontrolü yapılmalı; kullanıcı reddi fallback'i tetiklememeli.

---

#### SORUN C-7 — Gas tahmini Safe-zorunlu fonksiyonlarda gereksiz
**Ciddiyet:** Düşük  
**Konum:** `useGasEstimate.ts`, `useTransactionCard.ts:99-103`

`requiresSafe` olan fonksiyonlar için (withdraw, deposit, setDueDate vb.) gas tahmini yapılır. Ama bu işlemler Safe üzerinden öneri oluşturur; gas kullanıcının cüzdanından değil Safe'ten kesilir ve execution anında belirlenir.

**Öneri:** `transactionMode === "safe"` ise gas tahminini devre dışı bırak.

---

#### SORUN C-8 — `uiWarnings` memo'sunun eksik bağımlılığı
**Ciddiyet:** Düşük  
**Konum:** `TransactionCard.tsx:248-612`

```ts
const { uiWarnings, uiHardBlock } = useMemo(() => {
  ...
}, [functionDef.name, functionDef.readChecks, params, contractState]);
```

`singleTokenDetails`, `walletRemainingCapacity`, `maxPerWallet` vb. değişkenler `useMemo` callback'i içinde kullanılıyor ama bağımlılık dizisinde yok. React'in strict mode veya concurrent mode'unda bu stale closure sorununa yol açabilir.

---

#### SORUN C-9 — `transactionData` memo EOA modunda gereksiz hesaplama
**Ciddiyet:** Düşük  
**Konum:** `TransactionCard.tsx:615-623`

```ts
const transactionData = useMemo(() => {
  // ...
  return encodeTransaction(functionDef.name, preparedParams);
}, [functionDef.name, params, isValid]);
```

Bu veri sadece `SafeTransactionModal`'a iletilmek için hazırlanıyor. EOA modunda modal açılmayacak; encoding gereksiz.

---

### 2.4 VALIDATION KATMANI (`lib/tx-builder/validation.ts`)

---

#### SORUN D-1 — `uint96` tipi `validateRefundFeeBps` ile yanlış doğrulanıyor
**Ciddiyet:** Yüksek  
**Konum:** `validation.ts:148-149`

```ts
case "uint96":
  return validateRefundFeeBps(String(value));
```

`validateRefundFeeBps`, değerin 0-9999 arasında (basis points) olmasını kontrol eder. Oysa `uint96` maksimum değeri `2^96-1 = ~79 sextillion`. `setRefundParams` fonksiyonunun kendi `params[0].validation` callback'i var, bu durumda çakışma olmaz; ama başka bir `uint96` parametresi eklenirse 9999'la sınırlanır.

**Öneri:** `uint96` için `validateUint96` (max değer kontrolü) kullanılmalı; `setRefundParams` kendi custom validator'ını kullanmaya devam etmeli.

---

#### SORUN D-2 — `validateDueDate` precision kaybı
**Ciddiyet:** Düşük  
**Konum:** `validation.ts:100-101`

```ts
const timestamp = Number(value);
```

2^53'den büyük Unix timestamp'lerde (yıl ~2242+) `Number()` precision kaybeder. `BigInt` kullanılmalı.

---

### 2.5 HOOKS KATMANI

---

#### SORUN E-1 — `useFunctionAccessGuard` sayfa yüklemesinde 44 eş zamanlı RPC çağrısı
**Ciddiyet:** Yüksek  
**Konum:** `useFunctionAccessGuard.ts:94-183`

22 fonksiyon kartı × her kart için 2 RPC çağrısı (`OPERATOR_ROLE()` + `hasRole()`) = **44 eş zamanlı on-chain okuma**. Her kart kendi bağımsız state'ini yönetiyor; cache yok.

**Öneri:** 
1. `OPERATOR_ROLE` ve `DEFAULT_ADMIN_ROLE` sabit değerler (keccak256 hash); kontraktan okumak gerekmez. `viem`'in `keccak256(toHex("OPERATOR_ROLE"))` ile hesaplanabilir.
2. Tüm rol kontrolleri tek bir merkezi `useRoleChecker` hook'u ile toplanabilir; sonuçlar context veya atom state'de cache'lenebilir.

---

#### SORUN E-2 — `isSafeSignerAllowed` state hiç set edilmiyor (dead code)
**Ciddiyet:** Orta  
**Konum:** `useFunctionAccessGuard.ts:62, 190`

```ts
const [isSafeSignerAllowed, setIsSafeSignerAllowed] = useState<boolean | undefined>(undefined);
// ...
return {
  isChecking,
  status,
  reason,
  requiredRole,
  isSafeSignerAllowed, // daima undefined
};
```

`setIsSafeSignerAllowed` hiç çağrılmıyor. Bu alan döndürülüyor ama `useSafeSignerGuard` hook'u ayrı kullanılıyor.

---

#### SORUN E-3 — `useSafeSignerGuard` her `requiresSafe` kart için ayrı API çağrısı
**Ciddiyet:** Yüksek  
**Konum:** `useFunctionAccessGuard.ts:201-260`

`useSafeSignerGuard` Safe TX Service'den `/v1/safes/{safe}/` endpoint'ini çağırır. Sayfada `requiresSafe` olan 8 fonksiyon var; her biri bu hook'u çağırır → **8 tekrar API çağrısı** aynı veriye.

**Öneri:** Sonuç context'e veya global state'e alınmalı; tek bir kez çekilmeli.

---

#### SORUN E-4 — `useContractState` caching ve polling yok
**Ciddiyet:** Orta  
**Konum:** `useContractState.ts`

- Her kart kendi bağımsız `useContractState` instance'ı oluşturur. `readChecks` örtüşen kartlar aynı veriyi birden fazla kez okur.
- Durum yalnızca mount sırasında ve `chain`/`selectedContract` değişiminde yenilenir. Sözleşme durumu sayfa açık kalırken değişirse (örn. başka sekme veya harici tx) UI güncel bilgiyi göstermez.
- `readChecks` dizisi `FUNCTION_DEFINITIONS` objesinde inline tanımlı (`readChecks: ["saleEnabled", ...]`). Her render'da yeni dizi referansı oluşur; `useEffect` dependency `[readChecks, ...]` bu yüzden gereksiz çalışabilir.

**Öneri:** React Query veya SWR ile contract state merkezi cache'e alınmalı. `readChecks` array'i dışarıda sabit olarak tanımlanmalı.

---

#### SORUN E-5 — `useSafeProposals` modül seviyesi global state
**Ciddiyet:** Orta  
**Konum:** `useSafeProposals.ts:68-83`

```ts
let lastRequestTime = 0;
let cachedProposals: SafeProposal[] | null = null;
let cacheTimestamp = 0;
let pendingRequest: Promise<SafeProposal[]> | null = null;
let rateLimitBackoffUntil = 0;
```

Bu değişkenler modül scope'unda — hot module replacement sonrası ya da multi-tab senaryosunda beklenmedik davranış üretebilir. Ayrıca React'in Strict Mode'unda (development) componentler iki kez mount edilir; bu modül state'ini kirletebilir.

**Öneri:** React Query'nin global `QueryClient` cache'i veya Zustand store kullanılmalı.

---

#### SORUN E-6 — `useSafeProposals`: Rate limit backoff manuel refresh ile sıfırlanıyor
**Ciddiyet:** Düşük  
**Konum:** `useSafeProposals.ts:453-458`

```ts
const refresh = useCallback(() => {
  rateLimitBackoffUntil = 0; // Rate limit atlama
  fetchProposals(true);
}, [fetchProposals]);
```

Kullanıcı 429 alırken Refresh butonuna basmaya devam edebilir; backoff sıfırlandığından her tıklamada yeni istek gider. 5 dakikalık backoff amacı bozulur.

---

#### SORUN E-7 — `useTransactionCard`'da async ve sync mod tespiti farklı sonuç verebilir
**Ciddiyet:** Orta  
**Konum:** `useTransactionCard.ts:160-167`, `TransactionCard.tsx:158-161`

UI'da `getTransactionModeSync` kullanılırken `handleExecute` içinde `detectTransactionMode` (async) çağrılır. İki fonksiyon farklı Safe wallet detection mantığı kullanır: `isSafeWallet()` async check. Senkron check sonucu güvenilir değil.

---

### 2.6 `SafeProposalList` BİLEŞENİ

---

#### SORUN F-1 — Yalnızca ilk öneri gösteriliyor
**Ciddiyet:** Yüksek  
**Konum:** `SafeProposalList.tsx:441-482`

```ts
const proposal = proposals[0];
```

Nonce sırası farklı iki bekleyen öneri olduğunda (örn. acil durum çakışması) yalnızca en eski görünür. Arka planda bekleyenler salt bir uyarı metniyle belirtiliyor; imzalanamaz, yönetilemez.

**Öneri:** Tüm pending öneriler scroll edilebilir listede gösterilmeli; fakat yalnızca `isNextInLine = true` olanın Execute butonu aktif olmalı.

---

#### SORUN F-2 — Audit log `.catch().then()` anti-pattern
**Ciddiyet:** Düşük  
**Konum:** `SafeProposalList.tsx:95-101`

```ts
createAuditLog({...})
  .catch((e) => {
    console.warn(...);
  })
  .then(() => {
    window.dispatchEvent(...);
  });
```

`.then()` `.catch()` sonrasına zincirlenmiş. Eğer catch handler exception fırlatırsa `.then()` çalışmaz. Doğrusu: `.then(onSuccess).catch(onError)`.

---

#### SORUN F-3 — Default not metni yanıltıcı
**Ciddiyet:** Düşük  
**Konum:** `SafeProposalList.tsx:89, 135, 183, 219`

```ts
note: note ?? "Acil işlem - aciliyet nedeniyle detaylı açıklama eklenemedi",
```

Kullanıcı modal'da not girmediyse bu metin yazılıyor. "Acil işlem" ifadesi imzala/sil/reddet gibi normal eylemler için yanlış anlam taşıyor. Boş bırakılmalı veya action türüne göre özelleştirilmeli.

---

### 2.7 `SafeProposalCard` BİLEŞENİ

---

#### SORUN G-1 — `canSign`, `canExecute`, `canReject` env signer listesine göre kontrol ediyor
**Ciddiyet:** Yüksek  
**Konum:** `SafeProposalCard.tsx:127-152`

```ts
const canSign =
  currentSigner &&
  !hasSigned &&
  !proposal.canExecute &&
  SAFE_CONFIG.SIGNERS.some(
    (s) => s.toLowerCase() === currentSigner.toLowerCase()
  );
```

`SAFE_CONFIG.SIGNERS` env değişkenlerinden okunuyor; gerçek Safe owner listesiyle eşleşmeyebilir. Safe'e yeni signer eklendiyse UI'da sign butonu görünmez. `useSafeSignerGuard` hook'u doğru listeyi getiriyor ama SafeProposalCard bunu kullanmıyor.

**Öneri:** SafeProposalCard'a `isCurrentSignerSafeOwner: boolean` prop'u eklenip `useSafeSignerGuard` sonucu iletilmeli.

---

#### SORUN G-2 — Params değerleri ham bigint string olarak gösteriliyor
**Ciddiyet:** Düşük  
**Konum:** `SafeProposalCard.tsx:306-323`

```tsx
{Object.entries(proposal.params).slice(0, 2).map(([key, value]) => (
  <span>{String(value)}</span>
))}
```

Token amount alanları (amount, preSalePrice vb.) raw bigint string; "1000000" yerine "1.00 USDC" gibi okunabilir biçimde gösterilmeli.

---

### 2.8 `TransactionHistoryWidget` BİLEŞENİ

---

#### SORUN H-1 — Sabit 20 kayıt limiti, pagination yok
**Ciddiyet:** Orta  
**Konum:** `TransactionHistoryWidget.tsx:86`

```ts
const { auditLogs, isLoading, refresh } = useAuditLog({ limit: 20, ... });
```

Sayfa scroll edilse de 20'den fazla kayıt gösterilmez. "Tümünü gör" linki veya infinite scroll yok.

---

#### SORUN H-2 — Tüm kontratların geçmişi karışık gösteriliyor
**Ciddiyet:** Orta  
**Konum:** `TransactionHistoryWidget.tsx`

`contractAddress` filtresi uygulanmadan tüm audit log çekiliyor. Çok sayıda kontrat varken hangi kontrata ait olduğu küçük bir etiketle anlaşılmaya çalışılıyor.

**Öneri:** `selectedContract` context'i kullanılarak varsayılan olarak seçili kontrattaki işlemler gösterilmeli; toggle ile tümü açılabilmeli.

---

#### SORUN H-3 — Pending Safe execute loglarında otomatik güncelleme yok
**Ciddiyet:** Orta  
**Konum:** `useAuditLog.ts:82-91`

Audit log 30 saniyede bir yenileniyor. Ancak Safe execute işlemi onchainlandıktan sonra, `safeActionType: "execute"` kaydının `status: "success"` olarak güncellenmesi yalnızca `SafeProposalList.handleExecute` tetiklenirse gerçekleşiyor. Başka bir imzalayıcı execute etmişse bu pano güncel kalmaz.

---

### 2.9 BACKEND API (`apps/worker/src/routes/audit-log.ts`)

---

#### SORUN I-1 — Authentication / Authorization yok
**Ciddiyet:** Kritik  
**Konum:** `audit-log.ts:6`

```ts
router.post("/", async (req: Request, res: Response) => {
```

`/api/audit-log` endpoint'ine herhangi bir istek gönderebilir, sahte kayıtlar oluşturabilir. Audit log güvenilirliği bozulur.

**Öneri:** Worker'da bir API key middleware eklenmeli; `NEXT_PUBLIC_*` yerine `API_*` secret ile korunmalı.

---

#### SORUN I-2 — Rate limiting yok
**Ciddiyet:** Yüksek  
**Konum:** `audit-log.ts`

Spam kayıt oluşturmak için POST/GET endpoint'lerine sınırsız istek gönderilebilir. Veritabanı şişebilir.

**Öneri:** `express-rate-limit` ile IP/origin bazlı rate limit eklenmeli.

---

#### SORUN I-3 — `blockNumber` ve `blockTimestamp` hiç yazılmıyor
**Ciddiyet:** Düşük  
**Konum:** `audit-log.ts:101-137`, `api.ts:106-134`

Frontend `updateAuditLog` fonksiyonu `blockNumber` ve `blockTimestamp` göndermiyor. DB'de bu alanlar daima `null`. Gelecekte blok bazlı sıralama veya on-chain timestamp gösterimi mümkün olmayacak.

**Öneri:** `useTransactionStatus` hook'u receipt içeriğinden block bilgisini alıp `updateAuditLog` çağrısına eklemeli.

---

#### SORUN I-4 — GET endpoint tarih aralığı filtresi eksik
**Ciddiyet:** Düşük  
**Konum:** `audit-log.ts:157-224`

`createdAt` veya `blockTimestamp` için `from`/`to` query parametresi yok. Belirli tarih aralığını sorgulamak mümkün değil.

---

#### SORUN I-5 — DELETE endpoint yok
**Ciddiyet:** Düşük  
**Konum:** `audit-log.ts`

Hatalı kaydı veya test kaydını silmek için API endpoint'i yok.

---

### 2.10 VERİTABANI ŞEMASI

---

#### SORUN J-1 — `AuditLog.contractAddress` foreign key yok
**Ciddiyet:** Orta  
**Konum:** `schema.prisma:186-224`

```prisma
contractAddress   String   @db.VarChar(42)
```

`KnownContract` tablosuna FK referansı yok. Aynı kontrat için farklı `contractName` / `contractSymbol` değerleri yazılabilir; tutarsızlık oluşur.

**Öneri:** İlişki opsiyonel FK ile kurulabilir:
```prisma
knownContract     KnownContract? @relation(fields: [contractAddress], references: [address])
```

---

#### SORUN J-2 — Safe işlem adımları arasında linking yok
**Ciddiyet:** Orta  
**Konum:** `schema.prisma:186-224`

Tek bir Safe transaction için tipik akış:
- `propose` → yeni AuditLog kaydı
- `sign` → yeni AuditLog kaydı (aynı `safeTxHash`)
- `execute` → yeni AuditLog kaydı (aynı `safeTxHash`)

Toplam 3 ayrı kayıt, aralarında DB seviyesinde bağlantı yok. `safeTxHash` üzerinden join yapılabilir ama şemada hiçbir ilişki tanımlı değil.

**Öneri:** `parentAuditLogId` alanı veya `SafeProposal` ayrı modeli değerlendirilebilir.

---

#### SORUN J-3 — Audit log silinemiyor, soft-delete yok
**Ciddiyet:** Düşük  
**Konum:** `schema.prisma`

Test ortamında oluşan veya hatalı kayıtları temizlemek mümkün değil; DB admin müdahalesi gerekiyor.

---

### 2.11 SAFE KONFİGÜRASYON SORUNLARI

---

#### SORUN K-1 — `NEXT_PUBLIC_SAFE_API_KEY` client'ta açık
**Ciddiyet:** Yüksek  
**Konum:** `safe/config.ts:38`

```ts
API_KEY: process.env.NEXT_PUBLIC_SAFE_API_KEY as string | undefined,
```

`NEXT_PUBLIC_*` değişkenleri JavaScript bundle'a dahil edilir, tarayıcıda görünür. Safe API anahtarı sunucu tarafında saklanmalı.

**Öneri:** Safe API çağrıları Next.js Server Action veya Route Handler üzerinden yapılmalı; API key backend'de kalmalı.

---

#### SORUN K-2 — `THRESHOLD: 2 as const` hard-code
**Ciddiyet:** Orta  
**Konum:** `safe/config.ts:32`

Safe threshold değeri blockchain'den dinamik okunmuyor; env değişkeninde de yok. Safe threshold'u değiştirilirse kod güncellenmeden UI yanlış gösterir.

**Öneri:** `useSafeSignerGuard` zaten Safe bilgilerini çekiyor. Threshold da aynı API çağrısında (`data.threshold`) okunabilir ve context'e yazılabilir.

---

#### SORUN K-3 — Sepolia-only hard-code
**Ciddiyet:** Orta  
**Konum:** `safe/config.ts`, `TransactionCard.tsx:45`, `TransactionHistoryWidget.tsx:8`, `SafeProposalCard.tsx:11`

`ETHERSCAN_BASE = "https://sepolia.etherscan.io"` üç ayrı bileşende tekrar ediyor. `SAFE_CONFIG.CHAIN_ID = 11155111` sabit. Mainnet geçişi birden fazla dosyada değişiklik gerektirir.

**Öneri:** `getExplorerUrl(chainId, hash)` ve `getSafeAppUrl(chainId, safeAddress)` merkezi yardımcı fonksiyonlar oluşturulmalı.

---

### 2.12 UX / DENEYİM SORUNLARI

---

#### SORUN L-1 — Uyarı ve bloklama aynı görsel tarzda
**Ciddiyet:** Orta  
**Konum:** `TransactionCard.tsx:1196-1208`

```tsx
{uiWarnings.map((w, idx) => (
  <p className="text-xs text-amber-600 ...">
    {w}
  </p>
))}
```

Hem yumuşak uyarılar ("Open-sale price is lower than pre-sale...") hem sert bloklar ("Quantity exceeds remaining reserve supply...") aynı amber renkle gösteriliyor. Kullanıcı işlemin bloklanıp bloklanmadığını anlayamıyor.

**Öneri:** Hard block mesajları kırmızı arka planla, uyarılar amber ile ayrılmalı.

---

#### SORUN L-2 — Batch mode toggle form girişini siliyor
**Ciddiyet:** Düşük  
**Konum:** `TransactionCard.tsx:955-960`

```ts
onClick={() => {
  setBatchMode((v) => !v);
  if (!batchMode) {
    setBatchRows([{}]);
    ...
  }
}}
```

Batch mode açıkken girilen tüm satırlar, batch mode kapatılıp tekrar açılınca sıfırlanıyor.

---

#### SORUN L-3 — Gas tahmini ETH veya USD karşılığı gösterilmiyor
**Ciddiyet:** Düşük  
**Konum:** `TransactionCard.tsx:1252-1255`

```tsx
<strong>Gas:</strong> ~{formatNumber(gasEstimate.toString())}
```

Yalnızca gas units gösteriliyor. ETH miktarına dönüştürme veya USD tahmini yok.

---

#### SORUN L-4 — `pause` ile `unpause` aynı kategoride, renk uyarısı yok
**Ciddiyet:** Düşük  
**Konum:** `functions.ts:337-352`

`pause` OPERATOR_ROLE, `unpause` DEFAULT_ADMIN_ROLE + requiresSafe. İkisi aynı "Emergency Controls" kategorisinde. `pause` EOA ile çalışırken `unpause` Safe gerektiriyor — bu asimetri kullanıcı için sezgisel değil; görsel olarak daha belirgin hale getirilmeli.

---

#### SORUN L-5 — Kritik fonksiyonlarda ek onay adımı yok
**Ciddiyet:** Orta

`pause`, `revokeRole`, `setSaleEnabled` gibi operasyonel açıdan kritik fonksiyonlar yalnızca standard modal'dan geçiyor. "Bu işlem sözleşmeyi durduracak. Onaylıyor musunuz?" gibi ek metin veya "PAUSE" yazmayı gerektiren bir confirm input değerlendirilebilir.

---

### 2.13 DİL TUTARSIZLIĞI

---

#### SORUN M-1 — Türkçe/İngilizce karışıklığı
**Ciddiyet:** Düşük  
**Konum:** Birçok dosya

Kod tabanında Türkçe ve İngilizce kullanıcıya yönelik metin iç içe:
- "Cüzdan bağlanmalı" (TransactionCard.tsx)
- "Lütfen navbar'dan kontrat seçin" (useTransactionCard.ts)
- "Please connect your wallet to execute transactions." (page.tsx)
- `stateLabel: { excludedWallets: "Limit dışı adresler" }` (ContractStateDisplay)

Yönetim paneli tek dil politikası benimsemeli. Prodüksiyon için İngilizce önerilir.

---

## 3. Kritik Akış Senaryoları

### 3.1 EOA Tek İşlem Akışı

```
1. Kullanıcı kontrat seçer → SelectedContractContext güncellenir
2. useContractState readChecks'leri okur (her kart bağımsız)
3. useFunctionAccessGuard hasRole() kontrol eder
4. Kullanıcı parametreleri girer → useGasEstimate tetiklenir (500ms debounce)
5. "Execute" butonuna basar → EOATransactionModal açılır
6. Modal'da onay → handleExecute() çağrılır
7. detectTransactionMode (async) çalışır → "eoa" modu
8. useTxBuilder.sendTransaction() → thirdweb prepareContractCall + sendTransaction
9. txHash alınır → createAuditLog("pending") API çağrısı
10. useTransactionStatus txHash'i izler
11. Receipt "success" → updateAuditLog("success") + event dispatch
12. UI 5 saniye success gösterir, form sıfırlanır
```

**Tespit edilen sorun:** Adım 9'da API çağrısı başarısız olsa sessizce loglanır, kullanıcıya bilgi verilmez.

---

### 3.2 Safe Öneri Akışı

```
1. requiresSafe fonksiyon → transactionMode = "safe"
2. Kullanıcı parametreleri girer
3. "Propose Transaction" → SafeTransactionModal açılır
4. Modal onay → handleExecute() çağrılır
5. detectTransactionMode → "safe" modu
6. proposeSafeTransaction() → Safe TX Service API (POST)
7. safeTxHash alınır → createAuditLog("pending", safeActionType="propose")
8. UI anında "success" gösterir (SafeTxHash görünür)
9. useSafeProposals poller → yeni öneri listelenir
10. Diğer imzalayıcı Sign → signTransaction() → SafeProposalList.handleSign
11. signTransaction audit log ("sign")
12. Eşik sağlanırsa Execute → executeTransaction() → on-chain tx
13. Execute audit log ("execute", txHash)
14. useTransactionStatus gerekmez (SafeProposalList manage ediyor)
```

**Tespit edilen sorun:** Eğer adım 12'yi başka bir signer başka bir oturumdan yaparsa bu dashboard'daki TransactionHistoryWidget "pending" audit log için hiç "success" güncellemesi almaz.

---

### 3.3 Batch EOA Akışı (purchaseForWeb2User)

```
1. Batch mode toggle ON
2. Satırlar eklenir / CSV import
3. BatchRow bileşeni per-row guard hesaplar (walletMintCapacity)
4. "Execute batch (N items)" → BatchTransactionModal açılır
5. Onay → handleExecuteBatch() çağrılır
6. useBatchTxBuilder.sendBatchTransaction() çağrılır
7. EIP-5792 denenmeye çalışılır (wallet_sendCalls)
8. Başarılıysa: tekil batch tx hash alınır
9. Başarısız ise: sequential fallback — her satır ayrı tx
10. Son txHash audit log'a yazılır
11. UI "success" → 8 saniye sonra idle'a döner
```

**Tespit edilen sorun:** Adım 9'da her satır ayrı MetaMask onayı gerektirebilir. Kullanıcı 3/5 satırdan sonra reddederse kısmi yürütme gerçekleşir; dashboard bunu doğru yansıtmaz.

---

## 4. Önceliklendirilmiş Eylem Listesi

| Öncelik | Sorun | Tahmini Etki |
|---------|-------|-------------|
| 🔴 Kritik | I-1 — Audit log API authentication eksik | Güvenlik açığı |
| 🔴 Kritik | C-2 — batchRowGuards indeks kayması | Veri bütünlüğü |
| 🔴 Yüksek | A-1 — hasPendingSafeProposal tüm kontratları bloke ediyor | Kullanılabilirlik |
| 🔴 Yüksek | E-1 — 44 eş zamanlı RPC çağrısı | Performans |
| 🔴 Yüksek | E-3 — 8 tekrar Safe API çağrısı | Performans + API limit |
| 🔴 Yüksek | K-1 — Safe API key client'ta açık | Güvenlik |
| 🟠 Orta | F-1 — Yalnızca ilk öneri gösteriliyor | Kullanılabilirlik |
| 🟠 Orta | D-1 — uint96 yanlış validator | Doğruluk |
| 🟠 Orta | C-3 — alert() kullanımı | UX |
| 🟠 Orta | G-1 — canSign/Execute env signer listesi | Güvenlik |
| 🟠 Orta | E-7 — Async/sync mod tespiti çakışması | Güvenilirlik |
| 🟠 Orta | J-1 — AuditLog contractAddress FK eksik | Veri tutarlılığı |
| 🟡 Düşük | C-1 — 1563 satır devasa bileşen | Maintainability |
| 🟡 Düşük | K-2 — THRESHOLD hard-code | Esneklik |
| 🟡 Düşük | H-1 — 20 kayıt limiti, pagination yok | UX |
| 🟡 Düşük | B-1 — Klavye erişilebilirliği | Erişilebilirlik |
| 🟡 Düşük | L-1 — Uyarı ve blok aynı görsel | UX |
| 🟡 Düşük | M-1 — Türkçe/İngilizce karışıklığı | UX |

---

## 5. Mimari İyileştirme Önerileri

### 5.1 Merkezi Contract State Yönetimi
Şu an her `TransactionCard` bağımsız state okuyucu. Şu şema önerilir:

```
ContractStateProvider (Context)
  ├── useContractState → merkezi cache (React Query)
  ├── useRoleChecker   → OPERATOR_ROLE/DEFAULT_ADMIN_ROLE tek seferde
  └── useSafeOwners    → Safe owners tek seferde
```

### 5.2 TransactionCard Bölünmesi

```
TransactionCard (orchestrator, ~200 satır)
  ├── SingleModeForm   (tek parametre formu)
  ├── BatchModeForm    (batch rows + CSV)
  ├── GuardBanner      (warnings + hard blocks)
  ├── StateDisplay     (contract state)
  └── ActionButton     (execute/propose/retry)
```

### 5.3 Safe Akışı için Backend Proxy
Safe API anahtarını client'tan kaldırmak için:

```
Dashboard                Worker API
    ├── GET /api/safe/proposals   → Safe TX Service
    ├── POST /api/safe/propose    → Safe TX Service
    └── POST /api/safe/sign       → Safe TX Service
```

Bu yapıyla API key server-side kalır; rate limiting ve caching backend'de yapılır.

### 5.4 Audit Log İyileştirmesi
- Safe akışındaki tüm adımlar (propose→sign→execute) aynı `safeTxHash` ile gruplanabilmeli
- EOA batch işlemleri için tüm tx hash'ler `params.batchHashes[]` dizisi olarak saklanmalı
- `blockNumber` ve `blockTimestamp` doldurulmalı

---

## 6. Pozitif Tespitler

Aşağıdaki tasarım kararları iyi uygulamalar olarak kaydedilmiştir:

- **`formatContractError` / `decodeRevertData`**: ArtSenseV3 ABI kullanarak custom error'ları okunabilir Türkçe metne çeviren kapsamlı error decoder.
- **EIP-5792 + sequential fallback**: Batch işlemleri için modern standard denenip başarısızsa eski yönteme düşen esnek mimari.
- **`useSafeProposals` rate limit backoff**: 429 yönetimi ve 5 dakikalık exponential backoff.
- **`useWalletMintCapacity`**: React Query ile per-wallet kapasiteyi gerçek zamanlı doğrulamak akıllı bir UX guard.
- **`setDueDate` datetime-local input**: Unix timestamp yerine kullanıcı dostu tarih seçici.
- **`readChecks`-driven contract state**: Fonksiyon tanımına bağlı dinamik on-chain state okuma.
- **Multi-row ve multi-contract batch ayrımı**: `batchModeType` ile iki farklı batch semantiği net ayrılmış.
- **`renounceRole` callerConfirmation otomatik doldurma**: Kullanıcıya kendi adresini girmek zorunda bırakmama.
- **CSV import**: `purchaseForWeb2User`, `refundForWeb2User`, `payProceeds` için toplu veri girişini kolaylaştıran özellik.

---

*Rapor kapsamı: Frontend bileşenleri, hook katmanı, tx-builder kütüphanesi, Safe entegrasyonu, Worker API ve Prisma şeması.*
