# Dashboard → Actions Smart Links: Implementasyon Planı

## 📊 Mevcut Durum Analizi

### Actions Sayfası (`/actions`)

**Mevcut Yapı:**
- ✅ Kategorilere göre gruplanmış fonksiyonlar (`CategorySection`)
- ✅ Her fonksiyon `TransactionCard` içinde gösteriliyor
- ✅ `TransactionCard` collapsed/expanded state'i var (`defaultCollapsed` prop)
- ✅ `CategorySection` collapsed/expanded state'i var
- ❌ **URL query params desteği YOK** (fonksiyon açma için)
- ❌ **Fonksiyon ID ile direkt erişim YOK**

**TransactionCard Özellikleri:**
- `defaultCollapsed={true}` ile başlıyor (collapsed)
- Header'a tıklayınca expand/collapse oluyor
- Expand'te parametreler, execute butonu vs. gösteriliyor

**CategorySection Özellikleri:**
- Header'a tıklayınca kategori açılıp kapanıyor
- İçindeki tüm fonksiyonlar grid'de gösteriliyor

### Dashboard Sayfası (`/dashboard`)

**Mevcut Yapı:**
- ✅ StatCard component'leri ile veriler gösteriliyor
- ✅ Her StatCard'da refresh butonu var
- ❌ **Quick action butonları YOK**

## 🎯 Önerilen Çözüm: Smart Links + URL Query Params

### Yaklaşım

1. **Dashboard'dan**: StatCard'a küçük "Edit" butonu ekle
2. **Smart Link**: `/actions?function=setSaleEnabled&prefill=true` gibi URL oluştur
3. **Actions sayfası**: URL query params'ı oku, ilgili fonksiyonu bul ve aç

### Avantajlar

✅ **Minimal değişiklik**: Sadece URL query params desteği eklemek yeterli  
✅ **Basit implementasyon**: Mevcut yapıyı bozmadan eklenebilir  
✅ **Deep linking**: URL'yi paylaşabilir, bookmark yapabilir  
✅ **Browser history**: Geri/ileri butonları çalışır  
✅ **Pre-fill desteği**: Mevcut değerleri URL'de taşıyabiliriz (opsiyonel)

### Dezavantajlar

⚠️ **Sayfa geçişi**: Modal kadar hızlı değil (ama kabul edilebilir)  
⚠️ **Scroll pozisyonu**: İlgili fonksiyona scroll etmek gerekebilir

## 🏗️ Teknik Detaylar

### 1. URL Query Params Formatı

```
/actions?function=setSaleEnabled
/actions?function=setMaxPerWallet&prefill=5
/actions?function=setSalePrices&prefill_p1=100000&prefill_p2=150000
```

**Query Param'lar:**
- `function`: Fonksiyon adı (zorunlu)
- `prefill`: Tek parametreli fonksiyonlar için (opsiyonel)
- `prefill_p1`, `prefill_p2`: Çoklu parametreli fonksiyonlar için (opsiyonel)
- `expand`: Category ve TransactionCard'ı otomatik expand et (default: true)

### 2. Actions Sayfası Değişiklikleri

#### A. URL Query Params Okuma

```tsx
// apps/dashboard/app/actions/page.tsx
"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

export default function ActionsPage() {
  const searchParams = useSearchParams();
  const functionName = searchParams.get('function');
  const prefillValue = searchParams.get('prefill');
  const prefillP1 = searchParams.get('prefill_p1');
  const prefillP2 = searchParams.get('prefill_p2');
  
  // İlgili fonksiyonu bul ve expand et
  useEffect(() => {
    if (functionName) {
      // Fonksiyonu bul, kategoriyi aç, card'ı expand et
      handleFunctionOpen(functionName, { prefillValue, prefillP1, prefillP2 });
    }
  }, [functionName, prefillValue, prefillP1, prefillP2]);
  
  // ...
}
```

#### B. Fonksiyon Bulma ve Açma Logic'i

```tsx
// Yeni hook: useFunctionOpener.ts
function useFunctionOpener(functionName: string | null, prefill?: PrefillParams) {
  const [openedFunction, setOpenedFunction] = useState<string | null>(null);
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set());
  
  useEffect(() => {
    if (!functionName) return;
    
    // Fonksiyon tanımını bul
    const functionDef = FUNCTION_DEFINITIONS[functionName];
    if (!functionDef) return;
    
    // Kategoriyi aç
    setExpandedCategories(prev => new Set([...prev, functionDef.category]));
    
    // Fonksiyonu işaretle (expand edilecek)
    setOpenedFunction(functionName);
    
    // Scroll to function (opsiyonel)
    setTimeout(() => {
      const element = document.getElementById(`function-${functionName}`);
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 100);
  }, [functionName]);
  
  return { openedFunction, expandedCategories };
}
```

#### C. CategorySection'a Expand Prop Ekle

```tsx
// components/tx-builder/CategorySection.tsx
interface CategorySectionProps {
  category: FunctionCategory;
  functions: FunctionDefinition[];
  defaultExpanded?: boolean; // Yeni prop
  openedFunction?: string | null; // Yeni prop
}

export function CategorySection({
  category,
  functions,
  defaultExpanded = false,
  openedFunction,
}: CategorySectionProps) {
  const [collapsed, setCollapsed] = useState(!defaultExpanded);
  
  // openedFunction bu kategorideyse aç
  useEffect(() => {
    if (openedFunction && functions.some(f => f.name === openedFunction)) {
      setCollapsed(false);
    }
  }, [openedFunction, functions]);
  
  // ...
}
```

#### D. TransactionCard'a Expand Prop Ekle

```tsx
// components/tx-builder/TransactionCard.tsx
interface TransactionCardProps {
  functionDef: FunctionDefinition;
  defaultCollapsed?: boolean;
  forceExpanded?: boolean; // Yeni prop - URL'den geldiyse
  prefillParams?: Record<string, string>; // Yeni prop - prefill değerleri
}

export function TransactionCard({
  functionDef,
  defaultCollapsed = false,
  forceExpanded = false,
  prefillParams,
}: TransactionCardProps) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed && !forceExpanded);
  
  // Pre-fill parametreleri
  useEffect(() => {
    if (prefillParams && Object.keys(prefillParams).length > 0) {
      // handleParamChange ile pre-fill yap
      Object.entries(prefillParams).forEach(([key, value]) => {
        handleParamChange(key, value);
      });
    }
  }, [prefillParams]);
  
  // ...
}
```

### 3. Dashboard Sayfası Değişiklikleri

#### A. StatCard'a QuickAction Prop Ekle

```tsx
// components/StatCard.tsx
interface QuickAction {
  functionName: string;
  currentValue: unknown;
  prefillKey?: string; // Tek parametre için: "prefill"
  prefillKeys?: string[]; // Çoklu parametre için: ["prefill_p1", "prefill_p2"]
}

export function StatCard({
  title,
  value,
  quickAction,
  // ... diğer props
}: {
  // ...
  quickAction?: QuickAction;
}) {
  const actionUrl = quickAction ? buildActionUrl(quickAction) : null;
  
  return (
    <div className="...">
      {/* ... */}
      {quickAction && (
        <Link
          href={actionUrl!}
          className="ml-2 text-xs text-blue-600 hover:text-blue-700 dark:text-blue-400"
          title={`Edit ${title}`}
        >
          ✏️ Edit
        </Link>
      )}
    </div>
  );
}

function buildActionUrl(action: QuickAction): string {
  const params = new URLSearchParams();
  params.set('function', action.functionName);
  
  // Pre-fill logic
  if (action.prefillKey) {
    // Tek parametre
    params.set(action.prefillKey, String(action.currentValue));
  } else if (action.prefillKeys && Array.isArray(action.currentValue)) {
    // Çoklu parametre (ör: setSalePrices)
    action.prefillKeys.forEach((key, idx) => {
      if (action.currentValue[idx] !== undefined) {
        params.set(key, String(action.currentValue[idx]));
      }
    });
  }
  
  return `/actions?${params.toString()}`;
}
```

#### B. Dashboard'da QuickAction'ları Tanımla

```tsx
// app/dashboard/page.tsx
<StatCard
  title="Sale Enabled"
  value={formatBool(s.saleEnabled)}
  quickAction={{
    functionName: "setSaleEnabled",
    currentValue: s.saleEnabled,
    prefillKey: "prefill",
  }}
/>

<StatCard
  title="Max Per Wallet"
  value={s.maxPerWallet.toString()}
  quickAction={{
    functionName: "setMaxPerWallet",
    currentValue: s.maxPerWallet.toString(),
    prefillKey: "prefill",
  }}
/>

<StatCard
  title="Sale Prices"
  value={/* ... */}
  quickAction={{
    functionName: "setSalePrices",
    currentValue: [s.preSalePrice, s.openSalePrice],
    prefillKeys: ["prefill_p1", "prefill_p2"],
  }}
/>
```

## 📋 Mapping: Dashboard → Actions

| Dashboard Verisi | Function Name | Prefill Format |
|-----------------|---------------|----------------|
| `saleEnabled` (bool) | `setSaleEnabled` | `prefill=true/false` |
| `maxPerWallet` (uint256) | `setMaxPerWallet` | `prefill=5` |
| `refundFeeBps` (uint96) | `setRefundParams` | `prefill=500` |
| `dueDate` (uint256) | `setDueDate` | `prefill=1735689600` |
| `auctionProceedsPerToken` (uint256) | `setAuctionProceeds` | `prefill=200000` |
| `paymentToken` (address) | `setPaymentToken` | `prefill=0x...` |
| `[preSalePrice, openSalePrice]` | `setSalePrices` | `prefill_p1=100000&prefill_p2=150000` |
| `[preSaleQuantity, openSaleQuantity]` | `setSaleQuantities` | `prefill_p1=1000&prefill_p2=9000` |

## 🔧 Implementasyon Adımları

### Phase 1: Actions Sayfası Hazırlığı

1. ✅ **URL Query Params Okuma**
   - `useSearchParams` hook'u ekle
   - `function` param'ını oku

2. ✅ **Fonksiyon Bulma Logic'i**
   - `FUNCTION_DEFINITIONS`'dan fonksiyonu bul
   - Kategori bilgisini al

3. ✅ **CategorySection Expand Desteği**
   - `defaultExpanded` prop ekle
   - `openedFunction` prop ekle
   - URL'den geldiyse kategoriyi aç

4. ✅ **TransactionCard Expand Desteği**
   - `forceExpanded` prop ekle
   - URL'den geldiyse card'ı expand et
   - `id` attribute ekle (scroll için)

5. ✅ **Pre-fill Desteği**
   - `prefillParams` prop ekle TransactionCard'a
   - URL'den gelen değerleri parse et ve pre-fill yap

6. ✅ **Scroll to Function**
   - İlgili fonksiyona smooth scroll
   - `id="function-{functionName}"` attribute ekle

### Phase 2: Dashboard Entegrasyonu

1. ✅ **StatCard'a QuickAction Prop**
   - `quickAction?: QuickAction` prop ekle
   - Edit butonu render et

2. ✅ **URL Builder Function**
   - `buildActionUrl` helper function
   - Pre-fill logic'i

3. ✅ **Dashboard'da QuickAction Tanımları**
   - Her StatCard'a uygun quickAction ekle
   - Mapping tablosuna göre

### Phase 3: UX İyileştirmeleri

1. ✅ **Loading State**
   - Actions sayfasına geçişte loading göster
   - Fonksiyon bulunamazsa error mesajı

2. ✅ **Visual Feedback**
   - İlgili fonksiyonu highlight et (geçici)
   - "Opened from dashboard" badge'i (opsiyonel)

3. ✅ **Browser History**
   - Back butonu ile dashboard'a dönüş
   - URL'yi temizle (opsiyonel)

## ⚠️ Potansiyel Sorunlar ve Çözümler

### Sorun 1: Fonksiyon Bulunamazsa

**Çözüm:**
```tsx
if (!functionDef) {
  // Error toast göster
  toast.error(`Function "${functionName}" not found`);
  // URL'yi temizle
  router.replace('/actions');
}
```

### Sorun 2: Pre-fill Değerleri Yanlış Format

**Çözüm:**
```tsx
// ParameterInput component'inde validation var zaten
// Pre-fill değerleri de aynı validation'dan geçer
```

### Sorun 3: Category Collapsed Durumda

**Çözüm:**
```tsx
// CategorySection'da defaultExpanded prop ile aç
// useEffect ile openedFunction kontrolü
```

### Sorun 4: Scroll Timing

**Çözüm:**
```tsx
// setTimeout ile biraz bekle (render tamamlansın)
setTimeout(() => {
  element.scrollIntoView({ behavior: 'smooth' });
}, 100);
```

## 🎨 UI/UX Önerileri

### Edit Butonu Stili

```tsx
// Küçük, minimal, hover'da belirgin
<Link
  href={actionUrl!}
  className="ml-2 inline-flex items-center gap-1 text-xs text-neutral-400 hover:text-blue-600 dark:text-neutral-500 dark:hover:text-blue-400 transition-colors"
  title={`Edit ${title}`}
>
  <svg className="h-3 w-3" ...>
    {/* Edit icon */}
  </svg>
  <span className="hidden sm:inline">Edit</span>
</Link>
```

### Visual Feedback (Actions Sayfasında)

```tsx
// İlgili fonksiyonu geçici olarak highlight et
<div
  id={`function-${functionName}`}
  className={cn(
    "rounded-xl border-2",
    openedFunction === functionName && "ring-2 ring-blue-500 animate-pulse"
  )}
>
  {/* ... */}
</div>

// 3 saniye sonra highlight'ı kaldır
useEffect(() => {
  if (openedFunction === functionName) {
    setTimeout(() => {
      setOpenedFunction(null);
    }, 3000);
  }
}, [openedFunction, functionName]);
```

## 📝 Örnek Kullanım Senaryosu

1. **Kullanıcı Dashboard'da:**
   - "Sale Enabled: false" görüyor
   - "✏️ Edit" butonuna tıklıyor

2. **URL Oluşuyor:**
   ```
   /actions?function=setSaleEnabled&prefill=false
   ```

3. **Actions Sayfası Açılıyor:**
   - `useSearchParams` ile `function=setSaleEnabled` okunuyor
   - `FUNCTION_DEFINITIONS`'dan fonksiyon bulunuyor
   - Kategori (`configuration`) açılıyor
   - `TransactionCard` expand ediliyor
   - `prefill=false` değeri input'a dolduruluyor
   - Smooth scroll ile fonksiyona kaydırılıyor
   - Geçici highlight gösteriliyor

4. **Kullanıcı İşlemi Tamamlıyor:**
   - Değeri değiştiriyor (ör: `true`)
   - Execute butonuna tıklıyor
   - Transaction gönderiliyor

5. **Sonuç:**
   - Dashboard'a geri dönüyor
   - Yeni değeri görüyor (`true`)

## ✅ Sonuç ve Öneri

**Bu yaklaşım çok mantıklı çünkü:**

1. ✅ **Minimal değişiklik**: Mevcut yapıyı bozmadan eklenebilir
2. ✅ **Basit implementasyon**: URL query params + prop passing
3. ✅ **Deep linking**: URL paylaşılabilir, bookmark yapılabilir
4. ✅ **Browser history**: Geri/ileri butonları çalışır
5. ✅ **Pre-fill desteği**: Mevcut değerleri otomatik doldurma

**Başlangıç için:**
- Basit fonksiyonlarla başla (`setSaleEnabled`, `setMaxPerWallet`)
- Sonra çoklu parametreli fonksiyonları ekle (`setSalePrices`)
- En son kritik işlemleri ekle (`setPaymentToken`, `setDueDate`)

**Risk**: Düşük - Mevcut yapıyı bozmadan eklenebilir, geriye dönük uyumlu.
