# Faz 5 – Safe Wallet Management Interface
## ArtSenseV2 Admin Dashboard – Safe Multisig Wallet Yönetim Arayüzü

**Tarih:** 12 Şubat 2026  
**Versiyon:** 1.0  
**Durum:** Planlama ve Tasarım Aşaması  
**Önkoşul:** Faz 4.3 tamamlanmış olmalı

---

## 📋 İçindekiler

1. [Genel Bakış](#genel-bakış)
2. [Hedefler ve Kapsam](#hedefler-ve-kapsam)
3. [Safe Wallet Creation](#safe-wallet-creation)
4. [Signer Yönetimi](#signer-yönetimi)
5. [Asset Yönetimi](#asset-yönetimi)
6. [Transaction Yönetimi](#transaction-yönetimi)
7. [ERC20 Transfer ve Approve](#erc20-transfer-ve-approve)
8. [Transaction History](#transaction-history)
9. [Settings ve Advanced Options](#settings-ve-advanced-options)
10. [Teknik Mimari](#teknik-mimari)
11. [UI/UX Tasarımı](#uiux-tasarımı)
12. [Implementasyon Adımları](#implementasyon-adımları)
13. [Test Senaryoları](#test-senaryoları)

---

## 🎯 Genel Bakış

### Hedef

ArtSenseV2 Admin Dashboard'a **tam bir Safe multisig wallet yönetim arayüzü** eklemek. Safe'in kendi web arayüzüne benzer, ancak ArtSenseV2'e özel özellikler içeren bir deneyim sunmak.

### Temel Prensipler

1. **Comprehensive Wallet Management**: Safe wallet'ın tüm yönetim işlemleri tek bir yerde
2. **User-Friendly Interface**: Safe'in kendi arayüzüne benzer, sezgisel kullanım
3. **ArtSenseV2 Integration**: ArtSenseV2 kontratına özel transaction'lar için optimize edilmiş
4. **Real-time Updates**: Tüm değişiklikler gerçek zamanlı güncellenir
5. **Security First**: Tüm kritik işlemler multisig ile korunur

### Kullanıcı Senaryoları

1. **Safe Wallet Creation**: Yeni bir Safe wallet oluşturma
2. **Signer Management**: Owner ekleme/çıkarma, threshold değiştirme
3. **Asset Viewing**: ETH ve ERC20 token balance'larını görüntüleme
4. **Transaction Building**: Custom transaction'lar oluşturma
5. **ERC20 Operations**: Token transfer ve approve işlemleri
6. **Transaction History**: Tüm transaction'ları görüntüleme ve filtreleme
7. **Settings**: Safe wallet ayarlarını yönetme

---

## 🎯 Hedefler ve Kapsam

### Faz 5 Kapsamı

#### ✅ Dahil Olan Özellikler

1. **Safe Wallet Creation**
   - Safe Factory kullanarak yeni Safe wallet oluşturma
   - Signer ve threshold konfigürasyonu
   - Deploy ve verification

2. **Signer Management**
   - Owner ekleme (multisig transaction)
   - Owner çıkarma (multisig transaction)
   - Threshold değiştirme (multisig transaction)
   - Owner listesi görüntüleme

3. **Asset Management**
   - ETH balance görüntüleme
   - ERC20 token balance'ları (tüm tokenlar)
   - Token listesi ve filtreleme
   - Token detayları (symbol, decimals, contract address)

4. **Transaction Building**
   - Custom transaction builder
   - To address, value, calldata input
   - Gas estimation
   - Transaction preview

5. **ERC20 Operations**
   - ERC20 token transfer (multisig)
   - ERC20 approve (multisig)
   - Approve amount görüntüleme
   - Token allowance yönetimi

6. **Transaction History**
   - Tüm Safe transaction'ları (pending, executed, failed)
   - Filtreleme (status, date, function)
   - Detaylı transaction görüntüleme
   - Etherscan linkleri

7. **Settings**
   - Safe wallet bilgileri
   - Network bilgisi
   - Advanced options
   - Export/import settings

#### ❌ Dahil Olmayan Özellikler (Gelecek Fazlar)

- Safe wallet recovery
- Social recovery
- Module yönetimi (Guard, Fallback Handler)
- Batch transaction'lar (multi-call)
- Scheduled transaction'lar
- Transaction simulation (Tenderly)

---

## 🏗️ Safe Wallet Creation

### Safe Factory Entegrasyonu

```typescript
// apps/dashboard/lib/safe/factory.ts

import SafeFactory from '@safe-global/safe-core-sdk';
import { EthersAdapter } from '@safe-global/safe-ethers-lib';
import { ethers } from 'ethers';

export async function createSafeWallet(
  signer: ethers.Signer,
  owners: string[],
  threshold: number
): Promise<string> {
  const ethAdapter = new EthersAdapter({
    ethers,
    signerOrProvider: signer,
  });

  const safeFactory = await SafeFactory.init({ ethAdapter });
  
  const safeAccountConfig = {
    owners,
    threshold,
  };

  const safeSdk = await safeFactory.deploySafe({ safeAccountConfig });
  const safeAddress = await safeSdk.getAddress();

  return safeAddress;
}
```

### Wallet Creation UI Flow

```
1. User clicks "Create Safe Wallet"
2. Enter owners (3 addresses)
3. Set threshold (2/3)
4. Review configuration
5. Deploy Safe wallet
6. Verify deployment
7. Save Safe address
8. Transfer ownership (if needed)
```

### CreateSafeWallet Component

```typescript
// apps/dashboard/components/wallet/CreateSafeWallet.tsx

export function CreateSafeWallet() {
  const [owners, setOwners] = useState<string[]>(['', '', '']);
  const [threshold, setThreshold] = useState(2);
  const [isDeploying, setIsDeploying] = useState(false);

  const handleCreate = async () => {
    setIsDeploying(true);
    try {
      const safeAddress = await createSafeWallet(
        signer,
        owners.filter(o => o !== ''),
        threshold
      );
      // Save to config
      await saveSafeAddress(safeAddress);
      // Show success
    } catch (error) {
      // Show error
    } finally {
      setIsDeploying(false);
    }
  };

  return (
    <div className="border rounded-lg p-6">
      <h2 className="text-xl font-semibold mb-4">Create Safe Wallet</h2>
      
      {/* Owners Input */}
      <div className="space-y-2 mb-4">
        <label className="block text-sm font-medium">Owners</label>
        {owners.map((owner, index) => (
          <input
            key={index}
            type="text"
            value={owner}
            onChange={(e) => {
              const newOwners = [...owners];
              newOwners[index] = e.target.value;
              setOwners(newOwners);
            }}
            placeholder="0x..."
            className="w-full border rounded px-3 py-2"
          />
        ))}
        <button
          onClick={() => setOwners([...owners, ''])}
          className="text-sm text-blue-600 hover:underline"
        >
          + Add Owner
        </button>
      </div>

      {/* Threshold */}
      <div className="mb-4">
        <label className="block text-sm font-medium mb-2">
          Threshold: {threshold}/{owners.filter(o => o !== '').length}
        </label>
        <input
          type="range"
          min="1"
          max={owners.filter(o => o !== '').length}
          value={threshold}
          onChange={(e) => setThreshold(Number(e.target.value))}
          className="w-full"
        />
      </div>

      {/* Deploy Button */}
      <button
        onClick={handleCreate}
        disabled={isDeploying || owners.filter(o => o !== '').length < 2}
        className="w-full bg-blue-600 text-white py-2 px-4 rounded hover:bg-blue-700 disabled:bg-gray-300"
      >
        {isDeploying ? 'Deploying...' : 'Create Safe Wallet'}
      </button>
    </div>
  );
}
```

---

## 👥 Signer Yönetimi

### Add Owner Transaction

```typescript
// apps/dashboard/lib/safe/owners.ts

export async function addOwner(
  safeSdk: Safe,
  newOwner: string
): Promise<string> {
  // Safe SDK ile owner ekleme transaction'ı oluştur
  const safeTransaction = await safeSdk.createAddOwnerTx({
    ownerAddress: newOwner,
  });

  // Transaction hash'i döndür (proposal için)
  const safeTxHash = await safeSdk.getTransactionHash(safeTransaction);
  return safeTxHash;
}
```

### Remove Owner Transaction

```typescript
export async function removeOwner(
  safeSdk: Safe,
  ownerToRemove: string,
  newThreshold?: number
): Promise<string> {
  const safeTransaction = await safeSdk.createRemoveOwnerTx({
    ownerAddress: ownerToRemove,
    threshold: newThreshold, // Threshold'u da güncelle (opsiyonel)
  });

  const safeTxHash = await safeSdk.getTransactionHash(safeTransaction);
  return safeTxHash;
}
```

### Change Threshold Transaction

```typescript
export async function changeThreshold(
  safeSdk: Safe,
  newThreshold: number
): Promise<string> {
  const safeTransaction = await safeSdk.createChangeThresholdTx({
    threshold: newThreshold,
  });

  const safeTxHash = await safeSdk.getTransactionHash(safeTransaction);
  return safeTxHash;
}
```

### SafeOwners Component (Geliştirilmiş)

```typescript
// apps/dashboard/components/wallet/SafeOwners.tsx

export function SafeOwners({ safeAddress }: { safeAddress: string }) {
  const { owners, threshold, currentSigner } = useSafeOwners(safeAddress);
  const [showAddOwner, setShowAddOwner] = useState(false);
  const [showRemoveOwner, setShowRemoveOwner] = useState(false);
  const [showChangeThreshold, setShowChangeThreshold] = useState(false);

  const handleAddOwner = async (newOwner: string) => {
    // Create add owner transaction
    const safeTxHash = await addOwner(safeSdk, newOwner);
    // Propose transaction
    await proposeSafeTransaction(safeTxHash);
    setShowAddOwner(false);
  };

  const handleRemoveOwner = async (ownerToRemove: string) => {
    // Create remove owner transaction
    const safeTxHash = await removeOwner(safeSdk, ownerToRemove);
    // Propose transaction
    await proposeSafeTransaction(safeTxHash);
    setShowRemoveOwner(false);
  };

  const handleChangeThreshold = async (newThreshold: number) => {
    // Create change threshold transaction
    const safeTxHash = await changeThreshold(safeSdk, newThreshold);
    // Propose transaction
    await proposeSafeTransaction(safeTxHash);
    setShowChangeThreshold(false);
  };

  return (
    <div className="border rounded-lg p-6">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold">Owners & Threshold</h3>
        <div className="flex gap-2">
          <button
            onClick={() => setShowAddOwner(true)}
            className="px-3 py-1 bg-blue-600 text-white rounded text-sm hover:bg-blue-700"
          >
            Add Owner
          </button>
          <button
            onClick={() => setShowChangeThreshold(true)}
            className="px-3 py-1 border rounded text-sm hover:bg-gray-50"
          >
            Change Threshold
          </button>
        </div>
      </div>

      {/* Owners List */}
      <div className="space-y-2 mb-4">
        {owners.map((owner) => (
          <div
            key={owner}
            className="flex items-center justify-between p-3 border rounded"
          >
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm">{shortenAddress(owner)}</span>
              {owner.toLowerCase() === currentSigner?.toLowerCase() && (
                <span className="px-2 py-0.5 bg-blue-100 text-blue-800 rounded text-xs">
                  You
                </span>
              )}
            </div>
            {owners.length > 1 && owner.toLowerCase() !== currentSigner?.toLowerCase() && (
              <button
                onClick={() => handleRemoveOwner(owner)}
                className="text-red-600 hover:text-red-700 text-sm"
              >
                Remove
              </button>
            )}
          </div>
        ))}
      </div>

      {/* Threshold Display */}
      <div className="border-t pt-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm text-gray-600">Threshold</p>
            <p className="text-lg font-semibold">
              {threshold}/{owners.length} signatures required
            </p>
          </div>
        </div>
      </div>

      {/* Modals */}
      {showAddOwner && (
        <AddOwnerModal
          onClose={() => setShowAddOwner(false)}
          onAdd={handleAddOwner}
        />
      )}
      {showRemoveOwner && (
        <RemoveOwnerModal
          onClose={() => setShowRemoveOwner(false)}
          onRemove={handleRemoveOwner}
        />
      )}
      {showChangeThreshold && (
        <ChangeThresholdModal
          currentThreshold={threshold}
          maxThreshold={owners.length}
          onClose={() => setShowChangeThreshold(false)}
          onChange={handleChangeThreshold}
        />
      )}
    </div>
  );
}
```

---

## 💰 Asset Yönetimi

### Asset Listesi

```typescript
// apps/dashboard/lib/safe/assets.ts

export interface SafeAsset {
  address: string;
  symbol: string;
  name: string;
  decimals: number;
  balance: bigint;
  balanceFormatted: string;
  logoURI?: string;
}

export async function getSafeAssets(
  safeAddress: string,
  chainId: number
): Promise<SafeAsset[]> {
  const assets: SafeAsset[] = [];

  // 1. Native token (ETH)
  const ethBalance = await provider.getBalance(safeAddress);
  assets.push({
    address: '0x0000000000000000000000000000000000000000',
    symbol: 'ETH',
    name: 'Ethereum',
    decimals: 18,
    balance: ethBalance,
    balanceFormatted: formatEther(ethBalance),
  });

  // 2. ERC20 tokens (known tokens + custom)
  const knownTokens = await getKnownTokens(chainId);
  const customTokens = await getCustomTokens(safeAddress);

  for (const token of [...knownTokens, ...customTokens]) {
    const balance = await getTokenBalance(safeAddress, token.address);
    assets.push({
      address: token.address,
      symbol: token.symbol,
      name: token.name,
      decimals: token.decimals,
      balance,
      balanceFormatted: formatUnits(balance, token.decimals),
      logoURI: token.logoURI,
    });
  }

  return assets;
}
```

### SafeAssets Component

```typescript
// apps/dashboard/components/wallet/SafeAssets.tsx

export function SafeAssets({ safeAddress }: { safeAddress: string }) {
  const { assets, isLoading } = useSafeAssets(safeAddress);
  const [searchQuery, setSearchQuery] = useState('');

  const filteredAssets = assets.filter(
    (asset) =>
      asset.symbol.toLowerCase().includes(searchQuery.toLowerCase()) ||
      asset.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="border rounded-lg p-6">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold">Assets</h3>
        <input
          type="text"
          placeholder="Search assets..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="border rounded px-3 py-1 text-sm"
        />
      </div>

      {isLoading ? (
        <div className="text-center py-8 text-gray-500">Loading assets...</div>
      ) : (
        <div className="space-y-2">
          {filteredAssets.map((asset) => (
            <div
              key={asset.address}
              className="flex items-center justify-between p-3 border rounded hover:bg-gray-50"
            >
              <div className="flex items-center gap-3">
                {asset.logoURI ? (
                  <img src={asset.logoURI} alt={asset.symbol} className="w-8 h-8" />
                ) : (
                  <div className="w-8 h-8 bg-gray-200 rounded-full" />
                )}
                <div>
                  <p className="font-medium">{asset.symbol}</p>
                  <p className="text-sm text-gray-600">{asset.name}</p>
                </div>
              </div>
              <div className="text-right">
                <p className="font-semibold">{asset.balanceFormatted}</p>
                <p className="text-xs text-gray-500">
                  {formatUSD(asset.balance, asset.decimals, asset.symbol)}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
```

---

## 🔄 Transaction Yönetimi

### Custom Transaction Builder

```typescript
// apps/dashboard/lib/safe/transaction-builder.ts

export interface CustomTransaction {
  to: string;
  value: string; // Wei
  data: string; // Calldata
  operation: 0 | 1; // CALL or DELEGATECALL
}

export async function buildCustomTransaction(
  safeSdk: Safe,
  tx: CustomTransaction
): Promise<string> {
  const safeTransaction = await safeSdk.createTransaction({
    safeTransactionData: {
      to: tx.to as `0x${string}`,
      value: tx.value,
      data: tx.data as `0x${string}`,
      operation: tx.operation,
    },
  });

  const safeTxHash = await safeSdk.getTransactionHash(safeTransaction);
  return safeTxHash;
}
```

### TransactionBuilder Component

```typescript
// apps/dashboard/components/wallet/TransactionBuilder.tsx

export function TransactionBuilder({ safeAddress }: { safeAddress: string }) {
  const [to, setTo] = useState('');
  const [value, setValue] = useState('');
  const [data, setData] = useState('');
  const [operation, setOperation] = useState<0 | 1>(0);

  const handleBuild = async () => {
    const customTx: CustomTransaction = {
      to,
      value: parseEther(value).toString(),
      data: data || '0x',
      operation,
    };

    const safeTxHash = await buildCustomTransaction(safeSdk, customTx);
    await proposeSafeTransaction(safeTxHash);
  };

  return (
    <div className="border rounded-lg p-6">
      <h3 className="text-lg font-semibold mb-4">Build Transaction</h3>
      
      <div className="space-y-4">
        <div>
          <label className="block text-sm font-medium mb-1">To Address</label>
          <input
            type="text"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="0x..."
            className="w-full border rounded px-3 py-2 font-mono text-sm"
          />
        </div>

        <div>
          <label className="block text-sm font-medium mb-1">Value (ETH)</label>
          <input
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="0.0"
            className="w-full border rounded px-3 py-2"
          />
        </div>

        <div>
          <label className="block text-sm font-medium mb-1">Calldata (hex)</label>
          <textarea
            value={data}
            onChange={(e) => setData(e.target.value)}
            placeholder="0x..."
            className="w-full border rounded px-3 py-2 font-mono text-sm"
            rows={4}
          />
        </div>

        <div>
          <label className="block text-sm font-medium mb-1">Operation</label>
          <select
            value={operation}
            onChange={(e) => setOperation(Number(e.target.value) as 0 | 1)}
            className="w-full border rounded px-3 py-2"
          >
            <option value={0}>CALL</option>
            <option value={1}>DELEGATECALL</option>
          </select>
        </div>

        <button
          onClick={handleBuild}
          className="w-full bg-blue-600 text-white py-2 px-4 rounded hover:bg-blue-700"
        >
          Build & Propose Transaction
        </button>
      </div>
    </div>
  );
}
```

---

## 💸 ERC20 Transfer ve Approve

### ERC20 Transfer Transaction

```typescript
// apps/dashboard/lib/safe/erc20.ts

export async function buildERC20Transfer(
  safeSdk: Safe,
  tokenAddress: string,
  to: string,
  amount: bigint
): Promise<string> {
  // ERC20 transfer calldata
  const erc20Interface = new ethers.Interface([
    'function transfer(address to, uint256 amount) returns (bool)',
  ]);

  const data = erc20Interface.encodeFunctionData('transfer', [to, amount]);

  const safeTransaction = await safeSdk.createTransaction({
    safeTransactionData: {
      to: tokenAddress as `0x${string}`,
      value: '0',
      data: data as `0x${string}`,
      operation: 0, // CALL
    },
  });

  const safeTxHash = await safeSdk.getTransactionHash(safeTransaction);
  return safeTxHash;
}
```

### ERC20 Approve Transaction

```typescript
export async function buildERC20Approve(
  safeSdk: Safe,
  tokenAddress: string,
  spender: string,
  amount: bigint
): Promise<string> {
  const erc20Interface = new ethers.Interface([
    'function approve(address spender, uint256 amount) returns (bool)',
  ]);

  const data = erc20Interface.encodeFunctionData('approve', [spender, amount]);

  const safeTransaction = await safeSdk.createTransaction({
    safeTransactionData: {
      to: tokenAddress as `0x${string}`,
      value: '0',
      data: data as `0x${string}`,
      operation: 0,
    },
  });

  const safeTxHash = await safeSdk.getTransactionHash(safeTransaction);
  return safeTxHash;
}
```

### ERC20Transfer Component

```typescript
// apps/dashboard/components/wallet/ERC20Transfer.tsx

export function ERC20Transfer({
  tokenAddress,
  safeAddress,
}: {
  tokenAddress: string;
  safeAddress: string;
}) {
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const { balance, decimals, symbol } = useTokenInfo(tokenAddress, safeAddress);

  const handleTransfer = async () => {
    const amountBigInt = parseUnits(amount, decimals);
    const safeTxHash = await buildERC20Transfer(
      safeSdk,
      tokenAddress,
      to,
      amountBigInt
    );
    await proposeSafeTransaction(safeTxHash);
  };

  return (
    <div className="border rounded-lg p-6">
      <h3 className="text-lg font-semibold mb-4">Transfer {symbol}</h3>
      
      <div className="space-y-4">
        <div>
          <label className="block text-sm font-medium mb-1">To Address</label>
          <input
            type="text"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="0x..."
            className="w-full border rounded px-3 py-2 font-mono text-sm"
          />
        </div>

        <div>
          <label className="block text-sm font-medium mb-1">Amount</label>
          <div className="flex gap-2">
            <input
              type="text"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.0"
              className="flex-1 border rounded px-3 py-2"
            />
            <button
              onClick={() => setAmount(formatUnits(balance, decimals))}
              className="px-3 py-2 border rounded text-sm hover:bg-gray-50"
            >
              Max
            </button>
          </div>
          <p className="text-xs text-gray-500 mt-1">
            Balance: {formatUnits(balance, decimals)} {symbol}
          </p>
        </div>

        <button
          onClick={handleTransfer}
          disabled={!to || !amount || parseUnits(amount, decimals) > balance}
          className="w-full bg-blue-600 text-white py-2 px-4 rounded hover:bg-blue-700 disabled:bg-gray-300"
        >
          Build & Propose Transfer
        </button>
      </div>
    </div>
  );
}
```

### ERC20Approve Component

```typescript
// apps/dashboard/components/wallet/ERC20Approve.tsx

export function ERC20Approve({
  tokenAddress,
  safeAddress,
}: {
  tokenAddress: string;
  safeAddress: string;
}) {
  const [spender, setSpender] = useState('');
  const [amount, setAmount] = useState('');
  const { allowance, decimals, symbol } = useTokenAllowance(
    tokenAddress,
    safeAddress,
    spender
  );

  const handleApprove = async () => {
    const amountBigInt = amount === 'MAX'
      ? ethers.MaxUint256
      : parseUnits(amount, decimals);
    
    const safeTxHash = await buildERC20Approve(
      safeSdk,
      tokenAddress,
      spender,
      amountBigInt
    );
    await proposeSafeTransaction(safeTxHash);
  };

  return (
    <div className="border rounded-lg p-6">
      <h3 className="text-lg font-semibold mb-4">Approve {symbol}</h3>
      
      <div className="space-y-4">
        <div>
          <label className="block text-sm font-medium mb-1">Spender Address</label>
          <input
            type="text"
            value={spender}
            onChange={(e) => setSpender(e.target.value)}
            placeholder="0x..."
            className="w-full border rounded px-3 py-2 font-mono text-sm"
          />
        </div>

        <div>
          <label className="block text-sm font-medium mb-1">Amount</label>
          <div className="flex gap-2">
            <input
              type="text"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.0 or MAX"
              className="flex-1 border rounded px-3 py-2"
            />
            <button
              onClick={() => setAmount('MAX')}
              className="px-3 py-2 border rounded text-sm hover:bg-gray-50"
            >
              MAX
            </button>
          </div>
          <p className="text-xs text-gray-500 mt-1">
            Current Allowance: {formatUnits(allowance, decimals)} {symbol}
          </p>
        </div>

        <button
          onClick={handleApprove}
          disabled={!spender || !amount}
          className="w-full bg-blue-600 text-white py-2 px-4 rounded hover:bg-blue-700 disabled:bg-gray-300"
        >
          Build & Propose Approve
        </button>
      </div>
    </div>
  );
}
```

---

## 📜 Transaction History

### Transaction History Component (Geliştirilmiş)

```typescript
// apps/dashboard/components/wallet/SafeTransactions.tsx

export function SafeTransactions({ safeAddress }: { safeAddress: string }) {
  const { proposals, executed, failed } = useSafeTransactions(safeAddress);
  const [filter, setFilter] = useState<'all' | 'pending' | 'executed' | 'failed'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredTransactions = useMemo(() => {
    let txs = [];
    if (filter === 'all' || filter === 'pending') {
      txs = [...txs, ...proposals];
    }
    if (filter === 'all' || filter === 'executed') {
      txs = [...txs, ...executed];
    }
    if (filter === 'all' || filter === 'failed') {
      txs = [...txs, ...failed];
    }

    if (searchQuery) {
      txs = txs.filter(
        (tx) =>
          tx.functionName?.toLowerCase().includes(searchQuery.toLowerCase()) ||
          tx.hash.toLowerCase().includes(searchQuery.toLowerCase())
      );
    }

    return txs.sort((a, b) => b.timestamp - a.timestamp);
  }, [proposals, executed, failed, filter, searchQuery]);

  return (
    <div className="border rounded-lg p-6">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold">Transaction History</h3>
        <div className="flex gap-2">
          <input
            type="text"
            placeholder="Search..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="border rounded px-3 py-1 text-sm"
          />
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as any)}
            className="border rounded px-3 py-1 text-sm"
          >
            <option value="all">All</option>
            <option value="pending">Pending</option>
            <option value="executed">Executed</option>
            <option value="failed">Failed</option>
          </select>
        </div>
      </div>

      <div className="space-y-3">
        {filteredTransactions.map((tx) => (
          <TransactionCard key={tx.hash || tx.safeTxHash} transaction={tx} />
        ))}
      </div>
    </div>
  );
}
```

---

## ⚙️ Settings ve Advanced Options

### SafeSettings Component

```typescript
// apps/dashboard/components/wallet/SafeSettings.tsx

export function SafeSettings({ safeAddress }: { safeAddress: string }) {
  const { safeInfo } = useSafeInfo(safeAddress);

  return (
    <div className="border rounded-lg p-6">
      <h3 className="text-lg font-semibold mb-4">Settings</h3>
      
      <div className="space-y-4">
        <div>
          <label className="block text-sm font-medium mb-1">Safe Address</label>
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm">{safeAddress}</span>
            <button className="text-blue-600 hover:underline text-sm">
              Copy
            </button>
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium mb-1">Network</label>
          <span className="text-sm">Sepolia</span>
        </div>

        <div>
          <label className="block text-sm font-medium mb-1">Version</label>
          <span className="text-sm">{safeInfo.version}</span>
        </div>

        <div>
          <label className="block text-sm font-medium mb-1">Nonce</label>
          <span className="text-sm">{safeInfo.nonce}</span>
        </div>

        <div className="border-t pt-4">
          <h4 className="font-medium mb-2">Advanced</h4>
          <div className="space-y-2">
            <button className="w-full text-left px-3 py-2 border rounded hover:bg-gray-50 text-sm">
              Export Safe Configuration
            </button>
            <button className="w-full text-left px-3 py-2 border rounded hover:bg-gray-50 text-sm">
              View on Safe App
            </button>
            <button className="w-full text-left px-3 py-2 border rounded hover:bg-gray-50 text-sm text-red-600">
              Disconnect Safe Wallet
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
```

---

## 🏗️ Teknik Mimari

### Yeni Dosya Yapısı

```
apps/dashboard/
├── app/
│   └── wallet/
│       └── page.tsx                     # Wallet sayfası
├── lib/
│   ├── safe/
│   │   ├── factory.ts                  # Safe wallet creation
│   │   ├── owners.ts                   # Owner management
│   │   ├── assets.ts                   # Asset management
│   │   ├── transaction-builder.ts     # Custom transaction builder
│   │   ├── erc20.ts                    # ERC20 operations
│   │   └── ... (Faz 4.3'ten mevcut dosyalar)
│   └── hooks/
│       ├── useSafeAssets.ts            # Asset listesi hook'u
│       ├── useSafeOwners.ts            # Owner yönetimi hook'u
│       ├── useTokenInfo.ts             # Token bilgisi hook'u
│       └── ... (Faz 4.3'ten mevcut hook'lar)
└── components/
    └── wallet/
        ├── CreateSafeWallet.tsx         # Safe wallet creation
        ├── SafeOwners.tsx               # Owner yönetimi (geliştirilmiş)
        ├── SafeAssets.tsx               # Asset listesi
        ├── TransactionBuilder.tsx       # Custom transaction builder
        ├── ERC20Transfer.tsx            # ERC20 transfer
        ├── ERC20Approve.tsx             # ERC20 approve
        ├── SafeTransactions.tsx          # Transaction history (geliştirilmiş)
        ├── SafeSettings.tsx              # Settings
        └── SafeWalletOverview.tsx        # Overview (Faz 4.3'ten)
```

---

## 🎨 UI/UX Tasarımı

### Wallet Sayfası Yapısı

```
┌─────────────────────────────────────────────────────────────────┐
│  Wallet - Safe Multisig                                        │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  ┌─────────────────────────────────────────────────────────┐ │
│  │ Safe Wallet Overview                                     │ │
│  │ ──────────────────────────────────────────────────────── │ │
│  │ Safe Address: 0x1234...5678                             │ │
│  │ Network: Sepolia                                         │ │
│  │                                                           │ │
│  │ Balance: 1.5 ETH                                          │ │
│  │ Payment Token: 1,000,000 USDC                           │ │
│  │                                                           │ │
│  │ Owners: 3 | Threshold: 2/3                               │ │
│  └─────────────────────────────────────────────────────────┘ │
│                                                                 │
│  ┌─────────────────────────────────────────────────────────┐ │
│  │ Assets                                                   │ │
│  │ ──────────────────────────────────────────────────────── │ │
│  │ [Search assets...]                                       │ │
│  │                                                           │ │
│  │ ETH           1.5 ETH                                    │ │
│  │ USDC          1,000,000 USDC                            │ │
│  │ DAI           500 DAI                                    │ │
│  └─────────────────────────────────────────────────────────┘ │
│                                                                 │
│  ┌─────────────────────────────────────────────────────────┐ │
│  │ Quick Actions                                            │ │
│  │ ──────────────────────────────────────────────────────── │ │
│  │ [Transfer ETH] [Transfer Token] [Approve Token]         │ │
│  │ [Build Transaction]                                      │ │
│  └─────────────────────────────────────────────────────────┘ │
│                                                                 │
│  ┌─────────────────────────────────────────────────────────┐ │
│  │ Pending Transactions (3)                                │ │
│  │ ──────────────────────────────────────────────────────── │ │
│  │ [SafeProposalCard'lar]                                  │ │
│  └─────────────────────────────────────────────────────────┘ │
│                                                                 │
│  ┌─────────────────────────────────────────────────────────┐ │
│  │ Transaction History                                      │ │
│  │ ──────────────────────────────────────────────────────── │ │
│  │ [Filter: All] [Search...]                               │ │
│  │ [Transaction listesi]                                   │ │
│  └─────────────────────────────────────────────────────────┘ │
│                                                                 │
│  ┌─────────────────────────────────────────────────────────┐ │
│  │ Owners & Settings                                        │ │
│  │ ──────────────────────────────────────────────────────── │ │
│  │ [Owner listesi] [Add Owner] [Change Threshold]          │ │
│  │ [Settings]                                               │ │
│  └─────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────┘
```

---

## 📋 Implementasyon Adımları

### Faz 5.1: Safe Wallet Creation (1 Hafta)

**Görevler:**
1. Safe Factory entegrasyonu
2. `CreateSafeWallet` component'i
3. Wallet creation flow
4. Deployment verification

**Test Senaryoları:**
- Safe wallet oluşturma
- Owner ve threshold konfigürasyonu
- Deployment verification

### Faz 5.2: Signer Yönetimi (1 Hafta)

**Görevler:**
1. Add owner transaction logic
2. Remove owner transaction logic
3. Change threshold transaction logic
4. `SafeOwners` component geliştirmesi
5. Modal'lar (Add/Remove/Change)

**Test Senaryoları:**
- Owner ekleme
- Owner çıkarma
- Threshold değiştirme

### Faz 5.3: Asset Yönetimi (1 Hafta)

**Görevler:**
1. Asset listesi hook'u (`useSafeAssets`)
2. Token bilgisi hook'u (`useTokenInfo`)
3. `SafeAssets` component'i
4. Asset filtreleme ve arama

**Test Senaryoları:**
- ETH balance görüntüleme
- ERC20 token balance'ları
- Token listesi ve filtreleme

### Faz 5.4: Transaction Builder ve ERC20 Operations (1 Hafta)

**Görevler:**
1. Custom transaction builder
2. ERC20 transfer logic
3. ERC20 approve logic
4. `TransactionBuilder` component'i
5. `ERC20Transfer` component'i
6. `ERC20Approve` component'i

**Test Senaryoları:**
- Custom transaction oluşturma
- ERC20 transfer
- ERC20 approve

### Faz 5.5: Transaction History ve Settings (1 Hafta)

**Görevler:**
1. Transaction history geliştirmesi
2. Filtreleme ve arama
3. `SafeSettings` component'i
4. Advanced options

**Test Senaryoları:**
- Transaction history görüntüleme
- Filtreleme ve arama
- Settings yönetimi

### Faz 5.6: UI Polish ve Testing (1 Hafta)

**Görevler:**
1. UI/UX iyileştirmeleri
2. Loading states
3. Error handling
4. E2E testler
5. Dokümantasyon

**Test Senaryoları:**
- End-to-end wallet management flow
- Error scenarios
- Edge cases

---

## 🧪 Test Senaryoları

### Senaryo 1: Safe Wallet Creation

**Adımlar:**
1. Wallet sayfasına git
2. "Create Safe Wallet" butonuna tıkla
3. 3 owner address'i gir
4. Threshold'u 2/3 olarak ayarla
5. "Create Safe Wallet" butonuna tıkla
6. MetaMask'te deploy transaction'ını onayla

**Beklenen Sonuç:**
- Safe wallet deploy edilir
- Safe address gösterilir
- Wallet overview'da yeni Safe görünür

### Senaryo 2: Owner Ekleme

**Adımlar:**
1. Safe wallet'a bağlan
2. "Owners & Settings" bölümüne git
3. "Add Owner" butonuna tıkla
4. Yeni owner address'i gir
5. "Propose Transaction" butonuna tıkla
6. Diğer signer'lar imzalasın
7. Transaction execute edilsin

**Beklenen Sonuç:**
- Owner ekleme transaction'ı oluşturulur
- Multisig ile onaylanır
- Yeni owner listeye eklenir

### Senaryo 3: ERC20 Transfer

**Adımlar:**
1. Safe wallet'a bağlan
2. Assets bölümünde bir token seç
3. "Transfer" butonuna tıkla
4. To address ve amount gir
5. "Build & Propose Transfer" butonuna tıkla
6. Multisig ile onaylan ve execute et

**Beklenen Sonuç:**
- ERC20 transfer transaction'ı oluşturulur
- Multisig ile onaylanır
- Token transfer edilir
- Balance güncellenir

### Senaryo 4: Transaction History

**Adımlar:**
1. Safe wallet'a bağlan
2. Transaction History bölümüne git
3. Filtreleme yap (executed)
4. Arama yap (function name)

**Beklenen Sonuç:**
- Transaction'lar listelenir
- Filtreleme çalışır
- Arama çalışır
- Detaylı bilgiler görüntülenir

---

## 🎯 Sonuç

Bu doküman, ArtSenseV2 Admin Dashboard'a **tam bir Safe multisig wallet yönetim arayüzü** eklemek için detaylı bir plan sunmaktadır. Faz 5 ile:

1. ✅ Safe wallet creation
2. ✅ Signer yönetimi (add/remove/change threshold)
3. ✅ Asset yönetimi (ETH, ERC20 tokens)
4. ✅ Custom transaction builder
5. ✅ ERC20 transfer ve approve
6. ✅ Transaction history ve filtreleme
7. ✅ Settings ve advanced options

**Sonraki Adım**: Faz 4.3 tamamlandıktan sonra Faz 5 implementasyonuna başlamak.

---

**Son Güncelleme:** 12 Şubat 2026  
**Hazırlayan:** AI Assistant  
**Versiyon:** 1.0
