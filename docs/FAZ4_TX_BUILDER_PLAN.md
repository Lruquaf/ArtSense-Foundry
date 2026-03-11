# Faz 4 – Transaction Builder & Admin Control Plane
## ArtSenseV2 Admin Dashboard – MVP-4 Geliştirme Dokümanı

**Tarih:** 11 Şubat 2026  
**Versiyon:** 1.0  
**Durum:** Planlama ve Tasarım Aşaması

---

## 📋 İçindekiler

1. [Genel Bakış](#genel-bakış)
2. [Kontrat Analizi – Owner Fonksiyonları](#kontrat-analizi--owner-fonksiyonları)
3. [Transaction Builder Tasarımı](#transaction-builder-tasarımı)
4. [MetaMask Entegrasyonu](#metamask-entegrasyonu)
5. [Gnosis Safe Multisig Hazırlığı](#gnosis-safe-multisig-hazırlığı)
6. [Teknik Mimari](#teknik-mimari)
7. [UI/UX Tasarım Önerileri](#uiux-tasarım-önerileri)
8. [Güvenlik ve Validasyon](#güvenlik-ve-validasyon)
9. [Implementasyon Planı](#implementasyon-planı)
10. [Sonraki Adımlar](#sonraki-adımlar)

---

## 🎯 Genel Bakış

### Faz 4 Hedefi

Faz 4, admin dashboard'a **Transaction Builder** özelliği ekleyerek, admin/owner'ların kontrat üzerindeki tüm owner-only fonksiyonlarını MetaMask cüzdanıyla çağırabileceği bir arayüz sağlar. Ayrıca, gelecekte Gnosis Safe multisig'e geçiş için gerekli altyapıyı hazırlar.

### Temel Özellikler

1. **Transaction Builder Interface**
   - Owner fonksiyonlarını seçme ve parametre girme
   - Transaction preview ve gas estimation
   - MetaMask ile imzalama ve gönderme

2. **Owner Fonksiyon Kategorileri**
   - Mint & Purchase Operations
   - Refund Operations
   - Proceeds Operations
   - Treasury Operations (Withdraw/Deposit)
   - Configuration Updates
   - Emergency Controls (Pause/Unpause)

3. **Gnosis Safe Hazırlığı**
   - Safe-compatible transaction encoding
   - Transaction proposal formatı
   - Multi-signature flow desteği

### Mevcut Durum

- ✅ **MVP-1:** Read-only Status Dashboard
- ✅ **MVP-2:** Event feed + indexer
- ✅ **MVP-3:** Alerting
- 🔄 **MVP-4:** Admin tx builder (bu doküman)

### Teknoloji Stack

- **Frontend:** Next.js 15, React 19, TypeScript
- **Web3:** Thirdweb SDK v5, viem
- **Wallet:** MetaMask (EOA), Gnosis Safe (gelecek)
- **Contract:** ArtSenseV2Optimized.sol (Sepolia)

---

## 📄 Kontrat Analizi – Owner Fonksiyonları

### ArtSenseV2Optimized.sol Owner Fonksiyonları

Kontrat analizi sonucunda **19 adet owner-only fonksiyon** tespit edilmiştir. Bu fonksiyonlar kategorilere ayrılarak transaction builder'da organize edilecektir.

#### Kategori 1: Mint & Purchase Operations

**1. `ownerMint(address to, uint256 quantity)`**
- **Amaç:** Reserve supply'den NFT mint etme
- **Parametreler:**
  - `to`: Mint edilen NFT'lerin gönderileceği adres
  - `quantity`: Mint edilecek adet
- **Validasyon:**
  - `to` ≠ `address(0)`
  - `quantity > 0`
  - `reservedMinted + quantity <= RESERVE_SUPPLY`
- **Event:** `OwnerMinted(address indexed to, uint256 quantity)`

**2. `purchaseForWeb2User(address to, uint256 quantity)`**
- **Amaç:** Off-chain ödeme ile NFT satın alma kaydı oluşturma
- **Parametreler:**
  - `to`: NFT'lerin gönderileceği kullanıcı adresi
  - `quantity`: Satın alınacak toplam NFT adedi
- **Validasyon:**
  - `to` ≠ `address(0)`
  - `quantity > 0`
  - `block.timestamp < dueDate`
  - Wallet limit kontrolü (muaf değilse)
- **Event:** `Purchased(address indexed buyer, uint256 amount, uint256 totalPaid, bool isOnchainPayment)`

#### Kategori 2: Refund Operations

**3. `refundForWeb2User(uint256 tokenId)`**
- **Amaç:** Off-chain ödeme ile refund işlemi başlatma
- **Parametreler:**
  - `tokenId`: İade edilecek NFT'nin tokenId değeri
- **Validasyon:**
  - `block.timestamp <= dueDate`
  - `tokenInfo[tokenId].salePrice != 0`
  - Token sahibi kontrolü
- **Event:** `Refunded(address indexed owner, uint256 tokenId, uint256 paidAmount, bool isOnchainPayment)`

#### Kategori 3: Proceeds Operations

**4. `payProceeds(uint256 tokenId, bool isOnchain)`**
- **Amaç:** Token için nihai ödeme (proceeds) işlemini tamamlama
- **Parametreler:**
  - `tokenId`: Proceeds uygulanacak tokenId
  - `isOnchain`: `true` ise on-chain ödeme, `false` ise off-chain ödendi varsayımı
- **Validasyon:**
  - `block.timestamp > dueDate`
  - `auctionProceedsPerToken != 0`
  - `tokenInfo[tokenId].proceedStatus == false`
  - `isOnchain == true` ise kontrat bakiyesi kontrolü
- **Event:** `ProceedsPaid(address indexed user, uint256 indexed tokenId, uint256 amount, bool isOnchainPayment)`

#### Kategori 4: Treasury Operations

**5. `withdraw(address to, uint256 amount)`**
- **Amaç:** Sözleşmedeki paymentToken bakiyesini çekme
- **Parametreler:**
  - `to`: Çekim yapılacak alıcı adres
  - `amount`: Çekilecek paymentToken miktarı
- **Validasyon:**
  - `to` ≠ `address(0)`
  - `amount > 0`
  - `block.timestamp > dueDate` (refund dönemi bitmiş olmalı)
  - `paymentToken.balanceOf(contract) >= amount`
- **Event:** `Withdraw(address indexed to, uint256 amount)`

**6. `deposit(uint256 amount)`**
- **Amaç:** Sözleşmeye paymentToken yatırma
- **Parametreler:**
  - `amount`: Yatırılacak paymentToken miktarı
- **Validasyon:**
  - `amount > 0`
  - Owner'ın paymentToken bakiyesi kontrolü
  - Owner'ın approve durumu kontrolü (UI'da gösterilir)
- **Event:** `Deposit(address indexed from, uint256 amount)`

#### Kategori 5: Configuration Updates

**7. `setSaleEnabled(bool isEnabled)`**
- **Amaç:** Public satış durumunu açma/kapama
- **Parametreler:**
  - `isEnabled`: `true` ise satış aktif, `false` ise pasif
- **Event:** `SaleEnabledUpdated(bool indexed isEnabled)`

**8. `setMaxPerWallet(uint256 newLimit)`**
- **Amaç:** Cüzdan başına maksimum NFT sayısını ayarlama
- **Parametreler:**
  - `newLimit`: Yeni cüzdan başına maksimum NFT adedi
- **Event:** `MaxPerWalletUpdated(uint256 indexed newLimit)`

**9. `setWalletLimitExcludedWallet(address wallet, bool isExcluded)`**
- **Amaç:** Belirli bir adresi wallet limitinden muaf tutma/kaldırma
- **Parametreler:**
  - `wallet`: İşlem yapılacak adres
  - `isExcluded`: `true` ise muaf, `false` ise limite tabi
- **Event:** `WalletLimitExclusionUpdated(address indexed wallet, bool indexed isExcluded)`

**10. `setPaymentToken(address newToken)`**
- **Amaç:** Ödeme tokenini güncelleme
- **Parametreler:**
  - `newToken`: Yeni ödeme tokeni adresi
- **Validasyon:**
  - `newToken` ≠ `address(0)`
  - `IERC20Decimals(newToken).decimals() == TOKEN_DECIMALS` (6)
- **Event:** `PaymentTokenUpdated(address indexed previousToken, address indexed newToken)`

**11. `setSaleQuantities(uint256 q1, uint256 q2)`**
- **Amaç:** Public satış tranche miktarlarını güncelleme
- **Parametreler:**
  - `q1`: Pre-sale tranche miktarı
  - `q2`: Open-sale tranche miktarı
- **Validasyon:**
  - `q1 + q2 == PUBLIC_SUPPLY`
- **Event:** `SaleQuantitiesUpdated(uint256 q1, uint256 q2)`

**12. `setSalePrices(uint256 p1, uint256 p2)`**
- **Amaç:** Public satış tranche fiyatlarını güncelleme
- **Parametreler:**
  - `p1`: Pre-sale tranche fiyatı (paymentToken cinsinden)
  - `p2`: Open-sale tranche fiyatı (paymentToken cinsinden)
- **Event:** `SalePricesUpdated(uint256 p1, uint256 p2)`

**13. `setRefundParams(uint96 refundFeeBps)`**
- **Amaç:** Refund kesinti oranını güncelleme
- **Parametreler:**
  - `refundFeeBps`: Refund kesintisi (basis points, max 9999)
- **Validasyon:**
  - `refundFeeBps < BPS_DENOM` (10000)
- **Event:** `RefundParamsUpdated(uint96 indexed refundFeeBps)`

**14. `setDueDate(uint256 dueDate_)`**
- **Amaç:** Satış ve refund için son tarihi güncelleme
- **Parametreler:**
  - `dueDate_`: Yeni son işlem zamanı (Unix timestamp)
- **Validasyon:**
  - `dueDate_ > block.timestamp`
- **Event:** `DueDateUpdated(uint256 indexed previousDueDate, uint256 indexed newDueDate)`

**15. `setAuctionProceeds(uint256 amount)`**
- **Amaç:** Her token için ödenecek proceeds tutarını ayarlama
- **Parametreler:**
  - `amount`: Her token için ödenecek paymentToken miktarı
- **Validasyon:**
  - `amount > 0`
- **Event:** `AuctionProceedsPerTokenUpdated(uint256 indexed previousAmount, uint256 indexed newAmount)`

**16. `setBaseContractURI(string calldata newContractURI)`**
- **Amaç:** Kontrat seviyesinde metadata URI'ını güncelleme
- **Parametreler:**
  - `newContractURI`: Yeni kontrat metadata URI'ı
- **Event:** `ContractURIUpdated(string newURI)`

**17. `setTokenURIs(string calldata newBaseTokenURI, string calldata newFinalTokenURI)`**
- **Amaç:** Token metadata URI'larını güncelleme
- **Parametreler:**
  - `newBaseTokenURI`: Proceeds yapılmamış tokenlar için URI
  - `newFinalTokenURI`: Proceeds yapılmış tokenlar için URI
- **Event:** `TokenURIsUpdated(string oldBaseTokenURI, string newBaseTokenURI, string oldFinalTokenURI, string newFinalTokenURI)`

#### Kategori 6: Emergency Controls

**18. `pause()`**
- **Amaç:** Sözleşmeyi acil durumlarda durdurma
- **Parametreler:** Yok
- **Etki:** `whenNotPaused` modifier'ı olan fonksiyonlar çalışmaz

**19. `unpause()`**
- **Amaç:** Pause edilmiş sözleşmeyi tekrar aktif hale getirme
- **Parametreler:** Yok

---

## 🛠️ Transaction Builder Tasarımı

### Kullanıcı Akışı

1. **Fonksiyon Seçimi**
   - Kategorilere göre gruplandırılmış fonksiyon listesi
   - Her fonksiyon için açıklama ve parametre bilgisi
   - İlgili kontrat state'lerini göster (örn: `saleEnabled` durumu)

2. **Parametre Girişi**
   - Type-safe form alanları
   - Real-time validasyon
   - Parametre açıklamaları ve örnekler
   - Address validation (checksum, zero address kontrolü)
   - Amount validation (decimals, balance kontrolü)

3. **Transaction Preview**
   - Encoded calldata gösterimi
   - Gas estimation
   - Transaction value (ETH, eğer gerekiyorsa)
   - Mevcut kontrat state ile uyumluluk kontrolü

4. **İmzalama ve Gönderme**
   - MetaMask popup tetikleme
   - Transaction hash takibi
   - Success/error handling
   - Transaction history

### Teknik Tasarım

#### 1. Transaction Encoding

```typescript
// apps/dashboard/lib/tx-builder/types.ts

export type OwnerFunction =
  | 'ownerMint'
  | 'purchaseForWeb2User'
  | 'refundForWeb2User'
  | 'payProceeds'
  | 'withdraw'
  | 'deposit'
  | 'setSaleEnabled'
  | 'setMaxPerWallet'
  | 'setWalletLimitExcludedWallet'
  | 'setPaymentToken'
  | 'setSaleQuantities'
  | 'setSalePrices'
  | 'setRefundParams'
  | 'setDueDate'
  | 'setAuctionProceeds'
  | 'setBaseContractURI'
  | 'setTokenURIs'
  | 'pause'
  | 'unpause';

export interface FunctionParam {
  name: string;
  type: 'address' | 'uint256' | 'uint96' | 'bool' | 'string';
  description: string;
  validation?: (value: any) => ValidationResult;
}

export interface FunctionDefinition {
  name: OwnerFunction;
  category: FunctionCategory;
  description: string;
  params: FunctionParam[];
  requiresApproval?: boolean; // ERC20 approve gerekiyor mu?
  readChecks?: string[]; // Transaction öncesi okunacak kontrat state'leri
}

export type FunctionCategory =
  | 'mint-purchase'
  | 'refund'
  | 'proceeds'
  | 'treasury'
  | 'configuration'
  | 'emergency';
```

#### 2. Transaction Builder Hook

```typescript
// apps/dashboard/lib/hooks/useTxBuilder.ts

import { useAccount, useWallet } from 'thirdweb/react';
import { encodeFunctionData, type Address } from 'viem';
import { ArtSenseV2ABI } from '@fragmented-art/contracts';

export function useTxBuilder() {
  const account = useAccount();
  const wallet = useWallet();
  
  async function buildTransaction(
    functionName: OwnerFunction,
    params: Record<string, any>
  ) {
    // 1. Parametreleri validate et
    const validation = validateParams(functionName, params);
    if (!validation.valid) {
      throw new Error(validation.error);
    }
    
    // 2. Calldata encode et
    const calldata = encodeFunctionData({
      abi: ArtSenseV2ABI,
      functionName,
      args: Object.values(params),
    });
    
    // 3. Gas estimate et
    const gasEstimate = await estimateGas({
      to: contractAddress,
      data: calldata,
      from: account.address,
    });
    
    return {
      to: contractAddress,
      data: calldata,
      gas: gasEstimate,
      value: 0n, // ArtSenseV2'de value yok
    };
  }
  
  async function sendTransaction(tx: TransactionRequest) {
    // MetaMask ile gönder
    const hash = await wallet.sendTransaction(tx);
    return hash;
  }
  
  return {
    buildTransaction,
    sendTransaction,
  };
}
```

#### 3. Parametre Validasyonu

```typescript
// apps/dashboard/lib/tx-builder/validation.ts

export function validateAddress(value: string): ValidationResult {
  if (!isAddress(value)) {
    return { valid: false, error: 'Invalid address format' };
  }
  if (value === '0x0000000000000000000000000000000000000000') {
    return { valid: false, error: 'Zero address not allowed' };
  }
  return { valid: true };
}

export function validateUint256(value: string): ValidationResult {
  try {
    const num = BigInt(value);
    if (num < 0n) {
      return { valid: false, error: 'Value must be non-negative' };
    }
    return { valid: true };
  } catch {
    return { valid: false, error: 'Invalid number format' };
  }
}

export function validateDueDate(value: number): ValidationResult {
  const now = Math.floor(Date.now() / 1000);
  if (value <= now) {
    return { valid: false, error: 'Due date must be in the future' };
  }
  return { valid: true };
}
```

---

## 🔐 MetaMask Entegrasyonu

### Mevcut Durum

Proje zaten **Thirdweb SDK v5** kullanıyor ve MetaMask entegrasyonu mevcut. Transaction builder için ek yapılandırma gerekli değil.

### Transaction Gönderme Akışı

```typescript
// apps/dashboard/lib/tx-builder/send.ts

import { useAccount, useWallet } from 'thirdweb/react';
import { sendTransaction } from 'thirdweb';
import { getClient } from '@/lib/web3';

export async function sendOwnerTransaction(
  wallet: any,
  account: any,
  functionName: string,
  params: any[]
) {
  const client = getClient();
  
  // Transaction oluştur
  const tx = await sendTransaction({
    account,
    transaction: {
      to: contractAddress,
      data: encodeFunctionData({
        abi: ArtSenseV2ABI,
        functionName,
        args: params,
      }),
    },
  });
  
  return tx.transactionHash;
}
```

### Error Handling

```typescript
// apps/dashboard/lib/tx-builder/errors.ts

export enum TxErrorType {
  USER_REJECTED = 'USER_REJECTED',
  INSUFFICIENT_FUNDS = 'INSUFFICIENT_FUNDS',
  INVALID_PARAMS = 'INVALID_PARAMS',
  CONTRACT_REVERT = 'CONTRACT_REVERT',
  NETWORK_ERROR = 'NETWORK_ERROR',
}

export function parseTxError(error: any): {
  type: TxErrorType;
  message: string;
} {
  // Error parsing logic
}
```

---

## 🏛️ Gnosis Safe Multisig Hazırlığı

### Safe Entegrasyon Stratejisi

Faz 4'te Safe entegrasyonu **tam olarak implement edilmeyecek**, ancak Safe'e geçiş için gerekli altyapı hazırlanacak.

### Safe-Compatible Transaction Encoding

Transaction builder, hem EOA hem de Safe için çalışacak şekilde tasarlanacak:

```typescript
// apps/dashboard/lib/tx-builder/safe.ts

import { SafeTransaction } from '@safe-global/safe-core-sdk-types';

export interface SafeCompatibleTx {
  to: string;
  value: string;
  data: string;
  operation: 0 | 1; // 0 = CALL, 1 = DELEGATECALL
  safeTxGas?: string;
  baseGas?: string;
  gasPrice?: string;
  gasToken?: string;
  refundReceiver?: string;
  nonce?: number;
}

export function buildSafeTransaction(
  functionName: OwnerFunction,
  params: Record<string, any>
): SafeCompatibleTx {
  const calldata = encodeFunctionData({
    abi: ArtSenseV2ABI,
    functionName,
    args: Object.values(params),
  });
  
  return {
    to: contractAddress,
    value: '0',
    data: calldata,
    operation: 0, // CALL
  };
}
```

### Safe Transaction Service Entegrasyonu (Gelecek)

```typescript
// apps/dashboard/lib/tx-builder/safe-service.ts (Gelecek)

import SafeApiKit from '@safe-global/api-kit';
import Safe, { EthersAdapter } from '@safe-global/protocol-kit';

export async function proposeSafeTransaction(
  safeSdk: Safe,
  safeTx: SafeCompatibleTx
) {
  const safeService = new SafeApiKit({
    txServiceUrl: 'https://safe-transaction-sepolia.safe.global',
    ethAdapter: ethersAdapter,
  });
  
  const safeTransaction = await safeSdk.createTransaction({
    safeTransactionData: safeTx,
  });
  
  const senderAddress = await safeSdk.getSignerAddress();
  const safeTxHash = await safeSdk.getTransactionHash(safeTransaction);
  const signature = await safeSdk.signTransaction(safeTransaction);
  
  await safeService.proposeTransaction({
    safeAddress: await safeSdk.getAddress(),
    safeTransactionData: safeTransaction.data,
    safeTxHash,
    senderAddress,
    senderSignature: signature.data,
  });
  
  return safeTxHash;
}
```

### Wallet Mode Detection

```typescript
// apps/dashboard/lib/tx-builder/wallet-mode.ts

export type WalletMode = 'eoa' | 'safe';

export async function detectWalletMode(
  address: string,
  provider: any
): Promise<WalletMode> {
  // Safe contract'ı kontrol et
  const safeProxyFactory = '0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2'; // Sepolia
  // Eğer address bir Safe proxy ise 'safe' döndür
  // Aksi halde 'eoa' döndür
  
  // Şimdilik basit implementasyon:
  return 'eoa'; // Faz 4'te her zaman EOA
}
```

---

## 🏗️ Teknik Mimari

### Dosya Yapısı

```
apps/dashboard/
├── app/
│   └── tx-builder/
│       ├── page.tsx                    # Ana transaction builder sayfası
│       ├── FunctionSelector.tsx        # Fonksiyon seçim komponenti
│       ├── ParameterForm.tsx          # Parametre giriş formu
│       ├── TransactionPreview.tsx     # Transaction önizleme
│       └── TransactionHistory.tsx     # Transaction geçmişi
├── lib/
│   ├── tx-builder/
│   │   ├── index.ts                   # Public exports
│   │   ├── types.ts                   # TypeScript type definitions
│   │   ├── functions.ts               # Fonksiyon tanımları ve metadata
│   │   ├── validation.ts              # Parametre validasyonu
│   │   ├── encoding.ts                # Calldata encoding
│   │   ├── gas.ts                     # Gas estimation
│   │   ├── send.ts                    # Transaction gönderme (EOA)
│   │   ├── safe.ts                    # Safe-compatible encoding (hazırlık)
│   │   └── wallet-mode.ts            # Wallet mode detection
│   └── hooks/
│       ├── useTxBuilder.ts            # Ana transaction builder hook
│       ├── useTxHistory.ts            # Transaction history hook
│       └── useGasEstimate.ts          # Gas estimation hook
└── components/
    └── tx-builder/
        ├── FunctionCard.tsx           # Fonksiyon kartı komponenti
        ├── ParameterInput.tsx         # Parametre input komponenti
        ├── AddressInput.tsx           # Address input (checksum, validation)
        ├── AmountInput.tsx            # Amount input (decimals, balance)
        └── TxStatusModal.tsx          # Transaction status modal
```

### Bağımlılıklar

**Yeni Paketler:**
```json
{
  "dependencies": {
    "@safe-global/api-kit": "^4.0.1",        // Safe API Kit (gelecek için)
    "@safe-global/protocol-kit": "^4.0.1"   // Safe Protocol Kit (gelecek için)
  }
}
```

**Not:** Safe paketleri Faz 4'te **yüklenmeyecek**, sadece type definitions ve placeholder kodlar hazırlanacak.

### State Management

```typescript
// apps/dashboard/lib/tx-builder/state.ts

import { create } from 'zustand';

interface TxBuilderState {
  selectedFunction: OwnerFunction | null;
  params: Record<string, any>;
  txPreview: TransactionPreview | null;
  pendingTx: string | null; // Transaction hash
  history: TransactionHistoryItem[];
  
  setSelectedFunction: (fn: OwnerFunction | null) => void;
  setParam: (key: string, value: any) => void;
  setTxPreview: (preview: TransactionPreview | null) => void;
  addToHistory: (item: TransactionHistoryItem) => void;
  reset: () => void;
}

export const useTxBuilderStore = create<TxBuilderState>((set) => ({
  selectedFunction: null,
  params: {},
  txPreview: null,
  pendingTx: null,
  history: [],
  
  setSelectedFunction: (fn) => set({ selectedFunction: fn }),
  setParam: (key, value) => set((state) => ({
    params: { ...state.params, [key]: value },
  })),
  setTxPreview: (preview) => set({ txPreview: preview }),
  addToHistory: (item) => set((state) => ({
    history: [item, ...state.history],
  })),
  reset: () => set({
    selectedFunction: null,
    params: {},
    txPreview: null,
    pendingTx: null,
  }),
}));
```

---

## 🎨 UI/UX Tasarım Önerileri

### Sayfa Yapısı

```
┌─────────────────────────────────────────────────────────┐
│  Navigation Bar                                         │
├─────────────────────────────────────────────────────────┤
│                                                         │
│  ┌─────────────────┐  ┌──────────────────────────┐   │
│  │                 │  │                          │   │
│  │ Function        │  │  Parameter Form           │   │
│  │ Categories      │  │                          │   │
│  │                 │  │  ┌────────────────────┐  │   │
│  │ • Mint          │  │  │ Function Name      │  │   │
│  │ • Refund        │  │  │                    │  │   │
│  │ • Proceeds      │  │  │ Parameters:        │  │   │
│  │ • Treasury      │  │  │  - to: [address]   │  │   │
│  │ • Config        │  │  │  - quantity: [num] │  │   │
│  │ • Emergency     │  │  │                    │  │   │
│  │                 │  │  │ [Validate Button]  │  │   │
│  └─────────────────┘  │  └────────────────────┘  │   │
│                        │                          │   │
│                        │  ┌────────────────────┐  │   │
│                        │  │ Transaction       │  │   │
│                        │  │ Preview           │  │   │
│                        │  │                   │  │   │
│                        │  │ To: 0x...         │  │   │
│                        │  │ Data: 0x...       │  │   │
│                        │  │ Gas: ~150,000     │  │   │
│                        │  │                   │  │   │
│                        │  │ [Send Transaction]│  │   │
│                        │  └────────────────────┘  │   │
│                        │                          │   │
│                        └──────────────────────────┘   │
│                                                         │
│  ┌─────────────────────────────────────────────────┐   │
│  │ Transaction History                              │   │
│  │ ┌─────────────┬──────────┬──────────┬────────┐ │   │
│  │ │ Function     │ Status  │ Hash     │ Time   │ │   │
│  │ ├─────────────┼──────────┼──────────┼────────┤ │   │
│  │ │ ownerMint    │ Success │ 0x1234..│ 10:30  │ │   │
│  │ │ withdraw     │ Pending │ 0x5678..│ 10:25  │ │   │
│  │ └─────────────┴──────────┴──────────┴────────┘ │   │
│  └─────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────┘
```

### Komponent Tasarımları

#### FunctionCard Component

```typescript
// apps/dashboard/components/tx-builder/FunctionCard.tsx

interface FunctionCardProps {
  functionDef: FunctionDefinition;
  isSelected: boolean;
  onClick: () => void;
}

export function FunctionCard({ functionDef, isSelected, onClick }: FunctionCardProps) {
  return (
    <div
      className={`p-4 border rounded-lg cursor-pointer transition ${
        isSelected ? 'border-blue-500 bg-blue-50' : 'border-gray-200'
      }`}
      onClick={onClick}
    >
      <h3 className="font-semibold">{functionDef.name}</h3>
      <p className="text-sm text-gray-600 mt-1">{functionDef.description}</p>
      <div className="mt-2 flex gap-2">
        {functionDef.params.map((param) => (
          <span key={param.name} className="text-xs bg-gray-100 px-2 py-1 rounded">
            {param.name}: {param.type}
          </span>
        ))}
      </div>
    </div>
  );
}
```

#### ParameterInput Component

```typescript
// apps/dashboard/components/tx-builder/ParameterInput.tsx

interface ParameterInputProps {
  param: FunctionParam;
  value: any;
  onChange: (value: any) => void;
  error?: string;
}

export function ParameterInput({ param, value, onChange, error }: ParameterInputProps) {
  if (param.type === 'address') {
    return <AddressInput value={value} onChange={onChange} error={error} />;
  }
  if (param.type === 'uint256' || param.type === 'uint96') {
    return <AmountInput value={value} onChange={onChange} error={error} />;
  }
  if (param.type === 'bool') {
    return <ToggleInput value={value} onChange={onChange} />;
  }
  if (param.type === 'string') {
    return <TextInput value={value} onChange={onChange} error={error} />;
  }
  return null;
}
```

### Kullanıcı Deneyimi İyileştirmeleri

1. **Real-time Validation**
   - Parametre girişi sırasında anlık validasyon
   - Hata mesajları açık ve anlaşılır
   - Address checksum otomatik düzeltme

2. **Transaction Preview**
   - Calldata hex gösterimi (copy button ile)
   - Gas estimation (optimistic ve pessimistic)
   - Mevcut kontrat state ile uyumluluk kontrolü

3. **Transaction Status**
   - Pending: Loading spinner + transaction hash link
   - Success: Success message + Etherscan link
   - Error: Error message + retry button

4. **History & Tracking**
   - LocalStorage'da transaction history
   - Etherscan linkleri
   - Status polling (pending → success/failed)

---

## 🔒 Güvenlik ve Validasyon

### Client-Side Validasyon

1. **Parametre Validasyonu**
   - Type checking (address, uint256, bool, string)
   - Range checking (uint256 >= 0, refundFeeBps < 10000)
   - Address validation (zero address, checksum)
   - String validation (URI format, length limits)

2. **Kontrat State Kontrolü**
   - Transaction öncesi kontrat state'lerini oku
   - Uyumsuzluk durumunda uyarı göster
   - Örnek: `withdraw` için `block.timestamp > dueDate` kontrolü

3. **Gas Estimation**
   - Her transaction için gas estimate
   - Yüksek gas durumunda uyarı
   - Gas limit kontrolü

### Server-Side Validasyon (Gelecek)

Gelecekte, kritik transaction'lar için backend validation eklenebilir:

```typescript
// apps/worker/src/routes/tx-validation.ts (Gelecek)

router.post('/validate', async (req, res) => {
  const { functionName, params } = req.body;
  
  // 1. Function name validation
  // 2. Parameter type validation
  // 3. Contract state validation
  // 4. Business logic validation
  
  res.json({ valid: true, warnings: [] });
});
```

### Access Control

```typescript
// apps/dashboard/lib/tx-builder/access-control.ts

export async function checkOwnerAccess(
  account: Address,
  contractAddress: Address
): Promise<boolean> {
  const owner = await readContract({
    address: contractAddress,
    abi: ArtSenseV2ABI,
    functionName: 'owner',
  });
  
  return owner.toLowerCase() === account.toLowerCase();
}
```

### Transaction Replay Protection

- Her transaction için nonce kontrolü
- Duplicate transaction önleme
- Transaction hash tracking

---

## 📋 Implementasyon Planı

### Faz 4.1: Temel Transaction Builder (1-2 Hafta)

**Hedef:** MetaMask ile temel owner fonksiyonlarını çağırma

**Görevler:**
1. ✅ Transaction builder sayfa yapısı oluştur
2. ✅ Fonksiyon tanımları ve metadata (`functions.ts`)
3. ✅ Parametre validasyon sistemi (`validation.ts`)
4. ✅ Calldata encoding (`encoding.ts`)
5. ✅ Gas estimation (`gas.ts`)
6. ✅ Transaction gönderme (MetaMask) (`send.ts`)
7. ✅ UI komponentleri (FunctionSelector, ParameterForm, TransactionPreview)
8. ✅ Transaction history (localStorage)

**Test Senaryoları:**
- `setSaleEnabled(true)` transaction gönderme
- `ownerMint` transaction gönderme
- `withdraw` transaction gönderme (dueDate kontrolü ile)
- Hatalı parametre validasyonu
- Gas estimation doğruluğu

### Faz 4.2: Gelişmiş Özellikler (1 Hafta)

**Hedef:** UX iyileştirmeleri ve gelişmiş validasyon

**Görevler:**
1. ✅ Real-time kontrat state kontrolü
2. ✅ Address input (checksum, ENS support)
3. ✅ Amount input (decimals, balance check)
4. ✅ Transaction status tracking (polling)
5. ✅ Error handling ve retry mekanizması
6. ✅ Transaction history iyileştirmeleri

### Faz 4.3: Safe Hazırlığı (1 Hafta)

**Hedef:** Safe entegrasyonu için altyapı hazırlığı

**Görevler:**
1. ✅ Safe-compatible transaction encoding (`safe.ts`)
2. ✅ Wallet mode detection (`wallet-mode.ts`)
3. ✅ Type definitions ve interfaces
4. ✅ Placeholder kodlar (gelecek implementasyon için)
5. ✅ Dokümantasyon (Safe entegrasyonu için)

**Not:** Safe SDK paketleri **yüklenmeyecek**, sadece type-safe kod yapısı hazırlanacak.

### Faz 4.4: Test ve Dokümantasyon (3-5 Gün)

**Görevler:**
1. ✅ Unit testler (validation, encoding)
2. ✅ Integration testler (transaction gönderme)
3. ✅ E2E testler (tam akış)
4. ✅ Dokümantasyon güncellemesi
5. ✅ Kullanıcı kılavuzu

---

## 🔄 Sonraki Adımlar

### Faz 5: Gnosis Safe Multisig Entegrasyonu

Faz 4 tamamlandıktan sonra, Faz 5'te Safe entegrasyonu yapılacak:

1. **Safe SDK Entegrasyonu**
   - `@safe-global/protocol-kit` kurulumu
   - `@safe-global/api-kit` kurulumu
   - Safe transaction service bağlantısı

2. **Safe Transaction Flow**
   - Transaction proposal oluşturma
   - Multi-signature collection
   - Transaction execution

3. **UI Güncellemeleri**
   - Safe wallet detection
   - Proposal status tracking
   - Signature collection UI

### Diğer İyileştirmeler

1. **Batch Transactions**
   - Birden fazla transaction'ı tek seferde gönderme
   - Multi-call pattern

2. **Transaction Templates**
   - Sık kullanılan transaction'lar için template'ler
   - Quick actions

3. **Advanced Features**
   - Transaction scheduling
   - Gas optimization suggestions
   - Transaction simulation (Tenderly entegrasyonu)

---

## 📝 Özet

Faz 4, admin dashboard'a **Transaction Builder** özelliği ekleyerek owner fonksiyonlarını MetaMask ile çağırabilme imkanı sağlar. Ayrıca, gelecekte Gnosis Safe multisig'e geçiş için gerekli altyapı hazırlanır.

### Temel Kazanımlar

- ✅ 19 owner fonksiyonunu çağırma imkanı
- ✅ Type-safe parametre girişi ve validasyon
- ✅ Transaction preview ve gas estimation
- ✅ MetaMask entegrasyonu
- ✅ Transaction history tracking
- ✅ Safe-compatible kod yapısı (hazırlık)

### Teknik Özellikler

- TypeScript type safety
- Real-time validasyon
- Gas estimation
- Error handling
- Transaction status tracking
- Safe entegrasyonu için hazırlık

---

## 🎨 Geliştirilmiş UI Tasarımı - Kategori Bazlı Transaction Builder

### Tasarım Felsefesi

Önerilen yeni UI tasarımı, **kategori bazlı, her transaction için bağımsız alan** yaklaşımını benimser. Bu yaklaşımın avantajları:

#### ✅ Avantajlar

1. **Hızlı Erişim**
   - Admin istediği transaction'ı direkt bulabilir
   - Kategori içinde scroll yaparak tüm seçenekleri görür
   - Fonksiyon seçimi yapmaya gerek yok

2. **Paralel İşlem Yapma**
   - Birden fazla transaction'ı aynı anda hazırlayabilir
   - Her transaction kendi alanında bağımsız çalışır
   - Farklı kategorilerdeki işlemleri paralel yönetebilir

3. **Daha Organize Görünüm**
   - Kategoriler mantıksal gruplar halinde
   - Her transaction kendi "kartı" içinde
   - Görsel hiyerarşi daha net

4. **Daha Az Tıklama**
   - Seçim yapmaya gerek yok
   - Direkt parametre girişi
   - Execute butonu her transaction'ın yanında

5. **Daha İyi UX**
   - Tüm seçenekler görünür
   - Karşılaştırma yapmak kolay
   - Hangi transaction'ın hangi parametreleri aldığı net

#### ⚠️ Dikkat Edilmesi Gerekenler

1. **Sayfa Uzunluğu**
   - 19 transaction olduğu için sayfa uzun olabilir
   - **Çözüm:** Kategorileri accordion/collapsible yap
   - Veya sticky category headers ile scroll yaparken kategori görünür kalır

2. **Ekran Alanı**
   - Her transaction için ayrı alan = daha fazla yer
   - **Çözüm:** Compact tasarım, gereksiz boşlukları minimize et
   - Mobile responsive tasarım önemli

### Yeni Sayfa Yapısı

```
┌─────────────────────────────────────────────────────────────────────┐
│  Navigation Bar                                                     │
├─────────────────────────────────────────────────────────────────────┤
│                                                                     │
│  📋 Transaction Builder                                            │
│  ────────────────────────────────────────────────────────────────  │
│                                                                     │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │ 📦 Mint & Purchase Operations                               │   │
│  │ ──────────────────────────────────────────────────────────── │   │
│  │                                                             │   │
│  │ ┌───────────────────────────────────────────────────────┐ │   │
│  │ │ ownerMint                                             │ │   │
│  │ │ Mint NFTs from reserve supply                          │ │   │
│  │ │                                                        │ │   │
│  │ │ to: [0x...________________]  ✓ Valid                  │ │   │
│  │ │ quantity: [10________]        ✓ Valid                  │ │   │
│  │ │                                                        │ │   │
│  │ │ Gas Estimate: ~120,000                                │ │   │
│  │ │ [Execute Transaction]                                │ │   │
│  │ └───────────────────────────────────────────────────────┘ │   │
│  │                                                             │   │
│  │ ┌───────────────────────────────────────────────────────┐ │   │
│  │ │ purchaseForWeb2User                                   │ │   │
│  │ │ Purchase NFTs for Web2 users (off-chain payment)      │ │   │
│  │ │                                                        │ │   │
│  │ │ to: [0x...________________]  ✓ Valid                  │ │   │
│  │ │ quantity: [5_________]       ✓ Valid                  │ │   │
│  │ │                                                        │ │   │
│  │ │ Gas Estimate: ~180,000                                │ │   │
│  │ │ [Execute Transaction]                                │ │   │
│  │ └───────────────────────────────────────────────────────┘ │   │
│  └─────────────────────────────────────────────────────────────┘   │
│                                                                     │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │ 🔄 Refund Operations                                        │   │
│  │ ──────────────────────────────────────────────────────────── │   │
│  │                                                             │   │
│  │ ┌───────────────────────────────────────────────────────┐ │   │
│  │ │ refundForWeb2User                                     │ │   │
│  │ │ Process refund for Web2 users (off-chain payment)      │ │   │
│  │ │                                                        │ │   │
│  │ │ tokenId: [123________]      ✓ Valid                    │ │   │
│  │ │                                                        │ │   │
│  │ │ Gas Estimate: ~95,000                                 │ │   │
│  │ │ [Execute Transaction]                                │ │   │
│  │ └───────────────────────────────────────────────────────┘ │   │
│  └─────────────────────────────────────────────────────────────┘   │
│                                                                     │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │ 💰 Proceeds Operations                                       │   │
│  │ ──────────────────────────────────────────────────────────── │   │
│  │                                                             │   │
│  │ ┌───────────────────────────────────────────────────────┐ │   │
│  │ │ payProceeds                                            │ │   │
│  │ │ Pay final proceeds for a token                         │ │   │
│  │ │                                                        │ │   │
│  │ │ tokenId: [456________]      ✓ Valid                    │ │   │
│  │ │ isOnchain: [✓] True                                    │ │   │
│  │ │                                                        │ │   │
│  │ │ Gas Estimate: ~85,000                                 │ │   │
│  │ │ [Execute Transaction]                                │ │   │
│  │ └───────────────────────────────────────────────────────┘ │   │
│  └─────────────────────────────────────────────────────────────┘   │
│                                                                     │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │ 🏦 Treasury Operations                                       │   │
│  │ ──────────────────────────────────────────────────────────── │   │
│  │                                                             │   │
│  │ ┌───────────────────────────────────────────────────────┐ │   │
│  │ │ withdraw                                                │ │   │
│  │ │ Withdraw payment tokens from contract                  │ │   │
│  │ │                                                        │ │   │
│  │ │ to: [0x...________________]  ✓ Valid                  │ │   │
│  │ │ amount: [1000000_______]     ✓ Valid                  │ │   │
│  │ │                                                        │ │   │
│  │ │ ⚠️ Warning: dueDate check required                    │ │   │
│  │ │ Gas Estimate: ~65,000                                 │ │   │
│  │ │ [Execute Transaction]                                │ │   │
│  │ └───────────────────────────────────────────────────────┘ │   │
│  │                                                             │   │
│  │ ┌───────────────────────────────────────────────────────┐ │   │
│  │ │ deposit                                                 │ │   │
│  │ │ Deposit payment tokens to contract                     │ │   │
│  │ │                                                        │ │   │
│  │ │ amount: [500000________]     ✓ Valid                    │ │   │
│  │ │                                                        │ │   │
│  │ │ ⚠️ Requires ERC20 approval                             │ │   │
│  │ │ Gas Estimate: ~60,000                                 │ │   │
│  │ │ [Execute Transaction]                                │ │   │
│  │ └───────────────────────────────────────────────────────┘ │   │
│  └─────────────────────────────────────────────────────────────┘   │
│                                                                     │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │ ⚙️ Configuration Updates                                     │   │
│  │ ──────────────────────────────────────────────────────────── │   │
│  │                                                             │   │
│  │ ┌───────────────────────────────────────────────────────┐ │   │
│  │ │ setSaleEnabled                                         │ │   │
│  │ │ Enable or disable public sale                         │ │   │
│  │ │                                                        │ │   │
│  │ │ isEnabled: [✓] True                                  │ │   │
│  │ │                                                        │ │   │
│  │ │ Current: saleEnabled = false                         │ │   │
│  │ │ Gas Estimate: ~45,000                                │ │   │
│  │ │ [Execute Transaction]                                │ │   │
│  │ └───────────────────────────────────────────────────────┘ │   │
│  │                                                             │   │
│  │ ┌───────────────────────────────────────────────────────┐ │   │
│  │ │ setMaxPerWallet                                        │ │   │
│  │ │ Set maximum NFTs per wallet                           │ │   │
│  │ │                                                        │ │   │
│  │ │ newLimit: [5__________]     ✓ Valid                    │ │   │
│  │ │                                                        │ │   │
│  │ │ Current: maxPerWallet = 3                             │ │   │
│  │ │ Gas Estimate: ~45,000                                │ │   │
│  │ │ [Execute Transaction]                                │ │   │
│  │ └───────────────────────────────────────────────────────┘ │   │
│  │                                                             │   │
│  │ ... (diğer configuration fonksiyonları)                    │   │
│  └─────────────────────────────────────────────────────────────┘   │
│                                                                     │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │ 🚨 Emergency Controls                                        │   │
│  │ ──────────────────────────────────────────────────────────── │   │
│  │                                                             │   │
│  │ ┌───────────────────────────────────────────────────────┐ │   │
│  │ │ pause                                                  │ │   │
│  │ │ Pause contract (emergency stop)                       │ │   │
│  │ │                                                        │ │   │
│  │ │ ⚠️ This will stop all user transactions               │ │   │
│  │ │                                                        │ │   │
│  │ │ Gas Estimate: ~30,000                                │ │   │
│  │ │ [Execute Transaction]                                │ │   │
│  │ └───────────────────────────────────────────────────────┘ │   │
│  │                                                             │   │
│  │ ┌───────────────────────────────────────────────────────┐ │   │
│  │ │ unpause                                                │ │   │
│  │ │ Unpause contract (resume operations)                   │ │   │
│  │ │                                                        │ │   │
│  │ │ Gas Estimate: ~30,000                                │ │   │
│  │ │ [Execute Transaction]                                │ │   │
│  │ └───────────────────────────────────────────────────────┘ │   │
│  └─────────────────────────────────────────────────────────────┘   │
│                                                                     │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │ 📜 Transaction History                                       │   │
│  │ ──────────────────────────────────────────────────────────── │   │
│  │ ┌─────────────┬──────────┬──────────┬────────┬────────────┐ │   │
│  │ │ Function     │ Status  │ Hash     │ Time   │ Actions    │ │   │
│  │ ├─────────────┼──────────┼──────────┼────────┼────────────┤ │   │
│  │ │ ownerMint    │ ✅ Success │ 0x1234..│ 10:30  │ [View]     │ │   │
│  │ │ withdraw     │ ⏳ Pending │ 0x5678..│ 10:25  │ [View]     │ │   │
│  │ │ setSale...   │ ❌ Failed  │ 0x9abc..│ 10:20  │ [Retry]    │ │   │
│  │ └─────────────┴──────────┴──────────┴────────┴────────────┘ │   │
│  └─────────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────┘
```

### Komponent Yapısı

#### 1. CategorySection Component

```typescript
// apps/dashboard/components/tx-builder/CategorySection.tsx

interface CategorySectionProps {
  category: FunctionCategory;
  title: string;
  icon: string;
  functions: FunctionDefinition[];
  isCollapsed?: boolean;
}

export function CategorySection({
  category,
  title,
  icon,
  functions,
  isCollapsed = false,
}: CategorySectionProps) {
  const [collapsed, setCollapsed] = useState(isCollapsed);
  
  return (
    <div className="mb-6 border rounded-lg overflow-hidden">
      {/* Category Header - Sticky */}
      <div
        className="sticky top-0 bg-gray-50 border-b p-4 cursor-pointer"
        onClick={() => setCollapsed(!collapsed)}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xl">{icon}</span>
            <h2 className="text-lg font-semibold">{title}</h2>
            <span className="text-sm text-gray-500">
              ({functions.length} functions)
            </span>
          </div>
          <span>{collapsed ? '▼' : '▲'}</span>
        </div>
      </div>
      
      {/* Function Cards */}
      {!collapsed && (
        <div className="p-4 space-y-4">
          {functions.map((func) => (
            <TransactionCard key={func.name} functionDef={func} />
          ))}
        </div>
      )}
    </div>
  );
}
```

#### 2. TransactionCard Component

```typescript
// apps/dashboard/components/tx-builder/TransactionCard.tsx

interface TransactionCardProps {
  functionDef: FunctionDefinition;
}

export function TransactionCard({ functionDef }: TransactionCardProps) {
  const [params, setParams] = useState<Record<string, any>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [gasEstimate, setGasEstimate] = useState<bigint | null>(null);
  const [isExecuting, setIsExecuting] = useState(false);
  const [txStatus, setTxStatus] = useState<'idle' | 'pending' | 'success' | 'error'>('idle');
  const [txHash, setTxHash] = useState<string | null>(null);
  
  const { buildTransaction, sendTransaction } = useTxBuilder();
  const { account } = useAccount();
  
  // Real-time validation
  useEffect(() => {
    validateParams(functionDef, params).then((result) => {
      setErrors(result.errors);
      if (result.valid) {
        estimateGas(functionDef, params).then(setGasEstimate);
      } else {
        setGasEstimate(null);
      }
    });
  }, [params, functionDef]);
  
  const handleExecute = async () => {
    setIsExecuting(true);
    setTxStatus('pending');
    
    try {
      const tx = await buildTransaction(functionDef.name, params);
      const hash = await sendTransaction(tx);
      setTxHash(hash);
      setTxStatus('success');
      // Add to history
      addToHistory({
        functionName: functionDef.name,
        hash,
        status: 'pending',
        timestamp: Date.now(),
      });
    } catch (error) {
      setTxStatus('error');
      console.error(error);
    } finally {
      setIsExecuting(false);
    }
  };
  
  const isValid = Object.keys(errors).length === 0 && gasEstimate !== null;
  
  return (
    <div className="border rounded-lg p-4 bg-white hover:shadow-md transition">
      {/* Function Header */}
      <div className="mb-4">
        <h3 className="font-semibold text-lg">{functionDef.name}</h3>
        <p className="text-sm text-gray-600 mt-1">{functionDef.description}</p>
      </div>
      
      {/* Parameters */}
      <div className="space-y-3 mb-4">
        {functionDef.params.map((param) => (
          <div key={param.name}>
            <label className="block text-sm font-medium mb-1">
              {param.name} <span className="text-gray-500">({param.type})</span>
            </label>
            <ParameterInput
              param={param}
              value={params[param.name]}
              onChange={(value) =>
                setParams({ ...params, [param.name]: value })
              }
              error={errors[param.name]}
            />
            {param.description && (
              <p className="text-xs text-gray-500 mt-1">{param.description}</p>
            )}
          </div>
        ))}
      </div>
      
      {/* Current Contract State (if applicable) */}
      {functionDef.readChecks && (
        <div className="mb-4 p-3 bg-blue-50 rounded text-sm">
          <strong>Current State:</strong>
          <ContractStateDisplay functionName={functionDef.name} />
        </div>
      )}
      
      {/* Gas Estimate */}
      {gasEstimate && (
        <div className="mb-4 text-sm text-gray-600">
          <strong>Gas Estimate:</strong> ~{formatNumber(gasEstimate.toString())}
        </div>
      )}
      
      {/* Warnings */}
      {functionDef.requiresApproval && (
        <div className="mb-4 p-2 bg-yellow-50 border border-yellow-200 rounded text-sm">
          ⚠️ Requires ERC20 approval before execution
        </div>
      )}
      
      {/* Execute Button */}
      <button
        onClick={handleExecute}
        disabled={!isValid || isExecuting || txStatus === 'pending'}
        className={`w-full py-2 px-4 rounded font-medium transition ${
          isValid && !isExecuting
            ? 'bg-blue-600 hover:bg-blue-700 text-white'
            : 'bg-gray-300 text-gray-500 cursor-not-allowed'
        }`}
      >
        {isExecuting || txStatus === 'pending' ? (
          <span className="flex items-center justify-center gap-2">
            <Spinner /> Executing...
          </span>
        ) : txStatus === 'success' ? (
          <span className="flex items-center justify-center gap-2">
            ✅ Success! <a href={`https://sepolia.etherscan.io/tx/${txHash}`} target="_blank" className="underline">View</a>
          </span>
        ) : txStatus === 'error' ? (
          <span>❌ Failed - Click to Retry</span>
        ) : (
          'Execute Transaction'
        )}
      </button>
      
      {/* Transaction Status */}
      {txHash && (
        <div className="mt-2 text-xs">
          <a
            href={`https://sepolia.etherscan.io/tx/${txHash}`}
            target="_blank"
            className="text-blue-600 hover:underline"
          >
            View on Etherscan: {shortenAddress(txHash)}
          </a>
        </div>
      )}
    </div>
  );
}
```

### State Management Güncellemesi

```typescript
// apps/dashboard/lib/tx-builder/state.ts

interface TxBuilderState {
  // Her transaction için ayrı state
  transactions: Record<string, {
    params: Record<string, any>;
    errors: Record<string, string>;
    gasEstimate: bigint | null;
    status: 'idle' | 'pending' | 'success' | 'error';
    txHash: string | null;
  }>;
  
  // Category collapse state
  collapsedCategories: Set<FunctionCategory>;
  
  // Transaction history
  history: TransactionHistoryItem[];
  
  // Actions
  setTransactionParam: (functionName: string, paramName: string, value: any) => void;
  setTransactionStatus: (functionName: string, status: TxStatus, hash?: string) => void;
  toggleCategory: (category: FunctionCategory) => void;
  addToHistory: (item: TransactionHistoryItem) => void;
}
```

### Responsive Tasarım

```typescript
// Mobile için compact görünüm
// Desktop için geniş görünüm
// Tablet için orta görünüm

// CategorySection - responsive
<div className="
  grid
  grid-cols-1
  md:grid-cols-2
  lg:grid-cols-3
  gap-4
">
  {/* Transaction cards */}
</div>
```

### Kullanıcı Deneyimi İyileştirmeleri

1. **Sticky Category Headers**
   - Scroll yaparken kategori başlıkları görünür kalır
   - Hangi kategoride olduğunuzu bilirsiniz

2. **Collapsible Categories**
   - Kategorileri açıp kapatabilirsiniz
   - İhtiyacınız olmayan kategorileri gizleyebilirsiniz
   - Varsayılan olarak tüm kategoriler açık

3. **Real-time Validation**
   - Her parametre girişinde anlık validasyon
   - Hata mesajları parametrenin altında görünür
   - Execute butonu sadece geçerli parametrelerde aktif

4. **Gas Estimation**
   - Parametreler geçerli olduğunda otomatik gas estimate
   - Gas estimate her transaction card'ında gösterilir

5. **Contract State Display**
   - İlgili kontrat state'leri transaction card'ında gösterilir
   - Örnek: `setSaleEnabled` için mevcut `saleEnabled` değeri

6. **Transaction Status**
   - Her transaction kendi status'unu gösterir
   - Pending transaction'lar için polling
   - Success/error durumları net gösterilir

7. **Quick Actions**
   - Transaction history'den retry
   - Etherscan linkleri
   - Copy transaction hash

### Performans Optimizasyonları

1. **Lazy Loading**
   - Kategoriler lazy load edilebilir
   - Sadece görünür transaction card'ları render et

2. **Debounced Validation**
   - Parametre girişinde debounce kullan
   - Her karakter girişinde validation yapma

3. **Memoization**
   - Gas estimation sonuçlarını cache'le
   - Contract state okumalarını cache'le

### Erişilebilirlik (Accessibility)

1. **Keyboard Navigation**
   - Tab ile tüm input'lara erişim
   - Enter ile execute

2. **Screen Reader Support**
   - ARIA labels
   - Role attributes

3. **Focus Management**
   - Transaction execute sonrası focus yönetimi
   - Error durumunda focus hataya

---

**Son Güncelleme:** 11 Şubat 2026  
**Hazırlayan:** AI Assistant  
**Versiyon:** 1.1
