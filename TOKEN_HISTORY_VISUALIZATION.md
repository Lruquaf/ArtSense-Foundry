# Token History & Visualization: Analiz ve Öneriler

## 📊 Mevcut Durum Analizi

### Events Sayfası (`/events`)

**Mevcut Özellikler:**
- ✅ `filterTokenId` input field var (advanced filters'da)
- ✅ Event stream'de tokenId filtresi çalışıyor (`useEventStream.ts`)
- ✅ Event args'da `tokenId` bilgisi var (Transfer, Refunded, ProceedsPaid, etc.)
- ❌ **Token ID bazında özel görünüm YOK**
- ❌ **Token geçmişi timeline YOK**
- ❌ **Görsel/grafiksel gösterim YOK**

**Event Types ve TokenId İlişkisi:**

| Event Type | TokenId Var mı? | Args'da Nerede? | Açıklama |
|------------|----------------|-----------------|----------|
| `Transfer` | ✅ Evet | `args.tokenId` | Token transfer edildi |
| `Minted` | ❌ Hayır | - | Toplu mint (quantity var) |
| `Refunded` | ✅ Evet | `args.tokenId` | Token iade edildi |
| `ProceedsPaid` | ✅ Evet | `args.tokenId` | Token için proceeds ödendi |
| `Purchased` | ❌ Hayır | - | Toplu satın alma (amount var) |
| `BoughtRefunded` | ❌ Hayır | - | Refunded token satın alındı |
| `OwnerMinted` | ❌ Hayır | - | Owner mint (quantity var) |

**Not**: `Minted`, `Purchased`, `BoughtRefunded` eventlerinde tokenId yok ama bu eventlerden sonra `Transfer` eventleri gelir ve tokenId'leri oradan çıkarılabilir.

## 🎯 Özellik 1: Token ID Bazında Event Geçmişi

### Kullanım Senaryoları

1. **Token Detail Sayfası**: `/tokens/[tokenId]` veya `/events?tokenId=123&view=timeline`
2. **Token History Widget**: Dashboard'da veya başka sayfalarda küçük widget
3. **Token Search**: Events sayfasında token ID arama ve özel görünüm

### Yaklaşım Seçenekleri

#### Yaklaşım 1: Token Detail Sayfası (Dedicated Page)

**Nasıl çalışır:**
- `/tokens/[tokenId]` route'u
- Token bilgileri (tokenInfo, metadata, current owner)
- Token geçmişi (tüm ilgili eventler)
- Timeline görünümü

**Avantajlar:**
- ✅ Tam özellikli sayfa
- ✅ URL'den direkt erişim (`/tokens/123`)
- ✅ Deep linking mümkün
- ✅ SEO-friendly (opsiyonel)

**Dezavantajlar:**
- ⚠️ Yeni route gerekir
- ⚠️ Sayfa geçişi var

**Örnek URL:**
```
/tokens/123
/tokens/123?view=timeline
/tokens/123?view=table
```

#### Yaklaşım 2: Events Sayfasında Modal/Expanded View

**Nasıl çalışır:**
- Events sayfasında tokenId filtresi aktifken özel görünüm
- Modal veya expanded section ile token geçmişi
- Timeline veya table görünümü

**Avantajlar:**
- ✅ Mevcut sayfa içinde kalır
- ✅ Minimal değişiklik
- ✅ Hızlı erişim

**Dezavantajlar:**
- ⚠️ Events sayfası kalabalıklaşabilir
- ⚠️ URL'den direkt erişim zor

**Örnek:**
```
/events?tokenId=123 → Özel token history section göster
```

#### Yaklaşım 3: Hybrid (Önerilen)

**Nasıl çalışır:**
- Events sayfasında tokenId filtresi → Token history widget göster
- Widget'da "View Full History" linki → `/tokens/[tokenId]` sayfasına yönlendir
- Her iki yerde de aynı component kullanılır

**Avantajlar:**
- ✅ Hızlı erişim (events sayfasında)
- ✅ Detaylı görünüm (dedicated page)
- ✅ Component reuse

## 🎨 Özellik 2: Token Hareketlerini Görselleştirme

### Görselleştirme Türleri

#### 1. Timeline View (Zaman Çizelgesi)

**Nasıl görünür:**
```
[Mint] ──→ [Transfer to Alice] ──→ [Refund] ──→ [BoughtRefunded] ──→ [Transfer to Bob] ──→ [ProceedsPaid]
  │            │                      │                │                    │                    │
  t0           t1                     t2               t3                   t4                   t5
```

**Özellikler:**
- ✅ Kronolojik sıralama
- ✅ Event type'lara göre renk kodlama
- ✅ Timestamp gösterimi
- ✅ Hover'da detaylar

**Kullanım:**
- Token geçmişini anlamak için ideal
- Her event'in ne zaman olduğunu görmek için

#### 2. Flow Diagram (Akış Diyagramı)

**Nasıl görünür:**
```
┌─────────┐
│  Mint   │
└────┬────┘
     │
     ▼
┌─────────────┐
│ Transfer    │
│ (to Alice)  │
└────┬────────┘
     │
     ▼
┌─────────┐
│ Refund  │
└────┬────┘
     │
     ▼
┌─────────────────┐
│ BoughtRefunded  │
│ (to Bob)        │
└────┬────────────┘
     │
     ▼
┌──────────────┐
│ ProceedsPaid │
└──────────────┘
```

**Özellikler:**
- ✅ Akış yönü net
- ✅ Event type'lar görsel olarak farklı
- ✅ Owner değişiklikleri gösterilir

**Kullanım:**
- Token'ın "hayat hikayesi"ni anlamak için
- Owner değişikliklerini takip etmek için

#### 3. Sankey Diagram (Sahip Değişiklikleri)

**Nasıl görünür:**
```
[Mint] ──┐
         ├──→ [Alice] ──┐
[Refund] ──┘            ├──→ [Contract] ──┐
                                    │      ├──→ [Bob]
[BoughtRefunded] ───────────────────┘      │
                                            │
[ProceedsPaid] ────────────────────────────┘
```

**Özellikler:**
- ✅ Owner değişikliklerini vurgular
- ✅ Token'ın kimlerden geçtiğini gösterir
- ✅ Akış kalınlığı (ne kadar süre kaldı)

**Kullanım:**
- Token'ın sahiplik geçmişini anlamak için
- Hangi adreslerin token'a sahip olduğunu görmek için

#### 4. Gantt Chart (Zaman Bazlı Durum)

**Nasıl görünür:**
```
Owner Timeline:
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━Id: 123
Owner: Bob (0x...)
Status: Proceeds Paid
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

**Özellikler:**
- ✅ Zaman çizelgesi üzerinde owner durumu
- ✅ Her owner için renk kodlama
- ✅ Süre gösterimi (ne kadar süre kaldı)

**Kullanım:**
- Token'ın hangi adreslerde ne kadar süre kaldığını görmek için
- Owner değişikliklerinin zamanlamasını anlamak için

## 🏗️ Teknik Implementasyon

### 1. Token History Component Yapısı

```tsx
// components/token/TokenHistory.tsx
interface TokenHistoryProps {
  tokenId: string;
  events: ParsedEvent[];
  view?: 'timeline' | 'flow' | 'table';
}

export function TokenHistory({ tokenId, events, view = 'timeline' }: TokenHistoryProps) {
  // Token'a özel eventleri filtrele
  const tokenEvents = useMemo(() => {
    return events.filter(event => {
      // TokenId direkt varsa
      if (event.args?.tokenId === tokenId) return true;
      
      // Transfer eventlerinde tokenId kontrolü
      if (event.type === 'Transfer') {
        return event.args?.tokenId === tokenId;
      }
      
      // Minted/Purchased eventlerinden sonra gelen Transfer'leri bul
      // (Bu daha kompleks, transaction hash'e göre eşleştirme gerekir)
      return false;
    });
  }, [events, tokenId]);
  
  // Owner timeline oluştur
  const ownerTimeline = useMemo(() => {
    return buildOwnerTimeline(tokenEvents);
  }, [tokenEvents]);
  
  return (
    <div>
      {view === 'timeline' && <TimelineView events={tokenEvents} />}
      {view === 'flow' && <FlowDiagram events={tokenEvents} />}
      {view === 'table' && <TableView events={tokenEvents} />}
    </div>
  );
}
```

### 2. Timeline View Component

```tsx
// components/token/TimelineView.tsx
function TimelineView({ events }: { events: ParsedEvent[] }) {
  const sortedEvents = useMemo(() => {
    return [...events].sort((a, b) => 
      a.blockTimestamp - b.blockTimestamp || a.logIndex - b.logIndex
    );
  }, [events]);
  
  return (
    <div className="relative">
      {/* Vertical timeline line */}
      <div className="absolute left-4 top-0 bottom-0 w-0.5 bg-neutral-200 dark:bg-neutral-700" />
      
      {sortedEvents.map((event, idx) => (
        <TimelineEvent
          key={event.id}
          event={event}
          position={idx}
          isLast={idx === sortedEvents.length - 1}
        />
      ))}
    </div>
  );
}

function TimelineEvent({ event, position, isLast }: TimelineEventProps) {
  const eventConfig = EVENT_CONFIG[event.type];
  
  return (
    <div className="relative flex items-start gap-4 pb-8">
      {/* Timeline dot */}
      <div className="relative z-10">
        <div 
          className="w-8 h-8 rounded-full border-2 border-white dark:border-neutral-900"
          style={{ backgroundColor: eventConfig.color }}
        />
      </div>
      
      {/* Event content */}
      <div className="flex-1">
        <div className="flex items-center gap-2">
          <span className="font-semibold">{eventConfig.label}</span>
          <span className="text-xs text-neutral-500">
            {formatTimestamp(event.blockTimestamp)}
          </span>
        </div>
        <EventDetails event={event} />
      </div>
    </div>
  );
}
```

### 3. Flow Diagram Component

```tsx
// components/token/FlowDiagram.tsx
function FlowDiagram({ events }: { events: ParsedEvent[] }) {
  const nodes = useMemo(() => buildFlowNodes(events), [events]);
  const edges = useMemo(() => buildFlowEdges(events), [events]);
  
  return (
    <div className="flow-diagram">
      {nodes.map((node, idx) => (
        <FlowNode key={node.id} node={node} position={idx} />
      ))}
      {edges.map((edge) => (
        <FlowEdge key={edge.id} edge={edge} />
      ))}
    </div>
  );
}

function buildFlowNodes(events: ParsedEvent[]): FlowNode[] {
  const nodes: FlowNode[] = [];
  
  for (const event of events) {
    if (event.type === 'Transfer') {
      const from = event.args?.from as string;
      const to = event.args?.to as string;
      
      nodes.push({
        id: `transfer-${event.id}`,
        type: 'transfer',
        from,
        to,
        event,
      });
    } else if (event.type === 'Refunded') {
      nodes.push({
        id: `refund-${event.id}`,
        type: 'refund',
        event,
      });
    }
    // ... diğer event type'ları
  }
  
  return nodes;
}
```

### 4. Owner Timeline Builder

```tsx
// lib/token/ownerTimeline.ts
interface OwnerPeriod {
  owner: string;
  startTimestamp: number;
  endTimestamp: number | null; // null = current owner
  startEvent: ParsedEvent;
  endEvent: ParsedEvent | null;
}

export function buildOwnerTimeline(events: ParsedEvent[]): OwnerPeriod[] {
  const periods: OwnerPeriod[] = [];
  const sortedEvents = [...events].sort((a, b) => 
    a.blockTimestamp - b.blockTimestamp || a.logIndex - b.logIndex
  );
  
  let currentOwner: string | null = null;
  let currentStartEvent: ParsedEvent | null = null;
  
  for (const event of sortedEvents) {
    if (event.type === 'Transfer') {
      const from = event.args?.from as string;
      const to = event.args?.to as string;
      
      // Eğer bir owner varsa, period'u kapat
      if (currentOwner && currentStartEvent) {
        periods.push({
          owner: currentOwner,
          startTimestamp: currentStartEvent.blockTimestamp,
          endTimestamp: event.blockTimestamp,
          startEvent: currentStartEvent,
          endEvent: event,
        });
      }
      
      // Yeni owner'ı başlat
      currentOwner = to;
      currentStartEvent = event;
    } else if (event.type === 'Minted' || event.type === 'OwnerMinted') {
      // Mint event'inden sonra Transfer gelir, o zaman owner belirlenir
      // Ama şimdilik mint event'ini işaretle
    }
  }
  
  // Son owner'ı ekle (hala sahip)
  if (currentOwner && currentStartEvent) {
    periods.push({
      owner: currentOwner,
      startTimestamp: currentStartEvent.blockTimestamp,
      endTimestamp: null,
      startEvent: currentStartEvent,
      endEvent: null,
    });
  }
  
  return periods;
}
```

## 📋 Event Type Config

```tsx
// lib/token/eventConfig.ts
export const EVENT_CONFIG: Record<EventType, {
  label: string;
  color: string;
  icon: string;
  category: 'mint' | 'transfer' | 'refund' | 'proceeds' | 'other';
}> = {
  Transfer: {
    label: 'Transfer',
    color: '#3b82f6', // blue
    icon: '↔️',
    category: 'transfer',
  },
  Minted: {
    label: 'Minted',
    color: '#10b981', // green
    icon: '✨',
    category: 'mint',
  },
  Refunded: {
    label: 'Refunded',
    color: '#f59e0b', // amber
    icon: '↩️',
    category: 'refund',
  },
  ProceedsPaid: {
    label: 'Proceeds Paid',
    color: '#8b5cf6', // purple
    icon: '💰',
    category: 'proceeds',
  },
  BoughtRefunded: {
    label: 'Bought Refunded',
    color: '#06b6d4', // cyan
    icon: '🛒',
    category: 'transfer',
  },
  // ... diğer event type'ları
};
```

## 🎨 UI/UX Önerileri

### 1. View Toggle (Timeline / Flow / Table)

```tsx
<div className="flex gap-2 mb-4">
  <button onClick={() => setView('timeline')}>
    Timeline
  </button>
  <button onClick={() => setView('flow')}>
    Flow Diagram
  </button>
  <button onClick={() => setView('table')}>
    Table
  </button>
</div>
```

### 2. Token Info Header

```tsx
<div className="mb-6 rounded-xl border p-4">
  <h2>Token #{tokenId}</h2>
  <div className="grid grid-cols-2 gap-4 mt-2">
    <div>
      <span className="text-sm text-neutral-500">Current Owner:</span>
      <span className="ml-2 font-mono">{currentOwner}</span>
    </div>
    <div>
      <span className="text-sm text-neutral-500">Status:</span>
      <span className="ml-2">{tokenStatus}</span>
    </div>
  </div>
</div>
```

### 3. Event Details Modal

```tsx
// Her event'e tıklanınca detay modal'ı açılır
function EventDetailsModal({ event, isOpen, onClose }) {
  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <h3>{EVENT_CONFIG[event.type].label}</h3>
      <div>
        <p>Block: {event.blockNumber}</p>
        <p>Timestamp: {formatTimestamp(event.blockTimestamp)}</p>
        <p>Transaction: {shortenAddress(event.transactionHash)}</p>
        <pre>{JSON.stringify(event.args, null, 2)}</pre>
      </div>
    </Modal>
  );
}
```

## 🚀 Implementasyon Adımları

### Phase 1: Token History Component
1. ✅ Token ID bazında event filtreleme
2. ✅ Timeline view component
3. ✅ Event config (renkler, iconlar)
4. ✅ Owner timeline builder

### Phase 2: Görselleştirmeler
1. ✅ Flow diagram component
2. ✅ Sankey diagram (opsiyonel)
3. ✅ Gantt chart (opsiyonel)

### Phase 3: Entegrasyon
1. ✅ Token detail sayfası (`/tokens/[tokenId]`)
2. ✅ Events sayfasında token history widget
3. ✅ Dashboard'dan token history linki

### Phase 4: UX İyileştirmeleri
1. ✅ View toggle (timeline/flow/table)
2. ✅ Event details modal
3. ✅ Loading states
4. ✅ Empty states

## 📊 Örnek Kullanım Senaryosu

1. **Kullanıcı Dashboard'da:**
   - Token ID sorgusu yapıyor: `123`
   - Token info görüyor: `salePrice`, `proceedStatus`

2. **"View History" Butonuna Tıklıyor:**
   - `/tokens/123` sayfasına yönlendiriliyor

3. **Token Detail Sayfası:**
   - Token bilgileri (current owner, status)
   - Timeline view (default)
   - Tüm ilgili eventler kronolojik sırada

4. **Flow Diagram'a Geçiş:**
   - Akış diyagramı görünüyor
   - Owner değişiklikleri net görülüyor

5. **Event'e Tıklama:**
   - Event details modal açılıyor
   - Transaction hash, block number, args gösteriliyor

## ✅ Sonuç ve Öneri

**Önerilen Yaklaşım:**

1. **Token Detail Sayfası**: `/tokens/[tokenId]`
   - Timeline view (default)
   - Flow diagram (toggle ile)
   - Table view (toggle ile)

2. **Events Sayfası Entegrasyonu:**
   - TokenId filtresi aktifken → Token history widget göster
   - "View Full History" linki → `/tokens/[tokenId]` sayfasına yönlendir

3. **Dashboard Entegrasyonu:**
   - Token info sorgusunda "View History" butonu
   - `/tokens/[tokenId]` sayfasına yönlendir

**Başlangıç için:**
- Timeline view ile başla (en basit ve anlaşılır)
- Sonra flow diagram ekle
- En son advanced görselleştirmeler (Sankey, Gantt)

**Kütüphaneler:**
- Timeline: Custom CSS veya `react-vertical-timeline-component`
- Flow Diagram: `react-flow` veya `react-d3-graph`
- Sankey: `recharts` veya `d3-sankey`
