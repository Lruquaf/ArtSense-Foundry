# Hata Yönetimi ve Revert Decode

Actions ve Factory sekmesinde işlem hatalarının (revert) kullanıcıya anlamlı mesajlarla gösterilmesi için kullanılan yapı ve hata kaynakları.

## Modül

- **`apps/dashboard/lib/tx-builder/decode-revert.ts`**
  - Revert verisini (veya viem’in hata mesajındaki selector’ı) ArtSenseV3 ABI ile eşleştirir.
  - `formatContractError(error)` tüm akışlarda tek giriş noktasıdır.

## “not found on ABI” hatası nereden geliyor?

Single EOA akışında işlem **prepareContractCall** ile hazırlanıyor (`useTxBuilder.ts`). Böylece thirdweb/viem’e kontratın **tam ABI’ı** (custom error’lar dahil) geçiyor; `estimateGas` sırasında revert olursa viem bu ABI ile decode etmeye çalışıyor. Eski kullanım **prepareTransaction** idi: sadece `to`, `data`, `value` gönderildiği için revert decode edilirken kullanılacak ABI yoktu, viem “Encoded error signature … not found on ABI” atıyordu. Şu an hem prepareContractCall (kaynakta doğru decode) hem de decode-revert (mesajdaki selector’dan yedek çözüm) kullanılıyor.

## Hata Kaynakları (Akışa Göre)

### 1. Single EOA

- **Kaynak:** Doğrudan ArtSenseV3 kontratına `sendTransaction`; revert = kontrat custom error.
- **ABI:** `LatestDeployment.json` → ArtSenseV3 ABI (custom error’lar dahil).
- **Durum:** thirdweb/viem bazen sadece fonksiyon ABI ile estimateGas yaptığı için decode sırasında `AbiErrorSignatureNotFoundError` atıyor; mesajda selector (örn. `0x4aaefde5`) geliyor.
- **Çözüm:** Selector’ı mesajdan parse edip `SELECTOR_TO_ERROR_NAME` (ABI’dan üretilen selector → error name map) ile eşleştiriyoruz; Türkçe açıklama `ERROR_MESSAGES`’tan geliyor.

### 2. EOA Batch (EIP-5792 / 7702)

- **Kaynak:** `wallet_sendCalls` (MetaMask EIP-7702); batch’teki ilk başarısız call revert eder.
- **Revert:** Yine ArtSenseV3 custom error olabilir; aynı ABI ve selector map kullanılıyor.
- **Ek:** Cüzdan/RPC hataları (limit, desteklenmeyen zincir vb.) farklı mesajlarla gelebilir; `formatContractError` genel metinleri de normalize ediyor.

### 3. Single Safe Tx

- **Kaynak:** Safe’in `execTransaction`’ı; içeride tek ArtSenseV3 (veya başka) call.
- **Revert:** Safe kontratı (GS0xx) veya inner call (ArtSenseV3).
- **Kod:** `lib/safe/execution.ts` içinde `parseRevertReason` + `formatContractError`; Safe’e özel mesajlar (GS013 vb.) korunuyor, diğer revert’ler decode-revert ile açıklanıyor.

### 4. Batch Safe Tx (MultiSend)

- **Kaynak:** Safe MultiSend; içeride birden fazla ArtSenseV3 (veya başka) call.
- **Revert:** Safe veya inner call’lardan biri; hangi call’ın revert ettiği Safe event’lerinden çıkarılabilir.
- **Decode:** Revert verisi/selector yine ArtSenseV3 ABI ve selector map ile decode ediliyor.

## Selector → Error Name Map

- ArtSenseV3 ABI’daki tüm `type: "error"` girdilerinden canonical signature (`ErrorName(type1,type2,...)`) alınıp `keccak256(signature).slice(0, 4)` ile selector hesaplanıyor.
- Örnek: `ArtSenseV3__TierQuantityMismatch()` → `0x4aaefde5`.
- Bu map, viem “Encoded error signature … not found on ABI” attığında mesajdaki selector ile eşleştirilerek kullanıcıya doğru error adı ve Türkçe metin gösteriliyor.

## Genişletme

- Yeni ArtSenseV3 custom error eklendiğinde: `LatestDeployment.json` (ve dolayısıyla ABI) güncellenirse map otomatik genişler; sadece `ERROR_MESSAGES`’a Türkçe metin eklenebilir.
- Factory veya Safe’e özel ek hata setleri gerekirse: Ayrı ABI’lar ve selector map’ler `decode-revert.ts` içinde eklenebilir; akış (Single EOA / Batch / Safe) aynı `formatContractError` üzerinden kalır.
