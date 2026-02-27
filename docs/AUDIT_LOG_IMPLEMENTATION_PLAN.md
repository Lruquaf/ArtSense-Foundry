# Audit Log Implementasyon Planı: Adım Adım Detaylı Kılavuz

**Tarih:** 25 Şubat 2025  
**Amaç:** Actions sayfasındaki tx history akışlarını veritabanı tabanlı audit log sistemine dönüştürmek için adım adım implementasyon planı.  
**Kod değişikliği yapılmamıştır; sadece planlama ve teknik taslak sunulmaktadır.**

---

## 1. Genel Bakış ve Gereksinimler

### 1.1 Hedef

- **Mevcut localStorage tabanlı tx history** kaldırılacak.
- Yerine **veritabanı tabanlı audit log** sistemi:
  - Sadece **frontend'de yapılan** EOA ve Safe işlemleri kaydedilecek.
  - Her işlem öncesi **modal** açılacak; executor **açıklama/not** ekleyebilecek.
  - Kontrat **name** ve **symbol** bilgisi veri yapısına dahil; arayüzde önemli gösterim alanları.
  - Safe işlemlerinde **işlem tipi** (proposal, sign, execute) ve **Safe tx ID** ön plana çıkarılacak.
  - Status: **pending** (bekleyen), **success** (başarılı), **fail** (başarısız).

### 1.2 Temel Kavramlar

- **Description:** İnsan okunur özet (functionName + params'dan üretilmiş, otomatik). Örn: "ownerMint(0x123..., 10)"
- **Note/Explanation:** Executor'ın eklediği açıklama/gerekçe (manuel, modal'dan girilir). İki ayrı kavram.

### 1.3 Veri Kaynağı Kararı

**Seçenek B (Frontend API):** Sadece frontend'de yapılan işlemler kaydedilecek. İşlem sonrası backend API'ye POST/PATCH ile audit log'a yazılacak.

---

## 2. Veri Modeli (Database Schema)

### 2.1 AuditLog Tablosu (Prisma)

```prisma
model AuditLog {
  id                String   @id @default(uuid())
  
  // Zincir / işlem kimliği
  transactionHash   String?  @db.VarChar(66)   // On-chain tx hash (EOA veya Safe execute)
  safeTxHash        String?  @db.VarChar(66)   // Safe proposal hash (Safe modunda)
  blockNumber       BigInt?
  blockTimestamp   BigInt?
  
  // Kontrat bilgisi
  contractAddress   String   @db.VarChar(42)
  contractName      String?  @db.VarChar(128) // ArtSense kontrat name (arayüzde önemli gösterim alanı)
  contractSymbol    String?  @db.VarChar(20)  // ArtSense kontrat symbol (arayüzde önemli gösterim alanı)
  
  // İşlem içeriği
  functionName      String   @db.VarChar(80)   // ownerMint, withdraw, ...
  params            Json?                      // Decode edilmiş parametreler
  description       String?  @db.Text          // İnsan okunur özet (otomatik)
  note              String?  @db.Text          // Executor'ın eklediği açıklama/gerekçe (manuel)
  
  // Kim, nasıl
  mode              String   @db.VarChar(10)   // eoa | safe
  safeActionType    String?  @db.VarChar(20)  // propose | sign | execute | reject | delete (Safe modunda)
  fromAddress       String?  @db.VarChar(42)   // İmzalayan / proposer / executor / rejecter / deleter
  status            String   @db.VarChar(20)  // pending | success | fail
  
  // Zaman
  createdAt         DateTime @default(now())
  updatedAt         DateTime @updatedAt

  @@index([contractAddress, createdAt(sort: Desc)])
  @@index([contractName, contractSymbol, createdAt(sort: Desc)]) // Performans için (arayüzde filtreleme/sıralama)
  @@index([transactionHash])
  @@index([safeTxHash])
  @@index([fromAddress, createdAt(sort: Desc)])
  @@index([status, createdAt(sort: Desc)])
  @@index([createdAt(sort: Desc)])
  @@map("audit_logs")
}
```

### 2.2 Alan Açıklamaları

| Alan | Tip | Açıklama | Örnek |
|------|-----|----------|-------|
| `id` | UUID | Benzersiz kayıt ID | `"550e8400-e29b-41d4-a716-446655440000"` |
| `transactionHash` | String? | On-chain tx hash (EOA veya Safe execute sonrası) | `"0xabc123..."` |
| `safeTxHash` | String? | Safe proposal hash (Safe modunda) | `"0xdef456..."` |
| `contractAddress` | String | ArtSense kontrat adresi | `"0x1234..."` |
| `contractName` | String? | Kontrat name (arayüzde önemli gösterim alanı) | `"ArtSense #1"` |
| `contractSymbol` | String? | Kontrat symbol (arayüzde önemli gösterim alanı) | `"ARS"` |
| `functionName` | String | Çağrılan fonksiyon | `"ownerMint"` |
| `params` | Json? | Fonksiyon parametreleri | `{"to": "0x...", "quantity": 10}` |
| `description` | String? | Otomatik üretilmiş özet | `"ownerMint(0x123..., 10)"` |
| `note` | String? | Executor'ın eklediği açıklama | `"Acil mint işlemi, müşteri talebi"` |
| `mode` | String | İşlem modu | `"eoa"` veya `"safe"` |
| `safeActionType` | String? | Safe işlem tipi (Safe modunda) | `"propose"`, `"sign"`, `"execute"`, `"reject"`, `"delete"` |
| `fromAddress` | String? | İşlemi yapan adres | `"0x789..."` |
| `status` | String | İşlem durumu | `"pending"`, `"success"`, `"fail"` |

---

## 3. Backend API Tasarımı

### 3.1 Endpoint'ler

#### POST `/api/audit-log` - Yeni Audit Log Kaydı

**Request Body:**
```typescript
{
  contractAddress: string;      // Required
  contractName?: string;       // Optional (frontend'den gelir)
  contractSymbol?: string;     // Optional (frontend'den gelir)
  functionName: string;         // Required
  params?: Record<string, any>; // Optional
  description?: string;         // Optional (otomatik üretilebilir)
  note?: string;                // Optional (executor'ın açıklaması)
  mode: "eoa" | "safe";        // Required
  safeActionType?: "propose" | "sign" | "execute" | "reject" | "delete"; // Required if mode === "safe"
  safeTxHash?: string;         // Required if mode === "safe"
  fromAddress?: string;         // Optional
  status: "pending" | "success" | "fail"; // Required
}
```

**Response:**
```typescript
{
  success: boolean;
  id: string;                   // Oluşturulan audit log ID
  auditLog: AuditLog;          // Tam kayıt
}
```

**Kullanım Senaryoları:**
- EOA işlemi gönderildiğinde (status: "pending")
- Safe proposal oluşturulduğunda (status: "pending", safeActionType: "propose")
- Safe sign yapıldığında (status: "pending", safeActionType: "sign")
- Safe execute yapıldığında (status: "pending", safeActionType: "execute", transactionHash eklenir)
- Safe proposal reject edildiğinde (status: "success", safeActionType: "reject")
- Safe proposal delete edildiğinde (status: "success", safeActionType: "delete")

#### PATCH `/api/audit-log/:id` - Audit Log Güncelleme

**Request Body:**
```typescript
{
  transactionHash?: string;     // EOA veya Safe execute sonrası on-chain hash
  status?: "pending" | "success" | "fail";
  blockNumber?: bigint | string;
  blockTimestamp?: bigint | string;
  note?: string;                // Executor açıklaması güncellenebilir
}
```

**Response:**
```typescript
{
  success: boolean;
  auditLog: AuditLog;
}
```

**Kullanım Senaryoları:**
- EOA receipt geldiğinde (status: "success" veya "fail", transactionHash, blockNumber, blockTimestamp)
- Safe execute sonrası (status: "success", transactionHash, blockNumber, blockTimestamp)

#### GET `/api/audit-log` - Audit Log Listesi

**Query Parameters:**
```typescript
{
  contractAddress?: string;     // Filtre: belirli kontrat
  contractName?: string;         // Filtre: kontrat name
  contractSymbol?: string;      // Filtre: kontrat symbol
  fromAddress?: string;         // Filtre: belirli executor
  mode?: "eoa" | "safe";        // Filtre: işlem modu
  safeActionType?: "propose" | "sign" | "execute" | "reject" | "delete"; // Filtre: Safe işlem tipi
  status?: "pending" | "success" | "fail"; // Filtre: durum
  safeTxHash?: string;          // Filtre: Safe tx hash (ilişkili işlemleri bulmak için)
  limit?: number;               // Sayfalama: sayfa başına kayıt (default: 50)
  offset?: number;              // Sayfalama: atlanacak kayıt sayısı
  orderBy?: "createdAt" | "blockTimestamp"; // Sıralama alanı (default: "createdAt")
  order?: "asc" | "desc";      // Sıralama yönü (default: "desc")
}
```

**Response:**
```typescript
{
  success: boolean;
  auditLogs: AuditLog[];
  total: number;                // Toplam kayıt sayısı (filtrelerle)
  limit: number;
  offset: number;
}
```

**Kullanım Senaryoları:**
- Recent Transactions widget'ı için (limit: 20, orderBy: "createdAt", order: "desc")
- Belirli Safe tx hash'e ait tüm işlemleri göstermek için (safeTxHash filter)
- Belirli kontrat için tüm işlemleri göstermek için (contractAddress filter)

### 3.2 API Route Konumu

Bu projede veritabanı ile konuşan ve backend süreçlerini yöneten **ana API katmanı worker** olduğu için audit log API'si de worker tarafında konumlanacak.

- **Canonical API:** Worker Express route (`apps/worker/src/routes/audit-log.ts`)
  - Prisma client kullanır (`@fragmented-art/db`)
  - Mevcut worker server'ına (Express) yeni bir router / endpoint olarak eklenir (örn. `router.get("/audit-log", ...)`, `router.post("/audit-log", ...)`).
  - Uygulama içindeki \"gerçek\" backend burasıdır.

- **Dashboard erişimi:** Dashboard, audit log API'ye aşağıdaki yollardan biriyle ulaşabilir:
  - Production ortamında reverse proxy (örn. nginx) ile `/api/audit-log` istekleri worker servisine yönlendirilir.
  - Geliştirme ortamında `.env` ile tanımlanan bir base URL üzerinden doğrudan worker'a istek atılır (örn. `NEXT_PUBLIC_WORKER_API_BASE_URL` + `/api/audit-log`).

**Öneri:**  
- Audit log CRUD operasyonlarının tamamını **worker Express route** üzerinden yürütmek.  
- Dashboard tarafında sadece HTTP client olarak kullanmak (implementation planda gösterilen `fetch('/api/audit-log', ...)` çağrılarının, altyapıda worker'a gidecek şekilde yönlendirildiği varsayılır).

---

## 4. Frontend Değişiklikleri

### 4.1 Yeni Modal: EOA Transaction Confirmation Modal

**Dosya:** `apps/dashboard/components/tx-builder/EOATransactionModal.tsx` (yeni)

**Özellikler:**
- İşlem detaylarını gösterir (functionName, params, contractAddress, contractName, contractSymbol)
- **Açıklama/Not** textarea alanı (opsiyonel, executor gerekçe ekleyebilir)
- "Confirm & Execute" butonu → onaylandığında `onConfirm(note)` callback'i çağrılır
- "Cancel" butonu → modal kapanır

**Props:**
```typescript
interface EOATransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  functionDef: FunctionDefinition;
  params: Record<string, any>;
  contractAddress: string;
  contractName?: string;
  contractSymbol?: string;
  onConfirm: (note?: string) => Promise<void> | void;
  isLoading?: boolean;
  error?: string | null;
}
```

**Kullanım:** `useTransactionCard` içinde EOA modunda "Execute" tıklandığında bu modal açılır; onaylandığında gerçek `sendTransaction` çağrılır.

### 4.2 Safe Transaction Modal Güncellemesi

**Dosya:** `apps/dashboard/components/tx-builder/SafeTransactionModal.tsx` (mevcut, güncellenecek)

**Eklenenler:**
- **Açıklama/Not** textarea alanı (mevcut modal içeriğine eklenir)
- Safe için **varsayılan açıklama:** "Acil işlem - aciliyet nedeniyle detaylı açıklama eklenemedi" (executor değiştirebilir)
- Textarea placeholder: "İşlem gerekçesi veya açıklama ekleyin (opsiyonel)"
- Varsayılan değer: Safe modunda varsayılan metin; executor değiştirebilir
- **Yeni modlar:** "reject" ve "delete" modları eklenecek (mevcut "sign", "execute", "propose" modlarına ek olarak)

**Props'a eklenen:**
```typescript
interface SafeTransactionModalProps {
  // ... mevcut props
  mode: "sign" | "execute" | "propose" | "reject" | "delete"; // Yeni modlar eklendi
  defaultNote?: string;         // Varsayılan açıklama (Safe için "acil işlem" metni)
  onConfirm: (note?: string) => Promise<void> | void; // note parametresi eklendi
}
```

**Kullanım:** 
- Safe proposal/sign/execute modlarında modal açıldığında açıklama alanı gösterilir; onaylandığında `onConfirm(note)` ile note değeri callback'e geçilir.
- Safe reject modunda modal açıldığında reject gerekçesi için açıklama alanı gösterilir; onaylandığında `onConfirm(note)` ile note değeri callback'e geçilir.
- Safe delete modunda modal açıldığında delete gerekçesi için açıklama alanı gösterilir; onaylandığında `onConfirm(note)` ile note değeri callback'e geçilir.

**Not:** Reject ve delete işlemleri için mevcut `SafeTransactionModal` bileşeni genişletilebilir (yeni modlar eklenerek) veya özel bir confirm modal oluşturulabilir. Her iki durumda da açıklama/not alanı mutlaka bulunmalıdır.

### 4.3 useTransactionCard Hook Güncellemesi

**Dosya:** `apps/dashboard/lib/hooks/useTransactionCard.ts` (mevcut, güncellenecek)

**Değişiklikler:**

1. **EOA Modal State:**
   ```typescript
   const [showEOAModal, setShowEOAModal] = useState(false);
   const [pendingNote, setPendingNote] = useState<string | undefined>();
   ```

2. **handleExecute Değişikliği:**
   - EOA modunda: `sendTransaction` çağrılmadan önce **EOA Transaction Modal** açılır.
   - Modal'da onaylandığında `note` alınır, sonra `sendTransaction` çağrılır.
   - İşlem başarılı olduğunda (hash alındığında) audit log API'ye POST atılır:
     ```typescript
     await fetch('/api/audit-log', {
       method: 'POST',
       body: JSON.stringify({
         contractAddress: selectedContract.address,
         contractName: selectedContract.name,
         contractSymbol: selectedContract.symbol,
         functionName: functionDef.name,
         params,
         description: generateDescription(functionDef.name, params), // Otomatik üretilmiş
         note: pendingNote, // Executor'ın eklediği
         mode: 'eoa',
         fromAddress: account.address,
         status: 'pending'
       })
     });
     ```
   - Receipt geldiğinde (success/fail) audit log PATCH ile güncellenir:
     ```typescript
     await fetch(`/api/audit-log/${auditLogId}`, {
       method: 'PATCH',
       body: JSON.stringify({
         transactionHash: receipt.transactionHash,
         status: receipt.status === 'success' ? 'success' : 'fail',
         blockNumber: receipt.blockNumber.toString(),
         blockTimestamp: receipt.blockTimestamp?.toString()
       })
     });
     ```

3. **Safe Modal Entegrasyonu:**
   - Safe modunda: `proposeSafeTransaction` çağrılmadan önce **Safe Transaction Modal** açılır (mode: "propose").
   - Modal'da onaylandığında `note` alınır, sonra `proposeSafeTransaction` çağrılır.
   - Proposal başarılı olduğunda audit log API'ye POST atılır:
     ```typescript
     await fetch('/api/audit-log', {
       method: 'POST',
       body: JSON.stringify({
         contractAddress: selectedContract.address,
         contractName: selectedContract.name,
         contractSymbol: selectedContract.symbol,
         functionName: functionDef.name,
         params,
         description: generateDescription(functionDef.name, params),
         note: pendingNote || 'Acil işlem - aciliyet nedeniyle detaylı açıklama eklenemedi', // Varsayılan veya custom
         mode: 'safe',
         safeActionType: 'proposal',
         safeTxHash: safeTxHash,
         fromAddress: account.address,
         status: 'pending'
       })
     });
     ```

### 4.4 SafeProposalList Güncellemesi

**Dosya:** `apps/dashboard/components/tx-builder/SafeProposalList.tsx` (mevcut, güncellenecek)

**Değişiklikler:**

1. **Sign İşlemi:**
   - `handleSign` içinde Safe Transaction Modal açılır (mode: "sign").
   - Modal'da onaylandığında `note` alınır, sonra `signTransaction` çağrılır.
   - Sign başarılı olduğunda audit log API'ye POST atılır:
     ```typescript
     await fetch('/api/audit-log', {
       method: 'POST',
       body: JSON.stringify({
         contractAddress: selectedContract.address,
         contractName: selectedContract.name,
         contractSymbol: selectedContract.symbol,
         functionName: proposal.functionName,
         params: proposal.params,
         description: generateDescription(proposal.functionName, proposal.params),
         note: pendingNote || 'Acil işlem - aciliyet nedeniyle detaylı açıklama eklenemedi',
         mode: 'safe',
         safeActionType: 'sign',
         safeTxHash: proposal.safeTxHash,
         fromAddress: account.address,
         status: 'pending'
       })
     });
     ```

2. **Execute İşlemi:**
   - `handleExecute` içinde Safe Transaction Modal açılır (mode: "execute").
   - Modal'da onaylandığında `note` alınır, sonra `executeTransaction` çağrılır.
   - Execute başarılı olduğunda (executedTxHash alındığında):
     - Yeni audit log kaydı oluşturulur (safeActionType: "execute"):
       ```typescript
       await fetch('/api/audit-log', {
         method: 'POST',
         body: JSON.stringify({
           contractAddress: selectedContract.address,
           contractName: selectedContract.name,
           contractSymbol: selectedContract.symbol,
           functionName: proposal.functionName,
           params: proposal.params,
           description: generateDescription(proposal.functionName, proposal.params),
           note: pendingNote || 'Acil işlem - aciliyet nedeniyle detaylı açıklama eklenemedi',
           mode: 'safe',
           safeActionType: 'execute',
           safeTxHash: proposal.safeTxHash,
           transactionHash: executedTxHash,
           fromAddress: account.address,
           status: 'success' // Execute başarılı olduğunda success
         })
       });
       ```
     - Veya mevcut proposal kaydı güncellenir (safeTxHash ile bulunur, transactionHash ve status güncellenir).

3. **Reject İşlemi:**
   - `handleReject` içinde Safe Transaction Modal açılır (mode: "reject" veya özel bir confirm modal).
   - Modal'da onaylandığında `note` alınır (reject gerekçesi), sonra `rejectProposal(nonce)` çağrılır.
   - Reject başarılı olduğunda audit log API'ye POST atılır:
     ```typescript
     await fetch('/api/audit-log', {
       method: 'POST',
       body: JSON.stringify({
         contractAddress: selectedContract.address,
         contractName: selectedContract.name,
         contractSymbol: selectedContract.symbol,
         functionName: proposal.functionName,
         params: proposal.params,
         description: generateDescription(proposal.functionName, proposal.params),
         note: pendingNote || 'Acil işlem - aciliyet nedeniyle detaylı açıklama eklenemedi',
         mode: 'safe',
         safeActionType: 'reject',
         safeTxHash: proposal.safeTxHash,
         fromAddress: account.address,
         status: 'success' // Reject başarılı olduğunda success (proposal iptal edildi)
       })
     });
     ```

4. **Delete İşlemi:**
   - `handleDelete` içinde Safe Transaction Modal açılır (mode: "delete" veya özel bir confirm modal).
   - Modal'da onaylandığında `note` alınır (delete gerekçesi), sonra `deleteProposal(safeTxHash)` çağrılır.
   - Delete başarılı olduğunda audit log API'ye POST atılır:
     ```typescript
     await fetch('/api/audit-log', {
       method: 'POST',
       body: JSON.stringify({
         contractAddress: selectedContract.address,
         contractName: selectedContract.name,
         contractSymbol: selectedContract.symbol,
         functionName: proposal.functionName,
         params: proposal.params,
         description: generateDescription(proposal.functionName, proposal.params),
         note: pendingNote || 'Acil işlem - aciliyet nedeniyle detaylı açıklama eklenemedi',
         mode: 'safe',
         safeActionType: 'delete',
         safeTxHash: proposal.safeTxHash,
         fromAddress: account.address,
         status: 'success' // Delete başarılı olduğunda success (proposal silindi)
       })
     });
     ```

### 4.5 useTxHistory Hook Kaldırılması / useAuditLog Hook Oluşturulması

**Dosya:** `apps/dashboard/lib/hooks/useTxHistory.ts` (mevcut, kaldırılacak veya sadece geçiş dönemi için tutulacak)

**Yeni Hook:** `apps/dashboard/lib/hooks/useAuditLog.ts` (yeni)

**Özellikler:**
- API'den audit log listesi çeker (`GET /api/audit-log`)
- Polling ile pending işlemlerin status'unu günceller
- Cache ve optimizasyon (React Query veya SWR kullanılabilir)

**API:**
```typescript
export function useAuditLog(options?: {
  contractAddress?: string;
  limit?: number;
  orderBy?: "createdAt" | "blockTimestamp";
  order?: "asc" | "desc";
}) {
  // API çağrısı, polling, cache yönetimi
  return {
    auditLogs: AuditLog[],
    isLoading: boolean,
    error: Error | null,
    refresh: () => void
  };
}
```

### 4.6 TransactionHistoryWidget Güncellemesi

**Dosya:** `apps/dashboard/components/tx-builder/TransactionHistoryWidget.tsx` (mevcut, güncellenecek)

**Değişiklikler:**

1. **Veri Kaynağı:** `useTxHistory().history` yerine `useAuditLog({ limit: 20 })` kullanılır.

2. **Gösterim Alanları:**
   - **Kontrat bilgisi:** `contractName` + `contractSymbol` önemli gösterim alanları olarak gösterilir (örn: "ArtSense #1 (ARS)")
   - **Safe işlemleri:** `safeTxHash` ön plana çıkarılır; `safeActionType` badge olarak gösterilir (proposal/sign/execute/reject/delete)
   - **İlişkili işlemler:** Aynı `safeTxHash`'e sahip işlemler gruplanabilir veya "View related" linki gösterilebilir (proposal, sign, execute, reject, delete tümü ilişkili olarak gösterilir)
   - **Note:** Executor'ın eklediği açıklama gösterilebilir (tooltip veya expandable row)
   - **Reject/Delete işlemleri:** Bu işlemler de Safe işlemleri olarak gösterilir; `safeActionType` badge'i ile ayırt edilir

3. **Filtreleme:** Kontrat seçimi (contractName/contractSymbol), status, mode filtreleri eklenebilir.

### 4.7 Description Üretme Fonksiyonu

**Dosya:** `apps/dashboard/lib/tx-builder/description.ts` (yeni)

**Özellikler:**
- `functionName` ve `params`'dan insan okunur özet üretir
- Örnek: `generateDescription("ownerMint", { to: "0x123...", quantity: 10 })` → `"ownerMint(0x123..., 10)"`

**Kod Örneği:**
```typescript
export function generateDescription(
  functionName: OwnerFunction,
  params?: Record<string, any>
): string {
  if (!params || Object.keys(params).length === 0) {
    return functionName;
  }
  
  const paramValues = Object.values(params)
    .map(v => {
      if (typeof v === "string" && v.startsWith("0x") && v.length === 42) {
        return shortenAddress(v);
      }
      return String(v);
    })
    .join(", ");
  
  return `${functionName}(${paramValues})`;
}
```

---

## 5. Adım Adım Implementasyon Sırası

### Faz 1: Veritabanı ve Backend API (1-2 gün)

#### Adım 1.1: Prisma Schema Güncelleme
- `packages/db/prisma/schema.prisma` dosyasına `AuditLog` modeli eklenir.
- Migration oluşturulur: `npm run db:migrate:dev --name add_audit_log`
- Prisma client generate edilir: `npm run db:generate`

#### Adım 1.2: Backend API Route Oluşturma (Worker)
- `apps/worker/src/routes/audit-log.ts` dosyası oluşturulur.
- POST endpoint: Yeni audit log kaydı oluşturur (Express `router.post("/audit-log", ...)`).
- PATCH endpoint: Mevcut kaydı günceller (örn. `router.patch("/audit-log/:id", ...)`).
- GET endpoint: Audit log listesi döner (query params ile filtreleme, `router.get("/audit-log", ...)`).
- Prisma client kullanılır (`@fragmented-art/db`).

#### Adım 1.3: API Test
- Postman veya curl ile endpoint'ler test edilir.
- Veri doğrulama (validation) eklenir (Zod veya benzeri).

### Faz 2: Frontend Modal'lar ve Hook'lar (2-3 gün)

#### Adım 2.1: EOA Transaction Modal Oluşturma
- `apps/dashboard/components/tx-builder/EOATransactionModal.tsx` oluşturulur.
- İşlem detayları gösterilir (functionName, params, contract bilgisi).
- Açıklama/Not textarea eklenir.
- "Confirm & Execute" ve "Cancel" butonları eklenir.

#### Adım 2.2: Safe Transaction Modal Güncelleme
- `apps/dashboard/components/tx-builder/SafeTransactionModal.tsx` güncellenir.
- Açıklama/Not textarea eklenir (mevcut içeriğe).
- Varsayılan açıklama: "Acil işlem - aciliyet nedeniyle detaylı açıklama eklenemedi" (değiştirilebilir).
- `onConfirm` callback'ine `note` parametresi eklenir.

#### Adım 2.3: Description Üretme Fonksiyonu
- `apps/dashboard/lib/tx-builder/description.ts` oluşturulur.
- `generateDescription(functionName, params)` fonksiyonu yazılır.

#### Adım 2.4: useTransactionCard Hook Güncelleme
- EOA modunda: Execute tıklandığında EOA Modal açılır.
- Safe modunda: Propose tıklandığında Safe Modal açılır (mode: "propose").
- Modal onaylandığında audit log API'ye POST atılır.
- Receipt geldiğinde audit log PATCH ile güncellenir.

#### Adım 2.5: SafeProposalList Güncelleme
- Sign işlemi: Modal açılır, note alınır, audit log'a yazılır.
- Execute işlemi: Modal açılır, note alınır, audit log'a yazılır (veya mevcut kayıt güncellenir).
- Reject işlemi: Modal açılır, note alınır (reject gerekçesi), audit log'a yazılır.
- Delete işlemi: Modal açılır, note alınır (delete gerekçesi), audit log'a yazılır.

### Faz 3: useAuditLog Hook ve Widget Güncelleme (1-2 gün)

#### Adım 3.1: useAuditLog Hook Oluşturma
- `apps/dashboard/lib/hooks/useAuditLog.ts` oluşturulur.
- API'den audit log listesi çeker (`GET /api/audit-log`).
- Polling ile pending işlemlerin status'unu günceller (her 30 saniyede bir).
- React Query veya SWR kullanılabilir (cache yönetimi için).

#### Adım 3.2: TransactionHistoryWidget Güncelleme
- `useTxHistory().history` yerine `useAuditLog({ limit: 20 })` kullanılır.
- Kontrat bilgisi gösterilir (`contractName` + `contractSymbol`).
- Safe işlemlerinde `safeTxHash` ve `safeActionType` ön plana çıkarılır.
- İlişkili işlemler gösterilir (aynı `safeTxHash`'e sahip işlemler).
- Note gösterilir (tooltip veya expandable row).

### Faz 4: localStorage Kaldırma ve Temizlik (1 gün)

#### Adım 4.1: useTxHistory Kullanımını Kaldırma
- `useTxHistory` import'ları kaldırılır (veya geçiş dönemi için tutulur).
- `addTransaction` / `updateTransaction` çağrıları kaldırılır (artık API kullanılıyor).

#### Adım 4.2: localStorage Temizliği
- `artsensev3_tx_history` localStorage anahtarı kaldırılır (veya migration script ile mevcut veriler API'ye aktarılır).

#### Adım 4.3: Test ve Doğrulama
- EOA işlemi test edilir: Modal açılır, note eklenir, audit log'a yazılır, receipt geldiğinde güncellenir.
- Safe proposal test edilir: Modal açılır, note eklenir (varsayılan veya custom), audit log'a yazılır.
- Safe sign test edilir: Modal açılır, note eklenir, audit log'a yazılır.
- Safe execute test edilir: Modal açılır, note eklenir, audit log'a yazılır (veya güncellenir).
- Safe reject test edilir: Modal açılır, note eklenir (reject gerekçesi), audit log'a yazılır.
- Safe delete test edilir: Modal açılır, note eklenir (delete gerekçesi), audit log'a yazılır.
- Recent Transactions widget test edilir: API'den veri çekilir, kontrat bilgisi gösterilir, Safe tx hash ön plana çıkarılır.

---

## 6. Detaylı Kod Örnekleri (Referans)

### 6.1 API Route Örneği (POST)

```typescript
// apps/dashboard/app/api/audit-log/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@fragmented-art/db";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    
    // Validation (Zod veya benzeri)
    const {
      contractAddress,
      contractName,
      contractSymbol,
      functionName,
      params,
      description,
      note,
      mode,
      safeActionType,
      safeTxHash,
      fromAddress,
      status,
    } = body;
    
    // Required field kontrolü
    if (!contractAddress || !functionName || !mode || !status) {
      return NextResponse.json(
        { success: false, error: "Missing required fields" },
        { status: 400 }
      );
    }
    
    // Safe modunda safeActionType ve safeTxHash kontrolü
    // Not: reject ve delete işlemleri için de safeTxHash gereklidir (hangi proposal'ın reject/delete edildiğini belirtmek için)
    if (mode === "safe" && (!safeActionType || !safeTxHash)) {
      return NextResponse.json(
        { success: false, error: "Safe mode requires safeActionType and safeTxHash" },
        { status: 400 }
      );
    }
    
    // SafeActionType geçerliliği kontrolü
    const validSafeActionTypes = ["propose", "sign", "execute", "reject", "delete"];
    if (mode === "safe" && safeActionType && !validSafeActionTypes.includes(safeActionType)) {
      return NextResponse.json(
        { success: false, error: `Invalid safeActionType: ${safeActionType}. Must be one of: ${validSafeActionTypes.join(", ")}` },
        { status: 400 }
      );
    }
    
    // Audit log oluştur
    const auditLog = await prisma.auditLog.create({
      data: {
        contractAddress: contractAddress.toLowerCase(),
        contractName,
        contractSymbol,
        functionName,
        params: params || null,
        description,
        note,
        mode,
        safeActionType: mode === "safe" ? safeActionType : null,
        safeTxHash: safeTxHash?.toLowerCase() || null,
        fromAddress: fromAddress?.toLowerCase() || null,
        status,
      },
    });
    
    return NextResponse.json({
      success: true,
      id: auditLog.id,
      auditLog,
    });
  } catch (error) {
    console.error("[audit-log POST] Error:", error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}
```

### 6.2 useAuditLog Hook Örneği

```typescript
// apps/dashboard/lib/hooks/useAuditLog.ts
import { useState, useEffect, useCallback } from "react";

export interface AuditLog {
  id: string;
  transactionHash?: string | null;
  safeTxHash?: string | null;
  contractAddress: string;
  contractName?: string | null;
  contractSymbol?: string | null;
  functionName: string;
  params?: Record<string, any> | null;
  description?: string | null;
  note?: string | null;
  mode: "eoa" | "safe";
  safeActionType?: "propose" | "sign" | "execute" | "reject" | "delete" | null;
  fromAddress?: string | null;
  status: "pending" | "success" | "fail";
  createdAt: string;
  updatedAt: string;
}

export function useAuditLog(options?: {
  contractAddress?: string;
  limit?: number;
  orderBy?: "createdAt" | "blockTimestamp";
  order?: "asc" | "desc";
}) {
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  
  const fetchAuditLogs = useCallback(async () => {
    try {
      setIsLoading(true);
      const params = new URLSearchParams();
      if (options?.contractAddress) params.set("contractAddress", options.contractAddress);
      if (options?.limit) params.set("limit", String(options.limit));
      if (options?.orderBy) params.set("orderBy", options.orderBy);
      if (options?.order) params.set("order", options.order);
      
      const res = await fetch(`/api/audit-log?${params.toString()}`);
      if (!res.ok) throw new Error("Failed to fetch audit logs");
      
      const data = await res.json();
      setAuditLogs(data.auditLogs || []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err : new Error("Unknown error"));
    } finally {
      setIsLoading(false);
    }
  }, [options?.contractAddress, options?.limit, options?.orderBy, options?.order]);
  
  // İlk yükleme
  useEffect(() => {
    fetchAuditLogs();
  }, [fetchAuditLogs]);
  
  // Pending işlemler için polling (her 30 saniyede bir)
  useEffect(() => {
    const hasPending = auditLogs.some(log => log.status === "pending");
    if (!hasPending) return;
    
    const interval = setInterval(() => {
      fetchAuditLogs();
    }, 30000); // 30 saniye
    
    return () => clearInterval(interval);
  }, [auditLogs, fetchAuditLogs]);
  
  return {
    auditLogs,
    isLoading,
    error,
    refresh: fetchAuditLogs,
  };
}
```

### 6.3 EOA Modal Örneği (Kısaltılmış)

```typescript
// apps/dashboard/components/tx-builder/EOATransactionModal.tsx
"use client";

import { useState } from "react";
import type { FunctionDefinition } from "@/lib/tx-builder/types";

interface EOATransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  functionDef: FunctionDefinition;
  params: Record<string, any>;
  contractAddress: string;
  contractName?: string;
  contractSymbol?: string;
  onConfirm: (note?: string) => Promise<void> | void;
  isLoading?: boolean;
  error?: string | null;
}

export function EOATransactionModal({
  isOpen,
  onClose,
  functionDef,
  params,
  contractAddress,
  contractName,
  contractSymbol,
  onConfirm,
  isLoading = false,
  error = null,
}: EOATransactionModalProps) {
  const [note, setNote] = useState<string>("");
  
  if (!isOpen) return null;
  
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="relative w-full max-w-2xl bg-white dark:bg-neutral-950 rounded-xl border border-neutral-200 dark:border-neutral-800 shadow-2xl m-4">
        {/* Header */}
        <div className="px-6 py-4 border-b border-neutral-200 dark:border-neutral-800">
          <h2 className="text-lg font-semibold">Review & Execute Transaction</h2>
        </div>
        
        {/* Content */}
        <div className="px-6 py-4 space-y-4">
          {/* Function Details */}
          <div>
            <h3 className="text-sm font-semibold mb-2">Function: {functionDef.name}</h3>
            <p className="text-sm text-neutral-600">{functionDef.description}</p>
          </div>
          
          {/* Contract Info */}
          <div>
            <h3 className="text-sm font-semibold mb-2">Contract</h3>
            <p className="text-sm">
              {contractName} {contractSymbol && `(${contractSymbol})`}
            </p>
            <p className="text-xs font-mono text-neutral-500">{contractAddress}</p>
          </div>
          
          {/* Parameters */}
          {/* ... */}
          
          {/* Note/Explanation */}
          <div>
            <label className="block text-sm font-semibold mb-2">
              Açıklama / Not (Opsiyonel)
            </label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="İşlem gerekçesi veya açıklama ekleyin..."
              className="w-full px-3 py-2 border border-neutral-300 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-900 text-sm"
              rows={3}
            />
          </div>
        </div>
        
        {/* Footer */}
        <div className="px-6 py-4 border-t border-neutral-200 dark:border-neutral-800 flex justify-end gap-3">
          <button onClick={onClose} disabled={isLoading}>
            Cancel
          </button>
          <button
            onClick={() => onConfirm(note || undefined)}
            disabled={isLoading}
          >
            {isLoading ? "Executing..." : "Confirm & Execute"}
          </button>
        </div>
      </div>
    </div>
  );
}
```

---

## 7. Test Senaryoları

### Senaryo 1: EOA İşlemi
1. Actions sayfasında bir fonksiyon kartında "Execute" tıklanır.
2. **EOA Transaction Modal** açılır; işlem detayları gösterilir.
3. Executor açıklama ekler (opsiyonel).
4. "Confirm & Execute" tıklanır.
5. MetaMask popup açılır; kullanıcı onaylar.
6. İşlem gönderilir; hash alınır.
7. Audit log API'ye POST atılır (status: "pending").
8. Receipt gelir; audit log PATCH ile güncellenir (status: "success" veya "fail").
9. Recent Transactions widget'ta yeni kayıt görünür.

### Senaryo 2: Safe Proposal
1. Actions sayfasında Safe gerektiren bir fonksiyon kartında "Execute" tıklanır.
2. **Safe Transaction Modal** açılır (mode: "propose"); varsayılan açıklama görünür.
3. Executor açıklamayı değiştirir veya olduğu gibi bırakır.
4. "Propose Transaction" tıklanır.
5. MetaMask popup açılır; kullanıcı onaylar.
6. Proposal oluşturulur; safeTxHash alınır.
7. Audit log API'ye POST atılır (status: "pending", safeActionType: "propose").
8. Safe Proposal List'te proposal görünür.

### Senaryo 3: Safe Sign
1. Safe Proposal List'te bir proposal için "Sign" tıklanır.
2. **Safe Transaction Modal** açılır (mode: "sign"); varsayılan açıklama görünür.
3. Executor açıklama ekler veya değiştirir.
4. "Sign Transaction" tıklanır.
5. MetaMask popup açılır; kullanıcı onaylar.
6. Sign başarılı olur.
7. Audit log API'ye POST atılır (status: "pending", safeActionType: "sign", aynı safeTxHash).
8. Recent Transactions widget'ta sign kaydı görünür (aynı safeTxHash'e sahip proposal ile ilişkili).

### Senaryo 4: Safe Execute
1. Safe Proposal List'te yeterli imza toplanmış proposal için "Execute" tıklanır.
2. **Safe Transaction Modal** açılır (mode: "execute"); varsayılan açıklama görünür.
3. Executor açıklama ekler veya değiştirir.
4. "Execute Transaction" tıklanır.
5. MetaMask popup açılır; kullanıcı onaylar.
6. Execute başarılı olur; executedTxHash alınır.
7. Audit log API'ye POST atılır (status: "success", safeActionType: "execute", transactionHash: executedTxHash, aynı safeTxHash).
8. Recent Transactions widget'ta execute kaydı görünür; Safe tx hash ön plana çıkarılır; ilişkili işlemler (proposal, sign, execute) gösterilir.

### Senaryo 5: Safe Reject
1. Safe Proposal List'te başkasının proposal'ı için "Reject" tıklanır.
2. **Safe Transaction Modal** açılır (mode: "reject" veya özel confirm modal); varsayılan açıklama görünür.
3. Executor reject gerekçesi ekler veya değiştirir.
4. "Reject Proposal" tıklanır.
5. MetaMask popup açılır; kullanıcı onaylar (reject işlemi cancellation tx oluşturur).
6. Reject başarılı olur.
7. Audit log API'ye POST atılır (status: "success", safeActionType: "reject", aynı safeTxHash).
8. Recent Transactions widget'ta reject kaydı görünür; Safe tx hash ön plana çıkarılır; ilişkili işlemler (proposal, reject) gösterilir.

### Senaryo 6: Safe Delete
1. Safe Proposal List'te kendi proposal'ı için "Delete" tıklanır.
2. **Safe Transaction Modal** açılır (mode: "delete" veya özel confirm modal); varsayılan açıklama görünür.
3. Executor delete gerekçesi ekler veya değiştirir.
4. "Delete Proposal" tıklanır.
5. Delete başarılı olur (Safe Transaction Service'ten proposal silinir).
6. Audit log API'ye POST atılır (status: "success", safeActionType: "delete", aynı safeTxHash).
7. Recent Transactions widget'ta delete kaydı görünür; Safe tx hash ön plana çıkarılır; ilişkili işlemler (proposal, delete) gösterilir.

### Senaryo 7: Recent Transactions Widget
1. Widget API'den audit log listesini çeker (`GET /api/audit-log?limit=20&orderBy=createdAt&order=desc`).
2. Her kayıt için:
   - Kontrat bilgisi gösterilir: `contractName (contractSymbol)` (örn: "ArtSense #1 (ARS)").
   - Function name gösterilir.
   - Safe işlemlerinde `safeTxHash` ve `safeActionType` badge gösterilir.
   - Status gösterilir (pending/success/fail).
   - Note gösterilir (tooltip veya expandable row).
3. Pending işlemler için polling yapılır (her 30 saniyede bir); status güncellenir.

---

## 8. Notlar ve Önemli Noktalar

### 8.1 Safe İşlemlerinde İlişkili Kayıtlar

- Aynı `safeTxHash`'e sahip birden fazla audit log kaydı olabilir:
  - `safeActionType: "propose"` (proposal oluşturulduğunda)
  - `safeActionType: "sign"` (her sign işleminde, birden fazla olabilir)
  - `safeActionType: "execute"` (execute işleminde)
  - `safeActionType: "reject"` (reject işleminde - proposal iptal edildiğinde)
  - `safeActionType: "delete"` (delete işleminde - proposal silindiğinde)
- Arayüzde bu kayıtlar **ilişkili** olarak gösterilir (gruplama veya "View related" linki).
- Reject ve delete işlemleri de aynı `safeTxHash` ile ilişkilendirilir; böylece proposal'ın tüm yaşam döngüsü (oluşturulma, sign, execute/reject/delete) takip edilebilir.

### 8.2 Varsayılan Açıklama (Safe)

- Safe işlemlerinde varsayılan açıklama: **"Acil işlem - aciliyet nedeniyle detaylı açıklama eklenemedi"**
- Executor bu metni değiştirebilir veya silip kendi açıklamasını ekleyebilir.
- Bu metin sadece **varsayılan**; executor zorunlu değildir (opsiyonel alan).

### 8.3 Description vs Note

- **Description:** Otomatik üretilir (`generateDescription(functionName, params)`). Örn: "ownerMint(0x123..., 10)"
- **Note:** Executor'ın eklediği açıklama/gerekçe. İki ayrı kavram; her ikisi de veri modelinde tutulur.

### 8.4 Kontrat Bilgisi (Name + Symbol)

- `contractName` ve `contractSymbol` veri modelinde **normal alanlar** olarak tutulur (primary key değil).
- Arayüzde **önemli gösterim alanları** olarak kullanılır: "ArtSense #1 (ARS)" formatında gösterilir.
- `SelectedContractContext`'ten alınır (`useSelectedContract().selectedContract`).

### 8.5 Status Yönetimi

- **pending:** İşlem gönderildi/propose edildi/sign yapıldı; henüz on-chain sonuç yok.
- **success:** İşlem başarılı (receipt.status === "success", Safe execute başarılı, Safe reject başarılı, Safe delete başarılı).
- **fail:** İşlem başarısız (receipt.status === "reverted" veya hata).

**Not:** Reject ve delete işlemleri başarılı olduğunda `status: "success"` olarak kaydedilir çünkü işlem (proposal'ı iptal etme/silme) başarıyla tamamlanmıştır.

### 8.6 Migration (localStorage → API)

- Mevcut localStorage'daki tx history verileri (varsa) API'ye aktarılabilir (migration script).
- Veya localStorage temizlenir; yeni işlemler sadece API'den gelir.

---

## 9. Sonuç

Bu implementasyon planı, mevcut localStorage tabanlı tx history sistemini veritabanı tabanlı audit log sistemine dönüştürmek için gereken tüm adımları içerir. Adım adım ilerleyerek:

1. **Veritabanı** ve **backend API** hazırlanır.
2. **Frontend modal'lar** ve **hook'lar** güncellenir.
3. **localStorage** kaldırılır; **API** kullanılır.
4. **Recent Transactions widget** yeni veri kaynağından beslenir.

Tüm işlemler **audit log** olarak kaydedilir; executor'lar **açıklama/not** ekleyebilir; Safe işlemlerinde **işlem tipleri** ve **Safe tx hash** ön plana çıkarılır; kontrat **name** ve **symbol** arayüzde önemli gösterim alanları olarak kullanılır.

Bu doküman, kod değişikliği yapmadan implementasyon için gerekli tüm bilgileri içerir. Uygulama sırasında bu plana göre adım adım ilerlenebilir.
