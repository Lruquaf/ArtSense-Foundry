# Faz 4.3 – Safe Multisig Entegrasyonu Detaylı Plan
## ArtSenseV2 Admin Dashboard – Safe Multisig Implementation Dokümanı

**Tarih:** 12 Şubat 2026  
**Versiyon:** 1.0  
**Durum:** Planlama ve Tasarım Aşaması

---

## 📋 İçindekiler

1. [Genel Bakış](#genel-bakış)
2. [Mevcut Durum Analizi](#mevcut-durum-analizi)
3. [Safe Multisig Yapısı](#safe-multisig-yapısı)
4. [Hybrid Transaction Flow](#hybrid-transaction-flow)
5. [Fonksiyon Kategorizasyonu](#fonksiyon-kategorizasyonu)
6. [Teknik Mimari](#teknik-mimari)
7. [UI/UX Tasarımı](#uiux-tasarımı)
8. [Safe Transaction Service Entegrasyonu](#safe-transaction-service-entegrasyonu)
9. [State Management](#state-management)
10. [Güvenlik ve Validasyon](#güvenlik-ve-validasyon)
11. [Implementasyon Adımları](#implementasyon-adımları)
12. [Test Senaryoları](#test-senaryoları)

---

## 🎯 Genel Bakış

### Hedef

ArtSenseV2 Admin Dashboard'a **Safe Multisig** desteği ekleyerek, kritik operasyonların 2/3 imza ile yönetilmesini sağlamak. Sistem hem **EOA (Externally Owned Account)** hem de **Safe Multisig** modlarını destekleyecek şekilde tasarlanacak.

### Temel Prensipler

1. **Otomatik Mode Detection**: Bağlı wallet'a göre otomatik olarak Safe veya EOA modu seçilir (manuel mode selection yok)
2. **Fonksiyon Bazlı Yetkilendirme**: 
   - Bazı fonksiyonlar **Safe-only** (multisig zorunlu)
   - Diğerleri **Operator/Safe** (hem operator EOA hem Safe ile çalışabilir)
3. **Görsel Farklılaştırma**: Safe gerektiren fonksiyonlar yeşil çerçeve ile gösterilir
4. **Safe Transaction Service**: Off-chain signature collection için Safe Transaction Service kullanılacak
5. **Ayrı Wallet Sekmesi**: Safe multisig için tam bir wallet yönetim arayüzü (Safe cüzdan arayüzüne benzer)
6. **Real-time Sync**: Tüm signer'lar pending transaction'ları gerçek zamanlı görebilecek
7. **Backward Compatibility**: Mevcut EOA akışı bozulmayacak

### Safe Yapılandırması

- **Signer Sayısı**: 3
- **Threshold**: 2/3 (2 imza yeterli)
- **Network**: Sepolia (başlangıç)
- **Safe Address**: Deploy edilecek (henüz yok)

---

## 📊 Mevcut Durum Analizi

### Mevcut Transaction Builder Yapısı

**Dosya Yapısı:**
```
apps/dashboard/
├── lib/
│   ├── tx-builder/
│   │   ├── types.ts              # OwnerFunction, FunctionDefinition
│   │   ├── functions.ts          # FUNCTION_DEFINITIONS (19 fonksiyon)
│   │   ├── validation.ts         # Parametre validasyonu
│   │   ├── encoding.ts           # Calldata encoding
│   │   ├── gas.ts                # Gas estimation
│   │   └── send.ts               # EOA transaction gönderme
│   └── hooks/
│       ├── useTxBuilder.ts       # Ana transaction builder hook
│       ├── useTransactionCard.ts  # TransactionCard state yönetimi
│       ├── useGasEstimate.ts     # Gas estimation hook
│       ├── useTxHistory.ts       # Transaction history (localStorage)
│       └── useContractState.ts   # Kontrat state okuma
└── components/
    └── tx-builder/
        ├── TransactionCard.tsx   # Her fonksiyon için kart
        ├── ParameterInput.tsx    # Parametre input component'i
        └── TransactionHistoryWidget.tsx # Transaction history widget
```

**Mevcut Akış:**
1. Kullanıcı fonksiyon seçer ve parametreleri girer
2. Gas estimation yapılır
3. "Execute" butonuna tıklanır
4. MetaMask popup açılır, transaction imzalanır
5. Transaction blockchain'e gönderilir
6. Transaction history'ye eklenir (localStorage)

**Kontrat Durumu:**
- ArtSenseV2 kontratı şu an **Ownable** pattern kullanıyor
- Owner tek bir EOA address
- `transferOwnership` fonksiyonu mevcut (henüz kullanılmamış)
- Safe'e geçiş için `transferOwnership(newOwner: SafeAddress)` yeterli

---

## 🏛️ Safe Multisig Yapısı

### Safe Wallet Konfigürasyonu

```typescript
// apps/dashboard/lib/safe/config.ts

export const SAFE_CONFIG = {
  // Sepolia Safe Factory Address
  SAFE_FACTORY_ADDRESS: "0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2",
  
  // Safe Transaction Service URL
  TX_SERVICE_URL: "https://safe-transaction-sepolia.safe.global",
  
  // Safe Wallet Address (deploy edildikten sonra set edilecek)
  SAFE_ADDRESS: process.env.NEXT_PUBLIC_SAFE_ADDRESS as `0x${string}` | undefined,
  
  // Signer Configuration
  SIGNERS: [
    process.env.NEXT_PUBLIC_SAFE_SIGNER_1 as `0x${string}` | undefined,
    process.env.NEXT_PUBLIC_SAFE_SIGNER_2 as `0x${string}` | undefined,
    process.env.NEXT_PUBLIC_SAFE_SIGNER_3 as `0x${string}` | undefined,
  ].filter((s): s is `0x${string}` => s !== undefined),
  
  // Threshold
  THRESHOLD: 2, // 2/3
  
  // Chain
  CHAIN_ID: 11155111, // Sepolia
} as const;
```

### Safe Deploy Süreci

1. **Safe Wallet Oluşturma**
   - 3 signer address belirlenir
   - Safe Factory kullanılarak Safe wallet deploy edilir
   - Safe address kaydedilir

2. **Ownership Transfer**
   - Mevcut owner, `transferOwnership(SAFE_ADDRESS)` çağrısı yapar
   - ArtSenseV2 kontratının owner'ı Safe wallet olur
   - Artık Safe üzerinden owner fonksiyonları çağrılabilir

3. **Verification**
   - `owner()` fonksiyonu çağrılarak Safe address doğrulanır
   - Safe signer'ları kontrol edilir

---

## 🔄 Hybrid Transaction Flow

### Transaction Modları

```typescript
// apps/dashboard/lib/tx-builder/types.ts

export type TransactionMode = "eoa" | "safe";

export interface TransactionModeConfig {
  mode: TransactionMode;
  requiresSafe: boolean; // Bu fonksiyon Safe gerektiriyor mu?
  allowsEOA: boolean;   // Bu fonksiyon EOA ile çalışabilir mi?
}
```

### Mode Detection Logic

```typescript
// apps/dashboard/lib/tx-builder/mode-detection.ts

export function getTransactionMode(
  functionName: OwnerFunction,
  connectedAddress: string,
  safeAddress?: string
): TransactionMode {
  const functionDef = FUNCTION_DEFINITIONS[functionName];
  
  // Eğer fonksiyon Safe-only ise
  if (functionDef.requiresSafe) {
    // Connected address Safe address mi kontrol et
    if (safeAddress && connectedAddress.toLowerCase() === safeAddress.toLowerCase()) {
      return "safe";
    }
    // Safe address'e bağlı değilse hata
    throw new Error(`${functionName} requires Safe wallet connection`);
  }
  
  // Eğer fonksiyon hem EOA hem Safe destekliyorsa
  if (functionDef.allowsEOA && functionDef.allowsSafe) {
    // Connected address Safe ise Safe modu kullan
    if (safeAddress && connectedAddress.toLowerCase() === safeAddress.toLowerCase()) {
      return "safe";
    }
    // Aksi halde EOA modu
    return "eoa";
  }
  
  // Varsayılan: EOA
  return "eoa";
}
```

### EOA Transaction Flow (Mevcut)

```
User → Parameter Input → Gas Estimate → Execute → MetaMask Sign → Send → Success
```

### Safe Transaction Flow (Yeni)

```
User (Signer 1) → Parameter Input → Gas Estimate → Propose → Safe TX Service
                                                              ↓
User (Signer 2) → View Pending TX → Sign → Confirm → Safe TX Service
                                                              ↓
User (Signer 1/2/3) → View Executable TX → Execute → Blockchain → Success
```

---

## 📝 Fonksiyon Kategorizasyonu

### Safe-Only Fonksiyonlar (Yeşil Çerçeve)

Bu fonksiyonlar **sadece Safe multisig** ile çalışacak. UI'da **yeşil çerçeve** ile gösterilir:

```typescript
const SAFE_ONLY_FUNCTIONS: OwnerFunction[] = [
  "withdraw",           // Treasury çekimi - kritik finansal işlem
  "setPaymentToken",   // Payment token değişimi - kritik
  "setDueDate",        // Due date değişimi - kritik zamanlama
  "setAuctionProceeds", // Proceeds ayarlama - kritik finansal
  "pause",             // Emergency pause - kritik operasyonel
  "unpause",           // Emergency unpause - kritik operasyonel
];
```

**Gerekçe**: Bu fonksiyonlar finansal veya operasyonel olarak kritik. Multi-signature zorunlu.

**UI Gösterimi**: 
- TransactionCard'da yeşil border (`border-green-500`)
- "🔒 Requires Safe Multisig" badge'i
- Safe wallet bağlı değilse disabled state

### Operator/Safe Fonksiyonlar (Normal Çerçeve)

Bu fonksiyonlar **hem operator (EOA) hem Safe** ile çalışabilir:

```typescript
const OPERATOR_OR_SAFE_FUNCTIONS: OwnerFunction[] = [
  // NFT Operations
  "ownerMint",              // Hızlı mint işlemleri
  "purchaseForWeb2User",    // Web2 user purchase
  "refundForWeb2User",      // Refund işlemleri
  "payProceeds",            // Proceeds ödemeleri
  
  // Treasury
  "deposit",                // Treasury deposit
  
  // Configuration
  "setSaleEnabled",         // Sale enable/disable
  "setMaxPerWallet",        // Wallet limit ayarlama
  "setWalletLimitExcludedWallet", // Exclusion list
  "setSaleQuantities",      // Sale quantity ayarlama
  "setSalePrices",          // Sale price ayarlama
  "setRefundParams",        // Refund params ayarlama
  "setBaseContractURI",     // Contract URI güncelleme
  "setTokenURIs",           // Token URI güncelleme
];
```

**Gerekçe**: Bu fonksiyonlar operasyonel veya orta seviye kritiklikte. İhtiyaca göre operator (EOA) veya Safe kullanılabilir.

**UI Gösterimi**:
- Normal border (gri/mavi)
- Bağlı wallet'a göre otomatik mod seçimi:
  - EOA wallet → EOA modu
  - Safe wallet → Safe modu (opsiyonel, Safe ile de çalışabilir)

### FunctionDefinition Güncellemesi

```typescript
// apps/dashboard/lib/tx-builder/types.ts

export interface FunctionDefinition {
  name: OwnerFunction;
  category: FunctionCategory;
  description: string;
  params: FunctionParam[];
  requiresApproval?: boolean;
  readChecks?: string[];
  
  // Yeni alanlar
  requiresSafe: boolean;     // Safe multisig zorunlu mu? (true = Safe-only, false = Operator/Safe)
  // Not: requiresSafe=false ise hem operator (EOA) hem Safe ile çalışabilir
}
```

**Basitleştirilmiş Yaklaşım**: 
- `requiresSafe: true` → Sadece Safe ile çalışır (yeşil çerçeve)
- `requiresSafe: false` → Hem operator hem Safe ile çalışabilir (normal çerçeve)

---

## 🏗️ Teknik Mimari

### Yeni Dosya Yapısı

```
apps/dashboard/
├── app/
│   ├── actions/
│   │   └── page.tsx                    # Actions sayfası (mevcut)
│   └── wallet/
│       └── page.tsx                     # Wallet sekmesi (YENİ - Safe multisig arayüzü)
├── lib/
│   ├── safe/
│   │   ├── index.ts                    # Public exports
│   │   ├── config.ts                   # Safe configuration
│   │   ├── client.ts                   # Safe SDK client setup
│   │   ├── detection.ts                # Safe wallet detection
│   │   ├── proposal.ts                 # Transaction proposal logic
│   │   ├── signing.ts                   # Transaction signing logic
│   │   ├── execution.ts                # Transaction execution logic
│   │   └── service.ts                   # Safe Transaction Service wrapper
│   ├── tx-builder/
│   │   ├── mode-detection.ts           # Otomatik transaction mode detection (YENİ)
│   │   ├── safe-send.ts                # Safe transaction gönderme (YENİ)
│   │   └── ... (mevcut dosyalar)
│   └── hooks/
│       ├── useSafeWallet.ts            # Safe wallet detection hook (YENİ)
│       ├── useSafeProposals.ts          # Pending proposals hook (YENİ)
│       ├── useSafeTransaction.ts        # Safe transaction hook (YENİ)
│       └── ... (mevcut hook'lar)
└── components/
    ├── tx-builder/
    │   ├── TransactionCard.tsx          # Güncellenecek (yeşil çerçeve desteği)
    │   ├── SafeProposalCard.tsx         # Safe proposal card (YENİ)
    │   ├── SafeProposalList.tsx         # Pending proposals list (YENİ)
    │   └── ... (mevcut component'ler)
    └── wallet/
        ├── SafeWalletOverview.tsx       # Safe wallet overview (YENİ)
        ├── SafeTransactions.tsx          # Safe transaction listesi (YENİ)
        ├── SafeSettings.tsx              # Safe ayarları (YENİ)
        └── SafeOwners.tsx                # Safe owner'ları gösterimi (YENİ)
```

### Safe SDK Entegrasyonu

**Paketler:**
```json
{
  "dependencies": {
    "@safe-global/safe-core-sdk": "^3.0.0",
    "@safe-global/safe-ethers-lib": "^3.0.0",
    "@safe-global/api-kit": "^2.0.0"
  }
}
```

**Not**: Safe SDK v2/v3 kullanılacak. Thirdweb ile uyumluluk kontrol edilmeli.

### Safe Client Setup

```typescript
// apps/dashboard/lib/safe/client.ts

import Safe, { EthersAdapter } from '@safe-global/safe-core-sdk';
import { ethers } from 'ethers';
import { getClient } from '../web3';
import { SAFE_CONFIG } from './config';

export async function getSafeSDK(
  signer: ethers.Signer
): Promise<Safe> {
  if (!SAFE_CONFIG.SAFE_ADDRESS) {
    throw new Error('Safe address not configured');
  }

  const ethAdapter = new EthersAdapter({
    ethers,
    signerOrProvider: signer,
  });

  const safeSdk = await Safe.init({
    ethAdapter,
    safeAddress: SAFE_CONFIG.SAFE_ADDRESS,
  });

  return safeSdk;
}
```

### Safe Transaction Service Wrapper

```typescript
// apps/dashboard/lib/safe/service.ts

import SafeApiKit from '@safe-global/api-kit';
import { EthersAdapter } from '@safe-global/safe-core-sdk';
import { ethers } from 'ethers';
import { SAFE_CONFIG } from './config';

export function getSafeService(signer: ethers.Signer): SafeApiKit {
  const ethAdapter = new EthersAdapter({
    ethers,
    signerOrProvider: signer,
  });

  return new SafeApiKit({
    txServiceUrl: SAFE_CONFIG.TX_SERVICE_URL,
    ethAdapter,
  });
}
```

---

## 🎨 UI/UX Tasarımı

### Navigation Yapısı

```
┌─────────────────────────────────────────────────────────────────┐
│  Navigation Bar                                                 │
│  [Dashboard] [Actions] [Wallet] [Alerts] [Events]             │
└─────────────────────────────────────────────────────────────────┘
```

**Yeni Sekme**: "Wallet" - Safe multisig wallet yönetimi için

### Actions Sayfası Yapısı (Güncellenmiş)

```
┌─────────────────────────────────────────────────────────────────┐
│  Actions Page                                                  │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  ┌─────────────────────────────────────────────────────────┐ │
│  │ Safe Proposals (Pending) - Sadece Safe wallet bağlıysa   │ │
│  │ ──────────────────────────────────────────────────────── │ │
│  │                                                           │ │
│  │ ┌─────────────────────────────────────────────────────┐ │ │
│  │ │ withdraw(to: 0x..., amount: 1000000)                 │ │ │
│  │ │ Proposed by: 0x1234... (Signer 1)                    │ │ │
│  │ │ Signatures: 1/2                                       │ │ │
│  │ │ [Sign & Confirm] [View Details]                      │ │ │
│  │ └─────────────────────────────────────────────────────┘ │ │
│  └─────────────────────────────────────────────────────────┘ │
│                                                                 │
│  ┌─────────────────────────────────────────────────────────┐ │
│  │ Transaction Builder (by Category)                       │ │
│  │ ──────────────────────────────────────────────────────── │ │
│  │                                                           │ │
│  │ ┌─────────────────────────────────────────────────────┐ │ │
│  │ │ 🔒 withdraw (YEŞİL ÇERÇEVE)                         │ │ │
│  │ │ Requires Safe Multisig                               │ │ │
│  │ │ [Parametreler...]                                    │ │ │
│  │ │ [Propose Transaction] (Safe wallet gerekli)          │ │ │
│  │ └─────────────────────────────────────────────────────┘ │ │
│  │                                                           │ │
│  │ ┌─────────────────────────────────────────────────────┐ │ │
│  │ │ ownerMint (NORMAL ÇERÇEVE)                          │ │ │
│  │ │ [Parametreler...]                                    │ │ │
│  │ │ [Execute] (Operator veya Safe wallet)                │ │ │
│  │ └─────────────────────────────────────────────────────┘ │ │
│  │                                                           │ │
│  └─────────────────────────────────────────────────────────┘ │
│                                                                 │
│  ┌─────────────────────────────────────────────────────────┐ │
│  │ Transaction History                                      │ │
│  │ ──────────────────────────────────────────────────────── │ │
│  │ [Mevcut widget]                                          │ │
│  └─────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────┘
```

**Önemli Değişiklikler**:
- ❌ Mode selector kaldırıldı (otomatik algılama)
- ✅ Safe-only fonksiyonlar yeşil çerçeve ile gösterilir
- ✅ "🔒 Requires Safe Multisig" badge'i
- ✅ Safe proposals sadece Safe wallet bağlıysa gösterilir

### Safe Proposal Card Component

```typescript
// apps/dashboard/components/tx-builder/SafeProposalCard.tsx

interface SafeProposalCardProps {
  proposal: SafeProposal;
  currentSigner: string;
  onSign: () => void;
  onExecute: () => void;
}

export function SafeProposalCard({
  proposal,
  currentSigner,
  onSign,
  onExecute,
}: SafeProposalCardProps) {
  const isProposer = proposal.proposer.toLowerCase() === currentSigner.toLowerCase();
  const hasSigned = proposal.signatures.some(
    (sig) => sig.signer.toLowerCase() === currentSigner.toLowerCase()
  );
  const canExecute = proposal.signatures.length >= SAFE_CONFIG.THRESHOLD;
  const canSign = !hasSigned && !canExecute;

  return (
    <div className="border rounded-lg p-4">
      <div className="flex items-start justify-between mb-2">
        <div>
          <h3 className="font-semibold">{proposal.functionName}</h3>
          <p className="text-sm text-gray-600">{proposal.description}</p>
        </div>
        <span className={`px-2 py-1 rounded text-xs ${
          canExecute ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800'
        }`}>
          {proposal.signatures.length}/{SAFE_CONFIG.THRESHOLD} signatures
        </span>
      </div>

      {/* Parameters */}
      <div className="mb-3 text-sm">
        {Object.entries(proposal.params).map(([key, value]) => (
          <div key={key} className="flex gap-2">
            <span className="font-mono text-xs">{key}:</span>
            <span>{String(value)}</span>
          </div>
        ))}
      </div>

      {/* Signers */}
      <div className="mb-3">
        <p className="text-xs text-gray-500 mb-1">Signers:</p>
        <div className="flex gap-2">
          {SAFE_CONFIG.SIGNERS.map((signer) => {
            const hasSigned = proposal.signatures.some(
              (sig) => sig.signer.toLowerCase() === signer.toLowerCase()
            );
            return (
              <div
                key={signer}
                className={`px-2 py-1 rounded text-xs ${
                  hasSigned
                    ? 'bg-green-100 text-green-800'
                    : 'bg-gray-100 text-gray-600'
                }`}
              >
                {shortenAddress(signer)} {hasSigned && '✓'}
              </div>
            );
          })}
        </div>
      </div>

      {/* Actions */}
      <div className="flex gap-2">
        {canSign && (
          <button
            onClick={onSign}
            className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700"
          >
            Sign & Confirm
          </button>
        )}
        {canExecute && (
          <button
            onClick={onExecute}
            className="px-4 py-2 bg-green-600 text-white rounded hover:bg-green-700"
          >
            Execute Transaction
          </button>
        )}
        <button className="px-4 py-2 border rounded hover:bg-gray-50">
          View Details
        </button>
      </div>
    </div>
  );
}
```

### TransactionCard Güncellemesi (Yeşil Çerçeve)

```typescript
// apps/dashboard/components/tx-builder/TransactionCard.tsx

export function TransactionCard({ functionDef }: TransactionCardProps) {
  const requiresSafe = functionDef.requiresSafe;
  const { isSafeConnected } = useSafeWallet();
  
  return (
    <div
      className={`rounded-lg border-2 p-4 ${
        requiresSafe
          ? 'border-green-500 bg-green-50/50 dark:bg-green-950/20'
          : 'border-neutral-200 dark:border-neutral-800'
      }`}
    >
      {/* Header */}
      <div className="flex items-start justify-between mb-2">
        <div>
          <h3 className="font-semibold flex items-center gap-2">
            {functionDef.name}
            {requiresSafe && (
              <span className="px-2 py-0.5 bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200 rounded text-xs font-medium">
                🔒 Requires Safe Multisig
              </span>
            )}
          </h3>
          <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
            {functionDef.description}
          </p>
        </div>
      </div>

      {/* Parameters */}
      {/* ... mevcut parametre input'ları ... */}

      {/* Execute Button */}
      {requiresSafe && !isSafeConnected && (
        <div className="mt-2 p-2 bg-yellow-50 border border-yellow-200 rounded text-xs text-yellow-800 dark:bg-yellow-950/40 dark:border-yellow-800 dark:text-yellow-200">
          ⚠️ Safe wallet connection required to execute this transaction
        </div>
      )}

      {/* Execute/Propose Button */}
      <button
        onClick={handleExecute}
        disabled={
          !isValid ||
          isLoading ||
          (requiresSafe && !isSafeConnected)
        }
        className={`w-full mt-2 py-2 px-3 rounded-lg text-xs font-medium transition ${
          requiresSafe && isSafeConnected
            ? 'bg-green-600 hover:bg-green-700 text-white'
            : requiresSafe && !isSafeConnected
            ? 'bg-gray-300 text-gray-500 cursor-not-allowed'
            : isValid && !isLoading
            ? 'bg-blue-600 hover:bg-blue-700 text-white'
            : 'bg-gray-300 text-gray-500 cursor-not-allowed'
        }`}
      >
        {requiresSafe ? 'Propose Transaction' : 'Execute'}
      </button>
    </div>
  );
}
```

**Görsel Farklılaştırma**:
- Safe-only fonksiyonlar: `border-green-500`, `bg-green-50/50`
- Normal fonksiyonlar: `border-neutral-200`
- Badge: "🔒 Requires Safe Multisig"

---

## 🔄 Safe Transaction Service Entegrasyonu

### Transaction Proposal Flow

```typescript
// apps/dashboard/lib/safe/proposal.ts

import { SafeTransaction } from '@safe-global/safe-core-sdk-types';
import { getSafeSDK } from './client';
import { getSafeService } from './service';
import { encodeTransaction } from '../tx-builder/encoding';
import type { OwnerFunction } from '../tx-builder/types';

export async function proposeSafeTransaction(
  signer: ethers.Signer,
  functionName: OwnerFunction,
  params: Record<string, any>
): Promise<string> {
  // 1. Safe SDK ve Service'i al
  const safeSdk = await getSafeSDK(signer);
  const safeService = getSafeService(signer);

  // 2. Transaction calldata'sını encode et
  const calldata = encodeTransaction(functionName, Object.values(params));

  // 3. Safe transaction oluştur
  const safeTransaction = await safeSdk.createTransaction({
    safeTransactionData: {
      to: CONTRACT_ADDRESS,
      value: '0',
      data: calldata,
      operation: 0, // CALL
    },
  });

  // 4. Transaction hash'ini al
  const safeTxHash = await safeSdk.getTransactionHash(safeTransaction);

  // 5. İlk imzayı ekle (proposer)
  const signature = await safeSdk.signTransaction(safeTransaction);

  // 6. Transaction Service'e proposal olarak gönder
  await safeService.proposeTransaction({
    safeAddress: await safeSdk.getAddress(),
    safeTransactionData: safeTransaction.data,
    safeTxHash,
    senderAddress: await signer.getAddress(),
    senderSignature: signature.data,
  });

  return safeTxHash;
}
```

### Transaction Signing Flow

```typescript
// apps/dashboard/lib/safe/signing.ts

export async function signSafeTransaction(
  signer: ethers.Signer,
  safeTxHash: string
): Promise<void> {
  const safeSdk = await getSafeSDK(signer);
  const safeService = getSafeService(signer);

  // 1. Pending transaction'ı al
  const pendingTx = await safeService.getTransaction(safeTxHash);

  if (!pendingTx) {
    throw new Error('Transaction not found');
  }

  // 2. Safe transaction objesi oluştur
  const safeTransaction = await safeSdk.createTransaction({
    safeTransactionData: pendingTx,
  });

  // 3. İmzala
  const signature = await safeSdk.signTransaction(safeTransaction);

  // 4. İmzayı Transaction Service'e gönder (confirm)
  await safeService.confirmTransaction(
    safeTxHash,
    signature.data
  );
}
```

### Transaction Execution Flow

```typescript
// apps/dashboard/lib/safe/execution.ts

export async function executeSafeTransaction(
  signer: ethers.Signer,
  safeTxHash: string
): Promise<string> {
  const safeSdk = await getSafeSDK(signer);
  const safeService = getSafeService(signer);

  // 1. Transaction'ı al
  const pendingTx = await safeService.getTransaction(safeTxHash);

  if (!pendingTx) {
    throw new Error('Transaction not found');
  }

  // 2. Threshold kontrolü
  if (pendingTx.confirmations.length < SAFE_CONFIG.THRESHOLD) {
    throw new Error(`Not enough signatures. Need ${SAFE_CONFIG.THRESHOLD}, have ${pendingTx.confirmations.length}`);
  }

  // 3. Safe transaction objesi oluştur
  const safeTransaction = await safeSdk.createTransaction({
    safeTransactionData: pendingTx,
  });

  // 4. Execute et
  const txResponse = await safeSdk.executeTransaction(safeTransaction);

  // 5. Transaction hash'ini döndür
  return txResponse.hash;
}
```

### Pending Transactions Fetching

```typescript
// apps/dashboard/lib/hooks/useSafeProposals.ts

import { useEffect, useState } from 'react';
import { useActiveAccount } from 'thirdweb/react';
import { getSafeService } from '../safe/service';
import { SAFE_CONFIG } from '../safe/config';

interface SafeProposal {
  safeTxHash: string;
  functionName: OwnerFunction;
  params: Record<string, any>;
  proposer: string;
  signatures: Array<{
    signer: string;
    signature: string;
  }>;
  canExecute: boolean;
  timestamp: number;
}

export function useSafeProposals() {
  const account = useActiveAccount();
  const [proposals, setProposals] = useState<SafeProposal[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!account || !SAFE_CONFIG.SAFE_ADDRESS) {
      setProposals([]);
      return;
    }

    const fetchProposals = async () => {
      setIsLoading(true);
      try {
        const safeService = getSafeService(/* signer */);
        const pendingTxs = await safeService.getPendingTransactions(SAFE_CONFIG.SAFE_ADDRESS);

        // Parse ve format et
        const formattedProposals = pendingTxs.results.map((tx) => ({
          safeTxHash: tx.safeTxHash,
          functionName: parseFunctionName(tx.data), // Calldata'dan parse et
          params: parseParams(tx.data), // Calldata'dan parse et
          proposer: tx.safe,
          signatures: tx.confirmations.map((c) => ({
            signer: c.owner,
            signature: c.signature,
          })),
          canExecute: tx.confirmations.length >= SAFE_CONFIG.THRESHOLD,
          timestamp: parseInt(tx.submissionDate),
        }));

        setProposals(formattedProposals);
      } catch (error) {
        console.error('Failed to fetch Safe proposals:', error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchProposals();
    const interval = setInterval(fetchProposals, 10000); // Her 10 saniyede bir refresh

    return () => clearInterval(interval);
  }, [account?.address]);

  return { proposals, isLoading };
}
```

---

## 💾 State Management

### Safe Proposal State

```typescript
// apps/dashboard/lib/tx-builder/safe-state.ts

interface SafeProposalState {
  proposals: SafeProposal[];
  isLoading: boolean;
  error: string | null;
  
  // Actions
  refreshProposals: () => Promise<void>;
  addProposal: (proposal: SafeProposal) => void;
  updateProposal: (safeTxHash: string, updates: Partial<SafeProposal>) => void;
  removeProposal: (safeTxHash: string) => void;
}
```

### Transaction History Güncellemesi

```typescript
// apps/dashboard/lib/tx-builder/types.ts

export interface TransactionHistoryItem {
  id: string;
  functionName: OwnerFunction;
  hash: string;
  status: TxStatus;
  timestamp: number;
  params?: Record<string, any>;
  
  // Yeni alanlar
  mode?: TransactionMode;           // 'eoa' | 'safe'
  safeTxHash?: string;              // Safe transaction hash (eğer Safe moduysa)
  proposer?: string;                // Safe proposal proposer
  signatures?: Array<{              // Safe signatures
    signer: string;
    signature: string;
  }>;
}
```

### LocalStorage Yapısı

```typescript
// Safe proposal'lar localStorage'da saklanabilir (opsiyonel)
// Ancak ana kaynak Safe Transaction Service olmalı

const STORAGE_KEYS = {
  SAFE_PROPOSALS: 'safe_proposals',
  SAFE_ADDRESS: 'safe_address',
  TRANSACTION_MODE: 'transaction_mode', // 'eoa' | 'safe'
};
```

---

## 🔒 Güvenlik ve Validasyon

### Safe Wallet Detection

```typescript
// apps/dashboard/lib/safe/detection.ts

export async function isSafeWallet(address: string): Promise<boolean> {
  // Safe proxy contract'ını kontrol et
  // Safe Factory'dan deploy edilmiş mi?
  // Bu implementasyon Safe SDK'dan gelecek
  return false; // Placeholder
}

export async function getSafeAddress(connectedAddress: string): Promise<string | null> {
  // Connected address bir Safe wallet mı?
  // Eğer öyleyse Safe address'i döndür
  // Aksi halde null
  return null; // Placeholder
}
```

### Signer Validation

```typescript
// apps/dashboard/lib/safe/validation.ts

export function isValidSigner(address: string): boolean {
  return SAFE_CONFIG.SIGNERS.some(
    (signer) => signer.toLowerCase() === address.toLowerCase()
  );
}

export function canProposeTransaction(address: string): boolean {
  return isValidSigner(address);
}

export function canSignTransaction(
  address: string,
  proposal: SafeProposal
): boolean {
  if (!isValidSigner(address)) {
    return false;
  }
  
  // Zaten imzalamış mı?
  const hasSigned = proposal.signatures.some(
    (sig) => sig.signer.toLowerCase() === address.toLowerCase()
  );
  
  return !hasSigned;
}

export function canExecuteTransaction(proposal: SafeProposal): boolean {
  return proposal.signatures.length >= SAFE_CONFIG.THRESHOLD;
}
```

### Transaction Validation

```typescript
// apps/dashboard/lib/tx-builder/safe-validation.ts

export function validateSafeTransaction(
  functionName: OwnerFunction,
  params: Record<string, any>,
  mode: TransactionMode
): ValidationResult {
  const functionDef = FUNCTION_DEFINITIONS[functionName];
  
  // Mode kontrolü
  if (mode === 'safe' && functionDef.requiresSafe === false && functionDef.allowsSafe !== true) {
    return {
      valid: false,
      error: `${functionName} cannot be executed via Safe`,
    };
  }
  
  if (mode === 'eoa' && functionDef.requiresSafe === true) {
    return {
      valid: false,
      error: `${functionName} requires Safe multisig`,
    };
  }
  
  // Normal parametre validasyonu
  return validateParams(functionDef.params, params);
}
```

---

## 📋 Implementasyon Adımları

### Faz 4.3.1: Safe SDK Kurulumu ve Temel Yapı (1 Hafta)

**Görevler:**
1. Safe SDK paketlerini yükle (`@safe-global/safe-core-sdk`, `@safe-global/api-kit`)
2. Safe configuration dosyası oluştur (`lib/safe/config.ts`)
3. Safe client setup (`lib/safe/client.ts`)
4. Safe Transaction Service wrapper (`lib/safe/service.ts`)
5. Safe wallet detection logic (`lib/safe/detection.ts`)
6. `useSafeWallet` hook'u oluştur

**Test Senaryoları:**
- Safe wallet detection testi
- Safe SDK client initialization testi
- Safe Transaction Service bağlantı testi

### Faz 4.3.2: Transaction Proposal Sistemi (1 Hafta)

**Görevler:**
1. Transaction proposal logic (`lib/safe/proposal.ts`)
2. `useSafeProposals` hook'u
3. `SafeProposalCard` component'i
4. `SafeProposalList` component'i
5. Actions sayfasına Safe proposals section ekle

**Test Senaryoları:**
- Transaction proposal oluşturma
- Proposal'ları listeleme
- Proposal detaylarını görüntüleme

### Faz 4.3.3: Transaction Signing Sistemi (1 Hafta)

**Görevler:**
1. Transaction signing logic (`lib/safe/signing.ts`)
2. `useSafeTransaction` hook'u
3. `SafeProposalCard`'a sign butonu ekle
4. Signature collection UI
5. Real-time signature updates

**Test Senaryoları:**
- Transaction imzalama
- Signature collection
- Threshold kontrolü

### Faz 4.3.4: Transaction Execution Sistemi (1 Hafta)

**Görevler:**
1. Transaction execution logic (`lib/safe/execution.ts`)
2. Execute butonu ekle
3. Execution status tracking
4. Error handling

**Test Senaryoları:**
- Transaction execution
- Execution status tracking
- Error handling

### Faz 4.3.5: UI Görsel Farklılaştırma ve Otomatik Mode Detection (1 Hafta)

**Görevler:**
1. Otomatik mode detection logic (`lib/tx-builder/mode-detection.ts`)
2. FunctionDefinition'lara `requiresSafe` flag ekle
3. TransactionCard'a yeşil çerçeve desteği ekle
4. Safe-only fonksiyonlar için badge ve disabled state
5. Otomatik mode detection entegrasyonu

**Test Senaryoları:**
- Otomatik mode detection
- Function mode validation
- Yeşil çerçeve gösterimi
- Safe wallet bağlı değilken Safe-only fonksiyonların disabled olması

### Faz 4.3.6: UI Polish ve Testing (1 Hafta)

**Not**: Wallet sekmesi (tam Safe multisig yönetim arayüzü) **Faz 5**'e ertelendi. Faz 4.3'te sadece Actions sayfasında Safe transaction proposal/sign/execute akışı implement edilecek.

### Faz 4.3.6: UI Polish ve Testing (1 Hafta)

**Görevler:**
1. UI/UX iyileştirmeleri
2. Loading states
3. Error messages
4. Success notifications
5. E2E testler
6. Dokümantasyon

**Test Senaryoları:**
- End-to-end Safe transaction flow
- EOA transaction flow (regression)
- Error scenarios
- Edge cases

---

## 🧪 Test Senaryoları

### Senaryo 1: Safe Transaction Proposal

**Adımlar:**
1. Signer 1 Safe wallet'ını bağla (otomatik Safe modu algılanır)
2. `withdraw` fonksiyonunu seç (yeşil çerçeve ile gösterilir)
3. Parametreleri gir (to: 0x..., amount: 1000000)
4. "Propose Transaction" butonuna tıkla
5. MetaMask'te imzala

**Beklenen Sonuç:**
- Transaction Safe Transaction Service'e proposal olarak gönderilir
- Safe proposals listesinde görünür
- Status: "Pending - 1/2 signatures"

### Senaryo 2: Transaction Signing

**Adımlar:**
1. Signer 2 wallet'ını bağla
2. Safe proposals listesinde Signer 1'in proposal'ını gör
3. "Sign & Confirm" butonuna tıkla
4. MetaMask'te imzala

**Beklenen Sonuç:**
- Transaction imzalanır
- Safe Transaction Service'e confirmation gönderilir
- Status: "Ready to Execute - 2/2 signatures ✓"

### Senaryo 3: Transaction Execution

**Adımlar:**
1. Signer 1 veya Signer 2 wallet'ını bağla (herhangi biri)
2. Safe proposals listesinde executable transaction'ı gör
3. "Execute Transaction" butonuna tıkla
4. MetaMask'te execute transaction'ı onayla

**Beklenen Sonuç:**
- Transaction blockchain'e gönderilir
- `withdraw` fonksiyonu çalışır
- Transaction history'ye eklenir
- Proposal listeden kaldırılır

### Senaryo 4: EOA Transaction (Regression)

**Adımlar:**
1. Operator EOA wallet'ını bağla (otomatik EOA modu algılanır)
2. `ownerMint` fonksiyonunu seç (normal çerçeve)
3. Parametreleri gir
4. "Execute" butonuna tıkla

**Beklenen Sonuç:**
- Normal EOA transaction akışı çalışır
- Transaction direkt blockchain'e gönderilir
- Safe sistemi devreye girmez

### Senaryo 5: Safe-Only Fonksiyon Validation

**Adımlar:**
1. Operator EOA wallet'ını bağla
2. `withdraw` fonksiyonunu seç (yeşil çerçeve, Safe-only)

**Beklenen Sonuç:**
- Yeşil çerçeve ve "🔒 Requires Safe Multisig" badge'i görünür
- "Propose Transaction" butonu disabled
- Uyarı mesajı: "Safe wallet connection required"
- Transaction execute edilemez


---

## 🔄 Safe Transaction Service API Kullanımı

### Endpoints

```typescript
// Safe Transaction Service API endpoints

// 1. Propose Transaction
POST /api/v1/safes/{safe_address}/multisig-transactions/
Body: {
  to: string;
  value: string;
  data: string;
  operation: 0 | 1;
  safeTxGas: string;
  baseGas: string;
  gasPrice: string;
  gasToken: string;
  refundReceiver: string;
  nonce: number;
  contractTransactionHash: string;
  sender: string;
  signature: string;
}

// 2. Get Pending Transactions
GET /api/v1/safes/{safe_address}/multisig-transactions/?executed=false

// 3. Confirm Transaction
POST /api/v1/safes/{safe_address}/multisig-transactions/{safe_tx_hash}/confirmations/
Body: {
  signature: string;
}

// 4. Get Transaction Details
GET /api/v1/safes/{safe_address}/multisig-transactions/{safe_tx_hash}/

// 5. Execute Transaction (on-chain, SDK üzerinden)
// Safe SDK kullanılır, API endpoint değil
```

---

## 📝 Önemli Notlar

### Safe SDK ve Thirdweb Uyumluluğu

**Sorun**: Safe SDK genellikle ethers.js kullanır, proje ise Thirdweb SDK kullanıyor.

**Çözüm Seçenekleri:**
1. **Hybrid Approach**: Safe işlemleri için ethers.js adapter kullan, diğer işlemler için Thirdweb
2. **Safe SDK Wrapper**: Safe SDK'yı Thirdweb provider ile wrap et
3. **Direct RPC**: Safe işlemleri için doğrudan RPC kullan

**Öneri**: Hybrid approach. Safe işlemleri için ethers.js adapter, diğer işlemler için Thirdweb.

### Calldata Parsing

**Sorun**: Safe Transaction Service'den gelen transaction'ların calldata'sını parse edip fonksiyon adı ve parametreleri çıkarmak gerekiyor.

**Çözüm**: `viem` veya `ethers` kullanarak ABI decode yap:
```typescript
import { decodeFunctionData } from 'viem';
import { ArtSenseV2ABI } from '@fragmented-art/contracts';

function parseFunctionName(calldata: string): OwnerFunction {
  const decoded = decodeFunctionData({
    abi: ArtSenseV2ABI,
    data: calldata as `0x${string}`,
  });
  return decoded.functionName as OwnerFunction;
}
```

### Real-time Updates

**Sorun**: Safe Transaction Service'den real-time updates almak için polling gerekiyor.

**Çözüm**: 
- `useSafeProposals` hook'unda 10 saniyede bir polling
- WebSocket desteği varsa kullan (gelecek)
- Custom events ile cross-tab sync

### Error Handling

**Önemli Hata Senaryoları:**
1. Safe wallet bağlı değilken Safe modu seçilmesi
2. Geçersiz signer ile imzalama denemesi
3. Threshold'a ulaşmadan execution denemesi
4. Network hataları (Transaction Service erişilemez)
5. On-chain execution hataları

**Çözüm**: Her adımda detaylı error handling ve kullanıcıya açık mesajlar.

---

## 📌 Not: Wallet Sekmesi (Faz 5)

**Wallet Sekmesi** (tam Safe multisig yönetim arayüzü) **Faz 5**'e ertelendi. Faz 5'te şunlar implement edilecek:

- Safe wallet creation
- Signer ekleme/çıkarma
- Transaction build/propose/sign/execute
- Asset görüntüleme (ETH, ERC20 tokens)
- ERC20 transfer
- ERC20 approve
- Transaction history
- Settings ve advanced options

Detaylı plan için **FAZ5_SAFE_WALLET_MANAGEMENT_PLAN.md** dokümanına bakınız.

---

## 🎯 Sonuç

Bu doküman, ArtSenseV2 Admin Dashboard'a Safe Multisig entegrasyonu için detaylı bir plan sunmaktadır. Sistem:

### Temel Özellikler

1. ✅ **Otomatik Mode Detection**: Manuel mode selection yok, sistem otomatik algılar
2. ✅ **Görsel Farklılaştırma**: Safe-only fonksiyonlar yeşil çerçeve ile gösterilir
3. ✅ **Fonksiyon Bazlı Yetkilendirme**: 
   - Safe-only fonksiyonlar (yeşil çerçeve)
   - Operator/Safe fonksiyonlar (normal çerçeve)
4. ✅ **Safe Transaction Service**: Off-chain signature collection
5. ✅ **Ayrı Wallet Sekmesi**: Safe multisig için tam bir yönetim arayüzü
6. ✅ **Real-time Tracking**: Proposal ve signature tracking
7. ✅ **Backward Compatibility**: Mevcut EOA akışı bozulmaz

### Önemli Tasarım Kararları

1. **Mode Selection Kaldırıldı**: Karmaşıklığı azaltmak için otomatik algılama
2. **Yeşil Çerçeve**: Safe gerektiren fonksiyonlar için görsel farklılaştırma
3. **Wallet Sekmesi**: Safe multisig için özel bir yönetim arayüzü
4. **Basitleştirilmiş Kategorizasyon**: `requiresSafe: boolean` flag'i

### Sonraki Fazlar

**Faz 5**: Safe Wallet Management Interface
- Tam Safe multisig yönetim arayüzü
- Wallet creation, signer yönetimi
- Asset yönetimi, ERC20 transfer/approve
- Detaylı transaction history ve settings

Detaylı plan için **FAZ5_SAFE_WALLET_MANAGEMENT_PLAN.md** dokümanına bakınız.

### Sonraki Adımlar

1. Bu planı gözden geçirip teknik detayları netleştirmek
2. Safe SDK ve Thirdweb uyumluluğunu test etmek
3. Safe wallet deploy sürecini planlamak
4. Faz 4.3 implementasyonuna başlamak

---

**Son Güncelleme:** 12 Şubat 2026  
**Hazırlayan:** AI Assistant  
**Versiyon:** 1.0
