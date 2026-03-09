
# ArtSenseV2 – Admin Dashboard & Monitoring  
## Proje Özeti ve MVP-1 Geliştirme Dokümanı

> Not: Bu doküman ArtSenseV2 bağlamı içindir. Buradaki `Minted` ve `BoughtRefunded` referansları tarihsel/V2 davranışını anlatır; ArtSenseV3'te bu eventler yoktur.

---

## 1️⃣ PROJE BAĞLAMI – TEK PARÇA AKTARIM ÖZETİ

Bu bölüm, mevcut sohbetin **başka bir chat’e veya ekip arkadaşına aynen aktarılabilecek** özetidir.

### Genel Tanım

ArtSenseV2, ERC721A tabanlı, **refund + inventory + proceeds** mekanizması olan bir NFT satış protokolüdür.  
Protokol hem **on-chain (Web3)** hem **off-chain (Web2)** satışları destekler.

Refund edilen NFT’ler yakılmaz:
- NFT sözleşmeye geri döner
- Envanterde tutulur (LIFO)
- Daha sonraki satışlarda tekrar satılır

### Mevcut Durum

- **Chain:** Ethereum Sepolia  
- **Contract Address:** `0xb3DBaCb826739e4b41CDAd5d6Db8c1B435c8a170`  
- **Admin Model:** Şimdilik EOA, ileride Safe multisig planlanıyor  

### Dashboard & Monitoring Hedefi

Dashboard üç ana rol üstlenir:

1. **Read-only Observability**
   - Satış durumu
   - Refund & inventory durumu
   - Proceeds ve treasury görünümü

2. **Monitoring & Alerting**
   - Büyük withdraw alarmları
   - Refund spike
   - Metadata / payment token değişimi
   - Admin aksiyonları

3. **Admin Control Plane (ileriki aşama)**
   - Parametre güncellemeleri
   - Pause / unpause
   - Withdraw
   - Safe entegrasyonuna hazır yapı

### İzlenen Temel Event’ler

- Purchased, Minted  
- Refunded, BoughtRefunded  
- ProceedsPaid  
- Deposit, Withdraw  
- OwnerMinted  
- ContractURIUpdated  

### Okunacak Kritik Global State’ler

- Sale & Supply:
  - `saleEnabled`
  - `publicMinted`, `reservedMinted`
  - `MAX_SUPPLY`, `PUBLIC_SUPPLY`, `RESERVE_SUPPLY`

- Pricing:
  - `preSalePrice`, `openSalePrice`
  - `preSaleQuantity`, `openSaleQuantity`

- Refund / Proceeds:
  - `dueDate`
  - `refundFeeBps`
  - `auctionProceedsPerToken`
  - `refundedTokens.length`

- Treasury:
  - `paymentToken`
  - `paymentToken.balanceOf(contract)`

### Geliştirme Stratejisi

1. **MVP-1:** Read-only Status Dashboard  
2. **MVP-2:** Event feed + indexer  
3. **MVP-3:** Alerting  
4. **MVP-4:** Admin tx builder (EOA → Safe)

---

## 2️⃣ MVP-1 – READ-ONLY STATUS DASHBOARD

### 🎯 Amaç

Tek bir ekranda şu sorulara cevap vermek:

- Satış açık mı?
- Refund hâlâ mümkün mü?
- Envanterde kaç NFT var?
- Treasury’de ne kadar bakiye var?

Bu aşamada:
- ❌ Admin tx yok  
- ❌ Alert yok  
- ✅ Sadece read-only on-chain veriler

---

## 📄 MVP-1 Sayfası: Overview / Status

### 🟢 Network & Contract
- Network: **Sepolia**
- Contract address (Etherscan linkli)

### 🟢 Sale Status
- `saleEnabled`
- `paused()`
- `dueDate`
- Kalan süre
- “Refund açık / kapalı” etiketi

### 🟢 Supply & Inventory
- `publicMinted`
- `reservedMinted`
- `totalSupply()`
- `MAX_SUPPLY`
- Inventory size: `refundedTokens.length`

### 🟢 Pricing & Limits
- `preSalePrice`
- `openSalePrice`
- `preSaleQuantity`
- `openSaleQuantity`
- `maxPerWallet`
- `refundFeeBps`

### 🟢 Proceeds
- `auctionProceedsPerToken`

### 🟢 Treasury
- `paymentToken` adresi
- Token `symbol` / `decimals`
- `paymentToken.balanceOf(contract)`

---

## 🔧 Teknik Gereksinimler (MVP-1)

### Frontend
- Next.js
- wagmi + viem (veya ethers)
- Public RPC (Alchemy / Infura / QuickNode)

### Backend
- ❌ Gerekli değil (tamamen frontend)

---

## 📦 Gerekli On-chain Read Çağrıları

```
saleEnabled()
paused()
dueDate()
publicMinted()
reservedMinted()
totalSupply()

MAX_SUPPLY()
PUBLIC_SUPPLY()
RESERVE_SUPPLY()

preSalePrice()
openSalePrice()
preSaleQuantity()
openSaleQuantity()

maxPerWallet()
refundFeeBps()

auctionProceedsPerToken()

refundedTokens.length

paymentToken()
paymentToken.balanceOf(contract)
paymentToken.decimals()
paymentToken.symbol()
```

---

## 🧠 UI Davranış Kuralları

- **Chain Guard:** Sepolia dışında işlem yapılmaz
- **Decimals:** TOKEN_DECIMALS = 6
- **Time Logic:** `block.timestamp < dueDate` → Refund açık
- **Loading State:** Skeleton / spinner kullan

---

## 📁 Önerilen Klasör Yapısı

```
dashboard/
  app/
    page.tsx
  lib/
    contracts.ts
    reads.ts
    format.ts
```

---

## ✅ MVP-1 Sonunda Kazanımlar

- Kontrat için gerçek zamanlı sağlık ekranı
- Operasyonel hataları erken yakalama
- MVP-2, MVP-3 ve MVP-4 için sağlam temel

---

## 🔜 Sonraki Adım

ABI path’i hazır olduğunda:

```
out/ArtSenseV2Optimized.sol/ArtSenseV2Optimized.json
```

Bu noktadan sonra:
- birebir çalışan read kodları
- React component örnekleri
- indexer ve alerting altyapısı

ile devam edilebilir.
