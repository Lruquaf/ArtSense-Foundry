# Hardcoded Değerler Analizi ve Çözüm Önerileri

**Tarih:** 17 Mart 2026  
**Kapsam:** ACTIONS_SAYFASI_ANALIZ_RAPORU.md A-2, G-1, K-2, K-3 problemleri + proje genelinde hardcoded değerler  
**Amaç:** Merkezileştirme ve parametrik hale getirme yollarının araştırılması

---

## 1. Belirtilen Problemlerin Analizi

### 1.1 A-2 — Zincir adı ve ağ hard-code edilmiş

**Ciddiyet:** Orta  
**Konum:** `apps/dashboard/app/actions/page.tsx:41,44,89`

**Mevcut durum:**
- `"ArtSenseV3 • Actions • Sepolia"` — statik metin
- `chain.id !== 11155111` — zincir ID sayı sabiti
- `"Please switch to Sepolia"` — ağ adı statik

**Etki:** Mainnet geçişi veya başka testnet desteği gerektiğinde birden fazla dosyada değişiklik gerekir.

**Olası çözümler:**

| # | Çözüm | Açıklama | Zorluk |
|---|-------|----------|--------|
| 1 | `getNetworkByChainId(chain?.id)` kullan | `lib/config/network.ts` zaten `getNetworkByChainId` ve `NETWORKS` export ediyor. `chain?.id` ile dinamik label alınır. | Düşük |
| 2 | `SAFE_CONFIG.CHAIN_ID` yerine `NEXT_PUBLIC_CHAIN_ID` env | Zincir ID env'den okunur; tek kaynak. | Orta |
| 3 | Merkezi `useActiveNetwork()` hook | `useActiveWalletChain()` + `getNetworkByChainId(chain.id)` birleşimi; tüm sayfalar tek hook ile network label/chainId alır. | Düşük |

**Önerilen yaklaşım:** `lib/config/network.ts` mevcut. `page.tsx` içinde:
- `const network = chain ? getNetworkByChainId(chain.id) : getDefaultNetwork();`
- `network.label` → "Ethereum Sepolia" veya "Ethereum Mainnet"
- `chain.id !== network.chainId` ile kontrol

---

### 1.2 G-1 — `canSign`, `canExecute`, `canReject` env signer listesine göre kontrol ediyor

**Ciddiyet:** Yüksek  
**Konum:** `SafeProposalCard.tsx:127-152`

**Mevcut durum:**
```ts
const canSign =
  currentSigner &&
  !hasSigned &&
  !proposal.canExecute &&
  SAFE_CONFIG.SIGNERS.some(
    (s) => s.toLowerCase() === currentSigner.toLowerCase()
  );
```
`SAFE_CONFIG.SIGNERS` env değişkenlerinden (`NEXT_PUBLIC_SAFE_SIGNER_1`, vb.) okunuyor. Gerçek Safe owner listesiyle eşleşmeyebilir. Safe'e yeni signer eklendiyse UI'da sign butonu görünmez.

**İlgili kod:** `useSafeSignerGuard` hook'u Safe TX Service `/v1/safes/{safe}/` endpoint'inden gerçek owner listesini çekiyor ve `isAllowed` döndürüyor. Ancak `SafeProposalCard` bu hook'u kullanmıyor; `SafeProposalList` da `useSafeSignerGuard` sonucunu `SafeProposalCard`'a iletmiyor.

**Olası çözümler:**

| # | Çözüm | Açıklama | Zorluk |
|---|-------|----------|--------|
| 1 | `SafeProposalCard`'a `isCurrentSignerSafeOwner` prop ekle | `SafeProposalList` içinde `useSafeSignerGuard()` çağrılır, sonuç `SafeProposalCard`'a prop olarak geçirilir. `canSign` hesaplaması `isCurrentSignerSafeOwner === true` kullanır. | Düşük |
| 2 | `SafeProposalCard` içinde `useSafeSignerGuard` kullan | Her kart kendi hook'unu çağırır. Mevcut `useSafeSignerGuard` zaten cache kullanıyor; tekrarlı API çağrısı olmaz. | Düşük |
| 3 | `SAFE_CONFIG.SIGNERS`'ı sadece fallback yap | `useSafeSignerGuard` önce API'den owners alır; API başarısız olursa env signers kullanılır (mevcut davranış). | Mevcut |

**Önerilen yaklaşım:** Çözüm 1 — `SafeProposalList` zaten `account` kullanıyor. `useSafeSignerGuard()` eklenip `isCurrentSignerSafeOwner` prop'u `SafeProposalCard`'a geçirilir. `canSign` şöyle güncellenir:
```ts
const canSign =
  currentSigner &&
  !hasSigned &&
  !proposal.canExecute &&
  (isCurrentSignerSafeOwner ?? SAFE_CONFIG.SIGNERS.some(s => ...)); // fallback
```

---

### 1.3 K-2 — `THRESHOLD: 2 as const` hard-code

**Ciddiyet:** Orta  
**Konum:** `safe/config.ts:32`

**Mevcut durum:** Safe threshold değeri blockchain'den dinamik okunmuyor; env'de de yok. Safe threshold'u değiştirilirse kod güncellenmeden UI yanlış gösterir.

**İlgili veri:** Safe TX Service `/v1/safes/{safe}/` endpoint'i `threshold` alanı döndürüyor. `useSafeSignerGuard` / `getSafeOwnersWithCache` bu endpoint'i zaten çağırıyor.

**Olası çözümler:**

| # | Çözüm | Açıklama | Zorluk |
|---|-------|----------|--------|
| 1 | API yanıtından `threshold` oku | `getSafeOwnersWithCache` genişletilir veya `getSafeMetadata(safe)` ayrı fonksiyon; `{ owners, threshold }` döner. Context/store'da tutulur. | Orta |
| 2 | `NEXT_PUBLIC_SAFE_THRESHOLD` env | Deploy sırasında set edilir. Esnek ama manuel güncelleme gerekir. | Düşük |
| 3 | Threshold'u sadece gösterim için kullan | Şu an `canExecute` Safe TX Service'den gelen `proposal.canExecute` ile belirleniyor; threshold UI'da "X/Y imza" gösterimi için kullanılıyor olabilir. Kullanım yerleri taranmalı. | - |

**Önerilen yaklaşım:** Önce `SAFE_CONFIG.THRESHOLD`'un kullanıldığı yerler tespit edilmeli. Eğer sadece "2/3 imza" gibi gösterim için kullanılıyorsa, API'den gelen `threshold` ve `owners.length` kullanılabilir. `NEXT_PUBLIC_SAFE_THRESHOLD` env fallback olarak eklenebilir.

---

### 1.4 K-3 — Sepolia-only hard-code ✅ UYGULANDI (17 Mart 2026)

**Ciddiyet:** Orta  
**Konum:** `safe/config.ts`, `TransactionCard.tsx`, `TransactionHistoryWidget.tsx`, `SafeProposalCard.tsx`, `SafeTransactionModal.tsx`, `FactoryProposalModal.tsx`, `AlertsSidebar.tsx`, `alerts/page.tsx`

**Önceki durum:**
- `ETHERSCAN_BASE = "https://sepolia.etherscan.io"` — 7+ dosyada tekrarlanıyor
- `SAFE_CONFIG.CHAIN_ID = 11155111` — sabit
- `SAFE_APP_BASE = "https://app.safe.global"` — 6 dosyada tekrarlanıyor (bu chain-agnostic, sorun değil)

**Etki:** Mainnet geçişi birden fazla dosyada değişiklik gerektirir.

**Olası çözümler:**

| # | Çözüm | Açıklama | Zorluk |
|---|-------|----------|--------|
| 1 | `getEtherscanBase()` merkezi kullan | `lib/format.ts` zaten `getEtherscanBase()` var; `NEXT_PUBLIC_ETHERSCAN_BASE` env ile override. Tüm bileşenler bu fonksiyonu kullanmalı. | Düşük |
| 2 | `getExplorerUrl(chainId, type, value)` | `lib/config/network.ts` veya yeni `lib/explorer.ts`: `getExplorerUrl(chainId, "tx", hash)`, `getExplorerUrl(chainId, "address", addr)`. Chain ID'ye göre doğru base URL. | Orta |
| 3 | `getSafeAppUrl(chainId, safeAddress)` | Safe app URL'i chain'e göre: `https://app.safe.global/home?safe=sep:0x...` (Sepolia) veya `eth:0x...` (Mainnet). | Orta |

**Uygulanan çözüm:**
- `lib/config/explorer.ts` oluşturuldu: `getExplorerBaseUrl(chainId)`, `getExplorerTxUrl(chainId, txHash)`, `getExplorerAddressUrl(chainId, address)`
- Tüm `ETHERSCAN_BASE` sabitleri kaldırıldı; bileşenler merkezi explorer fonksiyonlarını kullanıyor
- `getEtherscanBase(chainId)` artık `getExplorerBaseUrl`'e delegate ediyor
- `NEXT_PUBLIC_ETHERSCAN_BASE` env ile override destekleniyor
- `NEXT_PUBLIC_CHAIN_ID` env ile varsayılan zincir ayarlanabiliyor

---

## 2. Proje Genelinde Hardcoded Değerler Listesi

### 2.1 Zincir / Ağ ile ilgili

| Konum | Değer | Açıklama |
|-------|-------|----------|
| `apps/dashboard/app/actions/page.tsx:44` | `"Sepolia"` | Statik ağ adı |
| `apps/dashboard/app/actions/page.tsx:95` | `11155111` | Chain ID kontrolü |
| `apps/dashboard/app/actions/page.tsx:99` | `"Sepolia"` | Switch network mesajı |
| `apps/dashboard/app/dashboard/page.tsx:50` | `"sepolia" \|\| "mainnet"` | İzin verilen ağlar |
| `apps/dashboard/app/dashboard/page.tsx:57` | `"Ethereum Sepolia"` | Mesaj metni |
| `apps/dashboard/app/dashboard/page.tsx:162` | `"Sepolia"` | Header metni |
| `apps/dashboard/components/ChainGuard.tsx:10` | `11155111` | Chain ID kontrolü |
| `apps/dashboard/components/ChainGuard.tsx:15` | `"Sepolia"` | Mesaj metni |
| `apps/dashboard/lib/safe/config.ts:33` | `11155111` | CHAIN_ID |
| `packages/contracts/src/addresses.ts:21` | `11155111` | SEPOLIA_CHAIN_ID fallback |
| `apps/worker/src/lib/webhook.ts:5,88,514,515,772` | `sepolia` | Network sabiti |
| `apps/worker/src/index.ts:42` | `"sepolia"` | Factory address network |
| `packages/contracts/src/abi.ts:16,21,33,39` | `"sepolia"` | Default network |
| `apps/worker/src/lib/get-contract-address.ts:35,46` | `sepolia` | Deployment path |

### 2.2 Etherscan / Explorer URL'leri

| Konum | Değer | Açıklama |
|-------|-------|----------|
| `apps/dashboard/components/AlertsSidebar.tsx:11` | `https://sepolia.etherscan.io` | ETHERSCAN_BASE |
| `apps/dashboard/components/factory/FactoryProposalModal.tsx:9` | `https://sepolia.etherscan.io` | ETHERSCAN_BASE |
| `apps/dashboard/components/tx-builder/SafeProposalCard.tsx:14` | `https://sepolia.etherscan.io` | ETHERSCAN_BASE |
| `apps/dashboard/components/tx-builder/SafeTransactionModal.tsx:15` | `https://sepolia.etherscan.io` | ETHERSCAN_BASE |
| `apps/dashboard/components/tx-builder/TransactionCard.tsx:46` | `https://sepolia.etherscan.io` | ETHERSCAN_BASE |
| `apps/dashboard/components/tx-builder/TransactionHistoryWidget.tsx:8` | `https://sepolia.etherscan.io` | ETHERSCAN_BASE |
| `apps/dashboard/app/alerts/page.tsx:11` | `https://sepolia.etherscan.io` | ETHERSCAN_BASE |
| `apps/dashboard/lib/format.ts:17` | `https://sepolia.etherscan.io` | getEtherscanBase fallback |
| `apps/dashboard/lib/config/network.ts:35,42` | `https://sepolia.etherscan.io`, `https://etherscan.io` | NETWORKS config |
| `apps/worker/src/lib/alert.ts:251` | `https://sepolia.etherscan.io` | ETHERSCAN_BASE fallback |
| `apps/worker/src/lib/verify-worker.ts:411-418` | chainId → base URL map | Hardcoded map |
| `infra/docker-compose.dev.yaml:78` | `https://sepolia.etherscan.io` | ETHERSCAN_BASE default |

### 2.3 Safe ile ilgili ✅ MERKEZİLEŞTİRİLDİ (17 Mart 2026)

| Konum | Değer | Açıklama |
|-------|-------|----------|
| `apps/dashboard/lib/safe/config.ts` | Merkezi config | CHAIN_ID, THRESHOLD, TX_SERVICE_URL env'den; getSafeAppUrl(), getChainShortName() |
| `SAFE_APP_BASE`, `SAFE_API_BASE_URL` | config'den export | Tek kaynak |
| `getSafeAppUrl(safeAddress, path, txId?)` | Merkezi URL builder | safe=sep:/eth: otomatik chain'e göre |

### 2.4 Limitler ve zamanlama

| Konum | Değer | Açıklama |
|-------|-------|----------|
| `apps/dashboard/components/tx-builder/TransactionHistoryWidget.tsx:87` | `limit: 20` | Audit log sayfa limiti |
| `apps/dashboard/app/alerts/page.tsx:230` | `limit: 100` | Alerts limit |
| `apps/dashboard/lib/hooks/useAlertStream.ts:7` | `1000` | RECONNECT_BASE_MS |
| `apps/dashboard/lib/hooks/useAlertStream.ts:103` | `2000` | Poll threshold |
| `apps/dashboard/lib/hooks/useAlertStream.ts:167` | `5000` | POLL_INTERVAL_MS |
| `apps/dashboard/lib/hooks/useAlerts.ts:23` | `10000` | staleTime |
| `apps/dashboard/lib/hooks/useAlerts.ts:26` | `1000` | retryDelay |
| `apps/dashboard/components/tx-builder/SafeProposalList.tsx:69` | `10000` | Clear success 10 sn |
| `apps/dashboard/components/tx-builder/SafeProposalList.tsx:111` | `2000` | Refresh delay |
| `apps/worker/src/index.ts:140` | `24 * 60 * 60 * 1000` | BACKFILL_FULL_INTERVAL_MS |
| `apps/worker/src/index.ts:164` | `2000` | Startup delay |

### 2.5 API / Servis URL'leri ✅ RPC MERKEZİLEŞTİRİLDİ (17 Mart 2026)

| Konum | Değer | Açıklama |
|-------|-------|----------|
| `apps/dashboard/lib/config/network.ts` | `getRpcUrl(chainId)` | Merkezi RPC; NEXT_PUBLIC_RPC_URL override |
| `apps/worker/src/lib/config.ts` | `getRpcUrl()` | Merkezi; WORKER_RPC_URL, WORKER_NETWORK |
| `apps/worker/src/lib/etherscan-client.ts:49-59` | chainId → apiUrl map | Etherscan API URL'leri |

### 2.6 Diğer sabitler

| Konum | Değer | Açıklama |
|-------|-------|----------|
| `apps/dashboard/lib/hooks/useFunctionAccessGuard.ts:51` | `30_000` | ROLE_CACHE_TTL_MS |
| `apps/dashboard/lib/hooks/useFunctionAccessGuard.ts:120` | `60_000` | SAFE_OWNER_CACHE_TTL_MS |
| `apps/dashboard/lib/tx-builder/validation.ts:121` | `10000n` | BPS_DENOM |
| `packages/contracts/src/addresses.ts:16` | `0x4c3cc71fe77dbbf26f653be449f1e51ddd0f3ef0` | Fallback ArtSenseV3 adresi |
| `foundry/script/HelperConfig.s.sol:13,17` | `11155111`, USDC mock adresi | Sepolia config |

---

## 3. Merkezileştirme ve Parametrik Hale Getirme Önerileri

### 3.1 Önerilen merkezi config yapısı

```
packages/config/  (veya apps/dashboard/lib/config/)
├── index.ts           # Tüm config export
├── network.ts         # Mevcut; genişletilecek
├── explorer.ts        # YENİ: getExplorerUrl(chainId, type, value)
├── safe.ts            # SAFE_CONFIG'den türet; chainId env'den
└── constants.ts       # Limitler, TTL'ler (env override ile)
```

### 3.2 Env değişkenleri ile parametrik kurulum

**Mevcut env'ler (ilgili):**
- `NEXT_PUBLIC_CHAIN_ID` — yok, eklenebilir
- `NEXT_PUBLIC_ETHERSCAN_BASE` — format.ts'de var
- `NEXT_PUBLIC_SAFE_ADDRESS` — var
- `NEXT_PUBLIC_SAFE_SIGNER_1/2/3` — var
- `NEXT_PUBLIC_SAFE_THRESHOLD` — yok, eklenebilir
- `SAFE_API_KEY` — var (server-side)

**Önerilen yeni/env genişletmeleri:**

| Env | Varsayılan | Açıklama |
|-----|------------|----------|
| `NEXT_PUBLIC_CHAIN_ID` | `11155111` | Aktif zincir ID; network config için |
| `NEXT_PUBLIC_ETHERSCAN_BASE` | (chainId'den türet) | Override için |
| `NEXT_PUBLIC_SAFE_THRESHOLD` | `2` | Fallback; API'den okunamazsa |
| `AUDIT_LOG_PAGE_LIMIT` | `20` | TransactionHistoryWidget |
| `ALERTS_PAGE_LIMIT` | `100` | Alerts sayfası |
| `SAFE_PROPOSAL_POLL_INTERVAL_MS` | `15000` | useSafeProposals |

### 3.3 Uygulama öncelik sırası

1. **Hızlı kazanımlar (düşük efor):**
   - Tüm `ETHERSCAN_BASE` sabitlerini `getEtherscanBase()` ile değiştir
   - `getEtherscanBase()` içinde `getNetworkByChainId(chainId).etherscanBaseUrl` kullan (chainId nereden? — `useActiveWalletChain()` veya `NEXT_PUBLIC_CHAIN_ID`)
   - `page.tsx` A-2: `getNetworkByChainId(chain?.id)` ile label ve chainId

2. **Orta efor:**
   - G-1: `SafeProposalCard`'a `isCurrentSignerSafeOwner` prop ekle
   - `lib/config/explorer.ts`: `getExplorerUrl(chainId, "tx"|"address", value)`
   - `getSafeAppUrl(chainId, safeAddress)` — Safe app linki chain'e göre

3. **Daha kapsamlı:**
   - K-2: Safe metadata (owners + threshold) context/store
   - `NEXT_PUBLIC_CHAIN_ID` env ile tüm chain kontrollerini tek kaynaktan
   - Limit ve TTL değerlerini env'e taşı

### 3.4 Worker tarafı

Worker'da `sepolia` hardcode'u:
- `getArtSenseFactoryAddress("sepolia")` — deployment JSON path
- `getArtSenseFactoryABI("sepolia")` — ABI seçimi
- `sepolia` chain from viem

**Öneri:** `WORKER_NETWORK` veya `CHAIN_ID` env; `getArtSenseFactoryAddress(process.env.WORKER_NETWORK ?? "sepolia")` gibi.

---

## 4. Özet

| Problem | Önerilen çözüm | Öncelik |
|--------|----------------|---------|
| A-2 | `getNetworkByChainId(chain?.id)` kullan; network.label, network.chainId | Yüksek |
| G-1 | `SafeProposalCard`'a `isCurrentSignerSafeOwner` prop; `SafeProposalList`'ten geçir | Yüksek |
| K-2 | API'den threshold oku veya `NEXT_PUBLIC_SAFE_THRESHOLD` env | Orta |
| K-3 | Tüm ETHERSCAN_BASE → `getEtherscanBase()` veya `getExplorerUrl(chainId, ...)` | Yüksek |
| Genel | Merkezi `lib/config/explorer.ts`, `NEXT_PUBLIC_CHAIN_ID` env | Orta |

**Hardcoded değer sayıları (kod değişikliği gerektiren):**
- Etherscan URL: 7+ dosya
- Chain ID / Sepolia: 10+ dosya
- Safe config: 3 dosya (config.ts + 2 bileşen)
- Limit/TTL: 5+ dosya

Bu dokümanda kod değişikliği yapılmamıştır; sadece analiz ve öneriler sunulmuştur.
