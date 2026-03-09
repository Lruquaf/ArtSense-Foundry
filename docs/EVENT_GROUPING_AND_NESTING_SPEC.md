# Event Gruplama ve Nested Yapı Spesifikasyonu

Bu doküman, ArtSenseV3 event akışının güncel haline göre gruplama kurallarını tanımlar.

Önemli fark: `Minted` ve `BoughtRefunded` eventleri artık V3'te emit edilmez. Satın alma akışında görülen alt eventler yalnızca ERC721 `Transfer` kayıtlarıdır.

---

## 1. Temel Model

### 1.1 Group

- Her group bir primary event ve ona bağlı related eventlerden oluşur.
- Aynı transaction içinde birden fazla primary olabilir.
- Sonuç olarak `1 tx -> N group` mümkündür.

### 1.2 Primary Eventler

Primary olabilen event tipleri:

- `ArtSenseCreated`
- `Purchased`
- `Refunded`
- `ProceedsPaid`
- `OwnerMinted`
- `Withdraw`
- `Deposit`
- `ContractURIUpdated`
- `SaleEnabledUpdated`
- `MaxPerWalletUpdated`
- `PaymentTokenUpdated`
- `SaleQuantitiesUpdated`
- `SalePricesUpdated`
- `RefundParamsUpdated`
- `DueDateUpdated`
- `AuctionProceedsPerTokenUpdated`
- `OwnershipTransferred`
- `WalletLimitExclusionUpdated`
- `RoleGranted`
- `RoleRevoked`
- `RoleAdminChanged`

### 1.3 Internal Eventler

- `Transfer`

`Transfer` hiçbir zaman primary kabul edilmez; uygun primary'nin altına bağlanır. Primary bulunamazsa fallback group oluşabilir.

---

## 2. Hiyerarşi Kuralları

### 2.1 Purchased

`Purchased` artık doğrudan `Transfer` child'larına sahiptir.

```text
Group - Purchased
└── Purchased
    ├── Transfer
    ├── Transfer
    └── Transfer
```

Eşleştirme kuralları:

- `Transfer.logIndex < Purchased.logIndex`
- `Transfer.args.to == Purchased.args.buyer`
- `Transfer.args.from == 0x0` ise yeni mint teslimidir
- `Transfer.args.from == contractAddress` ise sözleşme envanterinden teslimdir
- Mümkünse `Purchased.args.quantity` kadar en yakın transfer seçilir

### 2.2 OwnerMinted

```text
Group - OwnerMinted
└── OwnerMinted
    ├── Transfer
    └── Transfer
```

Eşleştirme kuralları:

- `Transfer.logIndex < OwnerMinted.logIndex`
- `Transfer.args.from == 0x0`
- `Transfer.args.to == OwnerMinted.args.to`
- Mümkünse `OwnerMinted.args.quantity` kadar transfer seçilir

### 2.3 Refunded

```text
Group - Refunded
└── Refunded
    └── Transfer
```

Eşleştirme kuralları:

- `Transfer.logIndex < Refunded.logIndex`
- `Transfer.args.from == Refunded.args.user|owner|buyer`
- `Transfer.args.to == contractAddress`
- Varsa `tokenId` birebir eşleşir

### 2.4 ProceedsPaid ve Diğer Tekil Eventler

- `ProceedsPaid` child üretmez
- Admin/konfigürasyon eventleri genellikle tek başına primary'dir

---

## 3. Çoklu Primary Kuralları

### 3.1 Batch Eventler

Bu tipler aynı tx içinde birden fazla kez geçebilir ve her biri ayrı group oluşturur:

- `Purchased`
- `Refunded`
- `ProceedsPaid`
- `RoleRevoked`

### 3.2 RoleGranted İstisnası

`RoleGranted` için tek özel kural:

- Tx içinde `role = 0x00` (DEFAULT_ADMIN_ROLE) varsa bu event primary olur
- Aynı tx ve aynı kontrattaki diğer `RoleGranted` eventleri related olur
- Farklı kontratlardaki `RoleGranted` eventleri kendi primary'si olarak kalır

---

## 4. Sıralama Kuralları

- Eventler önce `logIndex ASC` ile okunur
- Aynı parent altındaki child eventler UI'da `logIndex DESC` ile gösterilir
- `groupOrder`, primary eventlerin tx içindeki `logIndex ASC` sırasıdır

---

## 5. Örnekler

### 5.1 Tek Purchased

```text
logIndex 40: Transfer(from=0x0, to=Alice, tokenId=10)
logIndex 41: Transfer(from=0x0, to=Alice, tokenId=11)
logIndex 42: Purchased(buyer=Alice, quantity=2)
```

Beklenen group:

```text
Purchased(42)
├── Transfer(41)
└── Transfer(40)
```

### 5.2 Inventory + Mint Karışık Satış

```text
logIndex 50: Transfer(from=contract, to=Bob, tokenId=3)
logIndex 51: Transfer(from=0x0, to=Bob, tokenId=12)
logIndex 52: Purchased(buyer=Bob, quantity=2)
```

Beklenen group:

```text
Purchased(52)
├── Transfer(51)  // yeni mint
└── Transfer(50)  // inventory
```

### 5.3 Aynı Tx İçinde İki Purchased

```text
logIndex 24: Transfer(to=A, tokenId=1)
logIndex 25: Transfer(to=A, tokenId=2)
logIndex 30: Purchased(buyer=A, quantity=2)
logIndex 31: Transfer(to=B, tokenId=3)
logIndex 35: Purchased(buyer=B, quantity=1)
```

Beklenen:

- `Purchased(A)` için ayrı group
- `Purchased(B)` için ayrı group

---

## 6. Metadata Alanları

DB veya ingest katmanında tutulacak metadata:

| Alan | Açıklama |
|------|----------|
| `groupPrimaryId` | Event'in bağlı olduğu primary event id'si |
| `parentEventId` | Doğrudan parent event id'si; primary için `null` |
| `groupOrder` | Aynı tx içindeki group sırası |

Örnek:

| id | type | groupPrimaryId | parentEventId | groupOrder |
|----|------|----------------|---------------|------------|
| p1 | Purchased | p1 | null | 0 |
| t1 | Transfer | p1 | p1 | 0 |
| t2 | Transfer | p1 | p1 | 0 |

---

## 7. Fallback Davranışı

- Hiç primary yoksa son event fallback primary gibi gösterilebilir
- Eşleşmeyen `Transfer` eventleri semantik olarak başka primary'ye daha iyi uyuyorsa oraya bırakılır
- Hiçbir primary ile güvenli eşleşme yoksa en yakın primary'ye orphan related olarak eklenebilir

---

## 8. Sonuç

Güncel V3 modeli şu iki akış etrafında düşünülmelidir:

- `Purchased -> Transfer`
- `OwnerMinted/Refunded -> Transfer`

`Minted` ve `BoughtRefunded` artık sadece tarihsel/V2 belgelerinde anlamlıdır; V3 grouping kurgusunda kullanılmamalıdır.
