# Faz 1 İyileştirme Planı - Problem Tanımları ve Çözüm Önerileri

**Tarih:** 3 Şubat 2026  
**Versiyon:** 1.0  
**Durum:** Planlama Aşaması - Kod Değişikliği Yapılmadı

---

## 📋 İçindekiler

1. [Genel Bakış](#genel-bakış)
2. [Problem 1: Performance - Çoklu RPC Çağrıları](#problem-1-performance---çoklu-rpc-çağrıları)
3. [Problem 2: Error Handling - Yetersiz Hata Yönetimi](#problem-2-error-handling---yetersiz-hata-yönetimi)
4. [Problem 3: State Management - Dağınık State Yönetimi](#problem-3-state-management---dağınık-state-yönetimi)
5. [Problem 4: Eksik Özellikler](#problem-4-eksik-özellikler)
6. [Uygulama Öncelikleri](#uygulama-öncelikleri)
7. [Teknik Detaylar](#teknik-detaylar)

---

## 🎯 Genel Bakış

### Mevcut Durum

Faz 1 (MVP-1) başarıyla tamamlanmış ve dashboard sayfası (`/dashboard`) tüm kritik kontrat state'lerini okumakta ve görüntülemektedir. Ancak, performans, hata yönetimi ve kullanıcı deneyimi açısından iyileştirme gereken alanlar tespit edilmiştir.

### İyileştirme Hedefleri

1. **Performance:** RPC çağrı sayısını minimize etmek ve yanıt sürelerini azaltmak
2. **Reliability:** Hata durumlarında kullanıcıya net bilgi vermek ve otomatik retry sağlamak
3. **User Experience:** Daha akıcı ve responsive bir arayüz sunmak
4. **Maintainability:** Kod organizasyonunu iyileştirmek ve tekrar kullanılabilir yapılar oluşturmak

---

## 🔴 Problem 1: Performance - Çoklu RPC Çağrıları

### Problem Tanımı

**Mevcut Durum:**
- Dashboard sayfasında **20+ adet** ayrı `useReadContract` hook'u kullanılıyor
- Her hook ayrı bir RPC çağrısı yapıyor
- Sayfa yüklendiğinde 20+ paralel HTTP isteği oluşuyor
- RPC rate limiting riski var
- Yavaş ağlarda kullanıcı deneyimi kötüleşiyor

**Kod Örneği (Mevcut):**
```typescript
// Her biri ayrı RPC çağrısı yapıyor
const saleEnabled = useReadContract({ contract: artsense, method: "saleEnabled", params: [] });
const paused = useReadContract({ contract: artsense, method: "paused", params: [] });
const dueDate = useReadContract({ contract: artsense, method: "dueDate", params: [] });
const publicMinted = useReadContract({ contract: artsense, method: "publicMinted", params: [] });
const reservedMinted = useReadContract({ contract: artsense, method: "reservedMinted", params: [] });
// ... 15+ tane daha
```

**Etki:**
- ⚠️ Sayfa yükleme süresi: ~2-5 saniye (yavaş ağlarda daha fazla)
- ⚠️ RPC provider maliyeti artıyor
- ⚠️ Rate limiting riski
- ⚠️ Kullanıcı deneyimi: Tüm kartlar yavaş yavaş yükleniyor

### Çözüm Önerileri

#### Çözüm 1A: Multicall Kullanımı (Önerilen)

**Açıklama:**
Ethereum'da `multicall` pattern'i, birden fazla view fonksiyonunu tek bir RPC çağrısında birleştirmeye olanak sağlar. thirdweb SDK bu özelliği destekler.

**Avantajlar:**
- ✅ Tek bir RPC çağrısı ile tüm state'leri okuma
- ✅ %80-90 performans iyileştirmesi
- ✅ Rate limiting riskini minimize etme
- ✅ thirdweb SDK ile native destek

**Uygulama Yaklaşımı:**

```typescript
// Örnek: Custom hook ile batch reading
function useContractStates() {
  const client = getClient();
  const artsense = getArtSenseV2Contract({...});
  
  // Multicall ile tüm state'leri tek seferde oku
  const { data, isLoading, error } = useReadContract({
    contract: artsense,
    method: "multicall", // veya thirdweb'in batch reading API'si
    params: [
      // Tüm method çağrılarını array olarak gönder
      ["saleEnabled()", "paused()", "dueDate()", "totalSupply()", ...]
    ]
  });
  
  // Parse edilmiş sonuçları döndür
  return {
    saleEnabled: data?.[0],
    paused: data?.[1],
    dueDate: data?.[2],
    // ...
    isLoading,
    error
  };
}
```

**Alternatif Yaklaşım - thirdweb Batch API:**

```typescript
import { readContract } from "thirdweb";
import { getContract } from "thirdweb";

// Batch reading helper function
async function readContractStates(contract: Contract) {
  const calls = [
    { method: "saleEnabled", params: [] },
    { method: "paused", params: [] },
    { method: "dueDate", params: [] },
    // ... tüm methodlar
  ];
  
  // thirdweb'in batch reading özelliği varsa kullan
  // veya Promise.all ile paralel çağrılar (yine de multicall daha iyi)
  return Promise.all(
    calls.map(call => readContract({ contract, ...call }))
  );
}
```

**Dikkat Edilmesi Gerekenler:**
- thirdweb SDK'nın multicall desteğini kontrol etmek gerekiyor
- Eğer native multicall yoksa, custom multicall contract deploy edilebilir
- ERC20 token bilgileri için ayrı bir batch call gerekebilir (farklı contract)

#### Çözüm 1B: Custom Multicall Contract (Alternatif)

**Açıklama:**
Eğer thirdweb multicall desteği yoksa, standart `Multicall3` contract'ını kullanabiliriz.

**Uygulama:**

```typescript
import { getContract } from "thirdweb";
import { MULTICALL3_ADDRESS } from "@fragmented-art/contracts";

// Multicall3 contract wrapper
const multicall = getContract({
  client,
  address: MULTICALL3_ADDRESS,
  abi: MULTICALL3_ABI
});

// Batch call helper
async function batchReadContractStates(artsenseAddress: string, calls: Array<{method: string, params: any[]}>) {
  const multicallCalls = calls.map(call => ({
    target: artsenseAddress,
    callData: encodeFunctionData({ abi: ARTSENSE_ABI, functionName: call.method, args: call.params })
  }));
  
  const result = await readContract({
    contract: multicall,
    method: "aggregate",
    params: [multicallCalls]
  });
  
  // Decode results
  return calls.map((call, i) => 
    decodeFunctionResult({ abi: ARTSENSE_ABI, functionName: call.method, data: result.returnData[i] })
  );
}
```

**Avantajlar:**
- ✅ Standart Ethereum pattern'i
- ✅ Herhangi bir RPC provider ile çalışır
- ✅ Çok esnek

**Dezavantajlar:**
- ⚠️ Ekstra contract dependency
- ⚠️ Daha fazla kod yazımı gerekiyor

#### Çözüm 1C: Backend API ile Batch Reading (Uzun Vadeli)

**Açıklama:**
Worker servisinde bir endpoint oluşturup, tüm state'leri backend'de okumak ve frontend'e JSON olarak döndürmek.

**Uygulama:**

```typescript
// Worker: GET /api/contract/states
app.get('/api/contract/states', async (req, res) => {
  const states = await readAllContractStates();
  res.json(states);
});

// Frontend: Custom hook
function useContractStates() {
  return useQuery({
    queryKey: ['contract', 'states'],
    queryFn: () => fetch('/api/contract/states').then(r => r.json()),
    staleTime: 10000, // 10 saniye cache
    refetchInterval: 30000 // 30 saniyede bir refresh
  });
}
```

**Avantajlar:**
- ✅ Frontend'den RPC çağrısı yok (daha hızlı)
- ✅ Caching kolaylaşır
- ✅ Rate limiting backend'de kontrol edilir

**Dezavantajlar:**
- ⚠️ Backend dependency
- ⚠️ Real-time olmayabilir (polling gerekir)

### Önerilen Çözüm: Çözüm 1A (Multicall)

**Gerekçe:**
- En hızlı implementasyon
- thirdweb SDK ile native entegrasyon
- Frontend'de minimal değişiklik
- En iyi performans kazancı

---

## 🔴 Problem 2: Error Handling - Yetersiz Hata Yönetimi

### Problem Tanımı

**Mevcut Durum:**
- RPC hatalarında kullanıcıya net mesaj gösterilmiyor
- Retry mekanizması yok
- Network hatalarında sayfa boş kalıyor veya loading state'inde takılıyor
- Hangi state'in başarısız olduğu belli değil

**Kod Örneği (Mevcut):**
```typescript
const saleEnabled = useReadContract({
  contract: artsense,
  method: "saleEnabled",
  params: [],
});
// Error durumunda sadece saleEnabled.error var ama UI'da gösterilmiyor
```

**Etki:**
- ⚠️ Kullanıcı hata durumunu anlayamıyor
- ⚠️ Geçici network hatalarında sayfa yenilenmesi gerekiyor
- ⚠️ Debug zorlaşıyor

### Çözüm Önerileri

#### Çözüm 2A: Global Error Boundary + Retry Mekanizması

**Açıklama:**
React Error Boundary ile global hata yakalama ve otomatik retry mekanizması eklemek.

**Uygulama:**

```typescript
// components/ContractErrorBoundary.tsx
'use client';

import { Component, ReactNode } from 'react';

interface Props {
  children: ReactNode;
  onRetry?: () => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ContractErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: any) {
    console.error('Contract read error:', error, errorInfo);
    // Sentry veya başka bir logging servisine gönder
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-2xl border border-red-500 bg-red-50 p-6 dark:bg-red-950/30">
          <h2 className="text-lg font-semibold text-red-800 dark:text-red-200">
            Contract Read Error
          </h2>
          <p className="mt-2 text-sm text-red-700 dark:text-red-300">
            {this.state.error?.message || 'Failed to read contract state'}
          </p>
          <button
            onClick={() => {
              this.setState({ hasError: false, error: null });
              this.props.onRetry?.();
            }}
            className="mt-4 rounded-lg bg-red-600 px-4 py-2 text-white hover:bg-red-700"
          >
            Retry
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
```

#### Çözüm 2B: React Query ile Retry ve Error Handling

**Açıklama:**
React Query (TanStack Query) kullanarak otomatik retry, error handling ve caching eklemek.

**Uygulama:**

```typescript
// lib/hooks/useContractState.ts
import { useQuery } from '@tanstack/react-query';
import { readContract } from 'thirdweb';

function useContractState<T>(
  key: string,
  readFn: () => Promise<T>,
  options?: {
    retry?: number;
    retryDelay?: number;
    staleTime?: number;
  }
) {
  return useQuery({
    queryKey: ['contract', key],
    queryFn: readFn,
    retry: options?.retry ?? 3,
    retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30000), // Exponential backoff
    staleTime: options?.staleTime ?? 10000,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    onError: (error) => {
      console.error(`Contract state read error for ${key}:`, error);
      // Sentry'ye gönder
    }
  });
}

// Kullanım:
function useSaleEnabled() {
  const artsense = getArtSenseV2Contract({...});
  
  return useContractState(
    'saleEnabled',
    () => readContract({ contract: artsense, method: 'saleEnabled', params: [] }),
    { retry: 3, staleTime: 10000 }
  );
}
```

**Avantajlar:**
- ✅ Otomatik retry (exponential backoff)
- ✅ Error state yönetimi
- ✅ Loading state yönetimi
- ✅ Caching desteği
- ✅ Window focus'da otomatik refetch

#### Çözüm 2C: Per-State Error Display

**Açıklama:**
Her StatCard component'inde error durumunu göstermek.

**Uygulama:**

```typescript
// components/StatCard.tsx (güncellenmiş)
interface StatCardProps {
  title: string;
  value: React.ReactNode;
  loading?: boolean;
  error?: Error | null;
  onRetry?: () => void;
  // ...
}

export function StatCard({ title, value, loading, error, onRetry, ...props }: StatCardProps) {
  if (error) {
    return (
      <div className="rounded-2xl border border-red-300 bg-red-50 p-6 dark:bg-red-950/20">
        <h3 className="text-sm font-medium text-red-800 dark:text-red-200">{title}</h3>
        <p className="mt-2 text-xs text-red-600 dark:text-red-400">
          Error: {error.message}
        </p>
        {onRetry && (
          <button
            onClick={onRetry}
            className="mt-2 text-xs text-red-700 underline dark:text-red-300"
          >
            Retry
          </button>
        )}
      </div>
    );
  }
  
  // Normal render...
}
```

### Önerilen Çözüm: Çözüm 2B (React Query) + Çözüm 2C (Per-State Error)

**Gerekçe:**
- En kapsamlı çözüm
- Otomatik retry ve caching
- Kullanıcıya net error mesajları
- Maintainable kod yapısı

---

## 🔴 Problem 3: State Management - Dağınık State Yönetimi

### Problem Tanımı

**Mevcut Durum:**
- Her component kendi hook'unu çağırıyor
- Global state yok
- State synchronization sorunları olabilir
- Aynı state birden fazla yerde okunuyorsa duplicate RPC çağrıları yapılıyor

**Kod Örneği (Mevcut):**
```typescript
// page.tsx içinde 20+ ayrı hook
const saleEnabled = useReadContract({...});
const paused = useReadContract({...});
// ...

// Başka bir component'te aynı state tekrar okunuyor
const saleEnabled2 = useReadContract({...}); // Duplicate call!
```

**Etki:**
- ⚠️ Duplicate RPC çağrıları
- ⚠️ State inconsistency riski
- ⚠️ Kod tekrarı
- ⚠️ Maintainability sorunları

### Çözüm Önerileri

#### Çözüm 3A: Custom Hook ile Centralized State Management

**Açıklama:**
Tüm contract state'lerini tek bir custom hook'ta toplamak ve React Query ile cache'lemek.

**Uygulama:**

```typescript
// lib/hooks/useContractStates.ts
import { useQuery } from '@tanstack/react-query';
import { getArtSenseV2Contract, getErc20Contract } from '@fragmented-art/contracts';
import { getClient, getAlchemyApiKey, getContractAddress } from '@/lib/web3';
import { readContract } from 'thirdweb';

interface ContractStates {
  // Basic states
  saleEnabled: boolean;
  paused: boolean;
  dueDate: bigint;
  
  // Supply states
  publicMinted: bigint;
  reservedMinted: bigint;
  totalSupply: bigint;
  MAX_SUPPLY: bigint;
  PUBLIC_SUPPLY: bigint;
  RESERVE_SUPPLY: bigint;
  
  // Price states
  preSalePrice: bigint;
  openSalePrice: bigint;
  preSaleQuantity: bigint;
  openSaleQuantity: bigint;
  
  // Other states
  maxPerWallet: bigint;
  refundFeeBps: bigint;
  auctionProceedsPerToken: bigint;
  paymentToken: `0x${string}`;
  inventorySize: bigint;
  
  // ERC20 states
  tokenSymbol?: string;
  tokenDecimals?: number;
  treasuryBalance?: bigint;
}

export function useContractStates() {
  const client = getClient();
  const alchemyKey = getAlchemyApiKey();
  const contractAddress = getContractAddress();
  
  const artsense = getArtSenseV2Contract({
    client,
    alchemyApiKey: alchemyKey,
    address: contractAddress,
  });

  return useQuery({
    queryKey: ['contract', 'states', contractAddress],
    queryFn: async (): Promise<ContractStates> => {
      // Multicall ile tüm state'leri oku
      const [
        saleEnabled,
        paused,
        dueDate,
        publicMinted,
        reservedMinted,
        totalSupply,
        MAX_SUPPLY,
        PUBLIC_SUPPLY,
        RESERVE_SUPPLY,
        preSalePrice,
        openSalePrice,
        preSaleQuantity,
        openSaleQuantity,
        maxPerWallet,
        refundFeeBps,
        auctionProceedsPerToken,
        paymentToken,
        inventorySize,
      ] = await batchReadContractStates(artsense, [
        { method: 'saleEnabled', params: [] },
        { method: 'paused', params: [] },
        { method: 'dueDate', params: [] },
        // ... tüm methodlar
      ]);

      // ERC20 bilgilerini oku
      const paymentTokenAddr = paymentToken as `0x${string}`;
      let tokenSymbol: string | undefined;
      let tokenDecimals: number | undefined;
      let treasuryBalance: bigint | undefined;

      if (paymentTokenAddr) {
        const erc20 = getErc20Contract({
          client,
          alchemyApiKey: alchemyKey,
          token: paymentTokenAddr,
        });

        [tokenSymbol, tokenDecimals, treasuryBalance] = await Promise.all([
          readContract({ contract: erc20, method: 'symbol', params: [] }),
          readContract({ contract: erc20, method: 'decimals', params: [] }),
          readContract({ contract: erc20, method: 'balanceOf', params: [artsense.address] }),
        ]);
      }

      return {
        saleEnabled: saleEnabled as boolean,
        paused: paused as boolean,
        dueDate: dueDate as bigint,
        // ... tüm state'ler
        tokenSymbol: tokenSymbol as string | undefined,
        tokenDecimals: tokenDecimals as number | undefined,
        treasuryBalance: treasuryBalance as bigint | undefined,
      };
    },
    staleTime: 10000, // 10 saniye cache
    refetchInterval: 30000, // 30 saniyede bir otomatik refresh
    retry: 3,
    retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30000),
  });
}

// Kullanım:
function DashboardPage() {
  const { data: states, isLoading, error } = useContractStates();
  
  if (isLoading) return <SkeletonGrid />;
  if (error) return <ErrorDisplay error={error} />;
  
  return (
    <div>
      <StatCard title="Sale Enabled" value={formatBool(states?.saleEnabled)} />
      {/* ... */}
    </div>
  );
}
```

**Avantajlar:**
- ✅ Tek bir hook ile tüm state'ler
- ✅ Otomatik caching (React Query)
- ✅ Duplicate call'lar önlenir
- ✅ State consistency garantisi
- ✅ Auto-refresh desteği

#### Çözüm 3B: Context API ile Global State (Alternatif)

**Açıklama:**
React Context API ile global state management.

**Uygulama:**

```typescript
// contexts/ContractStateContext.tsx
'use client';

import { createContext, useContext, ReactNode } from 'react';
import { useContractStates } from '@/lib/hooks/useContractStates';

interface ContractStateContextType {
  states: ContractStates | undefined;
  isLoading: boolean;
  error: Error | null;
  refetch: () => void;
}

const ContractStateContext = createContext<ContractStateContextType | undefined>(undefined);

export function ContractStateProvider({ children }: { children: ReactNode }) {
  const { data: states, isLoading, error, refetch } = useContractStates();
  
  return (
    <ContractStateContext.Provider value={{ states, isLoading, error, refetch }}>
      {children}
    </ContractStateContext.Provider>
  );
}

export function useContractStateContext() {
  const context = useContext(ContractStateContext);
  if (!context) {
    throw new Error('useContractStateContext must be used within ContractStateProvider');
  }
  return context;
}
```

**Avantajlar:**
- ✅ Global erişim
- ✅ Provider pattern (React best practice)

**Dezavantajlar:**
- ⚠️ React Query zaten global cache sağlıyor
- ⚠️ Ekstra abstraction layer

### Önerilen Çözüm: Çözüm 3A (Custom Hook + React Query)

**Gerekçe:**
- React Query zaten global cache sağlıyor
- Daha az kod, daha fazla özellik
- Standart pattern (React Query)

---

## 🔴 Problem 4: Eksik Özellikler

### Problem 4.1: Auto-Refresh Mekanizması Yok

**Problem:**
- Sayfa yüklendikten sonra state'ler güncellenmiyor
- Kullanıcı manuel refresh yapmak zorunda
- Real-time data görüntüleme yok

**Çözüm:**
React Query'nin `refetchInterval` özelliğini kullanmak (Çözüm 3A'da zaten var).

```typescript
refetchInterval: 30000, // 30 saniyede bir otomatik refresh
```

**Ek Özellik:**
Kullanıcıya refresh butonu eklemek:

```typescript
function DashboardPage() {
  const { data, isLoading, refetch, isRefetching } = useContractStates();
  
  return (
    <div>
      <button onClick={() => refetch()} disabled={isRefetching}>
        {isRefetching ? 'Refreshing...' : 'Refresh'}
      </button>
      {/* ... */}
    </div>
  );
}
```

### Problem 4.2: Historical Data Görüntüleme Yok

**Problem:**
- State değişikliklerinin geçmişi görüntülenemiyor
- Trend analizi yok
- Grafikler yok

**Çözüm:**

**Adım 1: Database Schema Genişletme**

```prisma
// packages/db/prisma/schema.prisma
model ContractStateSnapshot {
  id        String   @id @default(cuid())
  blockNumber BigInt
  blockTimestamp BigInt
  contractAddress String
  
  // State values (JSON veya ayrı kolonlar)
  saleEnabled Boolean
  paused Boolean
  dueDate BigInt
  totalSupply BigInt
  // ... diğer state'ler
  
  createdAt DateTime @default(now())
  
  @@index([contractAddress, blockNumber])
  @@index([blockTimestamp])
}
```

**Adım 2: Snapshot Kaydetme**

```typescript
// Worker: Periodic snapshot job
async function saveContractStateSnapshot() {
  const states = await readAllContractStates();
  const currentBlock = await getCurrentBlock();
  
  await prisma.contractStateSnapshot.create({
    data: {
      blockNumber: currentBlock.number,
      blockTimestamp: currentBlock.timestamp,
      contractAddress: CONTRACT_ADDRESS,
      ...states
    }
  });
}

// Her 5 dakikada bir çalıştır
setInterval(saveContractStateSnapshot, 5 * 60 * 1000);
```

**Adım 3: Frontend'de Görüntüleme**

```typescript
// GET /api/contract/states/history?from=...&to=...
function useContractStateHistory(from: Date, to: Date) {
  return useQuery({
    queryKey: ['contract', 'states', 'history', from, to],
    queryFn: () => fetch(`/api/contract/states/history?from=${from}&to=${to}`).then(r => r.json())
  });
}

// Chart component (recharts veya başka bir library)
function SupplyChart() {
  const { data } = useContractStateHistory(startDate, endDate);
  
  return (
    <LineChart data={data}>
      <Line dataKey="totalSupply" />
    </LineChart>
  );
}
```

### Problem 4.3: Export Functionality Yok

**Problem:**
- Dashboard verilerini CSV/JSON olarak export edemiyoruz
- Raporlama zor

**Çözüm:**

```typescript
// lib/utils/export.ts
export function exportContractStatesToCSV(states: ContractStates) {
  const rows = [
    ['Field', 'Value'],
    ['Sale Enabled', states.saleEnabled.toString()],
    ['Paused', states.paused.toString()],
    ['Total Supply', states.totalSupply.toString()],
    // ...
  ];
  
  const csv = rows.map(row => row.join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  
  const a = document.createElement('a');
  a.href = url;
  a.download = `contract-states-${new Date().toISOString()}.csv`;
  a.click();
}

// Component'te kullanım
<button onClick={() => exportContractStatesToCSV(states)}>
  Export CSV
</button>
```

---

## 📊 Uygulama Öncelikleri

### Faz 1A: Kritik İyileştirmeler (Hemen)

1. **Multicall Implementation** (Problem 1)
   - Süre: 2-3 saat
   - Etki: Yüksek (Performance)
   - Zorluk: Orta

2. **React Query Entegrasyonu** (Problem 2, 3)
   - Süre: 3-4 saat
   - Etki: Yüksek (Error handling + Caching)
   - Zorluk: Orta

3. **Error Display** (Problem 2)
   - Süre: 1-2 saat
   - Etki: Orta (UX)
   - Zorluk: Düşük

### Faz 1B: Önemli İyileştirmeler (Kısa Vadeli)

4. **Auto-Refresh** (Problem 4.1)
   - Süre: 1 saat
   - Etki: Orta (UX)
   - Zorluk: Düşük (React Query ile zaten var)

5. **Refresh Button** (Problem 4.1)
   - Süre: 30 dakika
   - Etki: Düşük (UX)
   - Zorluk: Düşük

### Faz 1C: İsteğe Bağlı Özellikler (Orta Vadeli)

6. **Historical Data** (Problem 4.2)
   - Süre: 1-2 gün
   - Etki: Orta (Analytics)
   - Zorluk: Yüksek

7. **Export Functionality** (Problem 4.3)
   - Süre: 2-3 saat
   - Etki: Düşük (Raporlama)
   - Zorluk: Düşük

---

## 🔧 Teknik Detaylar

### Gerekli Paketler

```json
{
  "dependencies": {
    "@tanstack/react-query": "^5.0.0", // React Query
    "recharts": "^2.10.0" // Charts (historical data için, opsiyonel)
  }
}
```

### Dosya Yapısı

```
apps/dashboard/
├── lib/
│   ├── hooks/
│   │   ├── useContractStates.ts      # Ana hook (multicall + React Query)
│   │   └── useContractState.ts        # Generic hook helper
│   ├── utils/
│   │   ├── multicall.ts              # Multicall helper functions
│   │   └── export.ts                  # Export utilities
│   └── web3.ts                        # Mevcut (değişmeyecek)
├── components/
│   ├── ContractErrorBoundary.tsx     # Error boundary (yeni)
│   ├── StatCard.tsx                  # Güncellenecek (error display)
│   └── RefreshButton.tsx             # Yeni (opsiyonel)
└── app/
    └── dashboard/
        └── page.tsx                   # Güncellenecek (yeni hook kullanımı)
```

### Migration Stratejisi

1. **Adım 1:** React Query kurulumu ve provider ekleme
2. **Adım 2:** Multicall helper functions yazma
3. **Adım 3:** `useContractStates` hook'unu oluşturma
4. **Adım 4:** Dashboard page'i yeni hook ile güncelleme
5. **Adım 5:** Error handling ekleme
6. **Adım 6:** Test etme ve optimize etme

### Test Senaryoları

1. **Performance Test:**
   - Önce: 20+ RPC çağrısı, ~2-5 saniye yükleme
   - Sonra: 1-2 RPC çağrısı, ~0.5-1 saniye yükleme

2. **Error Handling Test:**
   - RPC hatalarında retry çalışıyor mu?
   - Error mesajları görüntüleniyor mu?
   - Network kesintisinde recovery var mı?

3. **Caching Test:**
   - Aynı state birden fazla component'te kullanıldığında duplicate call yok mu?
   - Cache süresi doğru çalışıyor mu?

---

## 📝 Sonuç

Bu doküman, Faz 1'deki iyileştirme gereken noktaları detaylı olarak analiz etmiş ve her problem için çözüm önerileri sunmuştur. Öncelikli olarak **Multicall** ve **React Query** entegrasyonu yapılması önerilmektedir çünkü:

1. En yüksek performans kazancı sağlar
2. Error handling ve caching sorunlarını çözer
3. Kod kalitesini artırır
4. Maintainability'yi iyileştirir

**Sonraki Adım:** Bu planı gözden geçirdikten sonra, kod implementasyonuna geçilebilir.

---

**Hazırlayan:** AI Assistant  
**Tarih:** 3 Şubat 2026  
**Versiyon:** 1.0
