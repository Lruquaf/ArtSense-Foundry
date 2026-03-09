# Token History & Visualization

Bu not, ArtSenseV3 için token bazlı geçmiş görünümünün nasıl kurulması gerektiğini özetler.

Önemli fark: `Minted` ve `BoughtRefunded` eventleri V3'te yoktur. Token kimliği çıkarımı için kanonik kaynak `Transfer` eventidir.

---

## 1. TokenId ve Event İlişkisi

| Event Type | TokenId Var mı? | Not |
|------------|-----------------|-----|
| `Transfer` | Evet | Token hareketinin asıl kaynağı |
| `Refunded` | Evet | Tek token için iade |
| `ProceedsPaid` | Evet | Tek token için proceeds |
| `Purchased` | Hayır | Token listesi aynı tx içindeki `Transfer` eventlerinden çıkarılır |
| `OwnerMinted` | Hayır | Token listesi aynı tx içindeki `Transfer` eventlerinden çıkarılır |

Sonuç:

- Token detail ekranında önce `Transfer` eventleri temel alınmalıdır
- `Purchased` ve `OwnerMinted` yalnızca aynı tx içindeki `Transfer` eventlerini açıklayan üst eventlerdir

---

## 2. Önerilen Görünüm

### 2.1 Hybrid Model

- `/events?tokenId=123` içinde hızlı geçmiş özeti
- `/tokens/123` gibi özel bir detay sayfası
- Her iki yerde de aynı timeline bileşeni kullanılabilir

### 2.2 Timeline Örneği

```text
[Purchased] -> [Transfer to Alice] -> [Refunded] -> [Transfer to Contract] -> [Purchased] -> [Transfer to Bob] -> [ProceedsPaid]
```

Bu modelde:

- `Purchased` tokenId taşımaz ama ilgili `Transfer` ile ilişkilendirilir
- Inventory satışı `Transfer.from == contractAddress` ile anlaşılır

---

## 3. Filtreleme Stratejisi

Token history çıkarırken:

1. `args.tokenId == targetTokenId` olan tüm eventleri al
2. Aynı tx içindeki ilişkili `Purchased` veya `OwnerMinted` eventlerini bağla
3. Timeline'ı `blockTimestamp ASC`, sonra `logIndex ASC` ile sırala

Temel kural:

- Token kimliği `Transfer`, `Refunded`, `ProceedsPaid` gibi tokenId taşıyan eventlerden çıkar
- `Purchased` gibi aggregate eventler sadece açıklayıcı üst bağlam sağlar

---

## 4. UI Bileşen Önerisi

```tsx
interface TokenHistoryEntry {
  primary: ParsedEvent;
  related: ParsedEvent[];
}
```

Örnek mapping:

- `Purchased` + ilgili `Transfer`
- `Refunded` + ilgili `Transfer`
- `OwnerMinted` + ilgili `Transfer`
- `ProceedsPaid` tek başına

---

## 5. Event Config

```ts
export const EVENT_CONFIG = {
  Transfer: {
    label: "Transfer",
    category: "transfer",
  },
  Purchased: {
    label: "Purchased",
    category: "sale",
  },
  Refunded: {
    label: "Refunded",
    category: "refund",
  },
  OwnerMinted: {
    label: "Owner Minted",
    category: "mint",
  },
  ProceedsPaid: {
    label: "Proceeds Paid",
    category: "proceeds",
  },
};
```

---

## 6. Owner Timeline

Owner geçmişi için yalnızca `Transfer` eventleri yeterlidir:

- `from = 0x0` -> ilk sahiplik yaratıldı
- `to = contractAddress` -> token sözleşmeye geri döndü
- `from = contractAddress` -> envanterden tekrar satıldı

Bu yüzden owner timeline builder sadece `Transfer` akışına dayanmalıdır.

---

## 7. Sonuç

V3 token geçmişi tasarımında:

- `Transfer` ana veri kaynağıdır
- `Purchased` ve `OwnerMinted` bağlamsal üst eventtir
- `Minted` ve `BoughtRefunded` artık UI modelinin parçası olmamalıdır
