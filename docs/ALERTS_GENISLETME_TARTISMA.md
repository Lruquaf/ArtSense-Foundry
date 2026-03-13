# Alert Sistemi Genişletme — Tartışma ve Öneriler

> **Amaç:** Karşılaşabileceğimiz event ve senaryoları düşünerek hangi seviye, hangi tip, nasıl alertlere sahip olmalıyız — fikir alışverişi. Kod değişikliği yok.

---

## 1. Mevcut Kapsam Özeti

### 1.1 Event Tabanlı Alertler (event-alerts.ts)

| Event | Tip | Severity | Kod | Durum |
|-------|-----|----------|-----|-------|
| Withdraw | event_financial | high | withdraw | ✅ Her event |
| Deposit | event_financial | high | deposit | ✅ Her event |
| Refunded | event_sales | high | refund_spike | ✅ Sadece spike (>5/dk) |
| ProceedsPaid | event_financial | high | proceeds_paid_spike | ✅ Sadece spike (>10/dk) |
| Purchased | event_sales | high | purchased_large | ✅ Sadece >5 adet |
| PaymentTokenUpdated | event_admin | high | payment_token_updated | ✅ Her event |
| DueDateUpdated | event_admin | medium | due_date_updated | ✅ Her event |
| SaleEnabledUpdated | event_admin | low | sale_enabled_updated | ✅ Her event |
| OwnershipTransferred | event_admin | critical | ownership_transferred | ✅ Her event |
| WalletLimitExclusionUpdated | event_admin | medium | wallet_limit_exclusion_updated | ✅ Her event |
| RoleGranted | event_admin | critical | role_granted | ✅ Her event |
| RoleRevoked | event_admin | critical | role_revoked | ✅ Her event |
| RoleAdminChanged | event_admin | critical | role_admin_changed | ✅ Her event |

### 1.2 Operasyonel Alertler

| Kaynak | Kod | Severity | Durum |
|--------|-----|----------|-------|
| webhook.ts | webhook_fail | high | ✅ |
| webhook.ts | webhook_recovered | low | ✅ |
| webhook.ts | webhook_signature_invalid | high | ✅ |
| factory-webhook-handler | artsense_created | critical | ✅ |
| factory-webhook-handler | webhook_variable_update_failed | high | ✅ |
| backfill.ts | backfill_error | medium | ✅ |
| backfill.ts | backfill_recovered | low | ✅ |
| backfill.ts | backfill_summary | low | ✅ |
| index.ts | worker_started | low | ✅ |

---

## 2. Sistemdeki Tüm Event Tipleri vs. Alert Kapsamı

`EventType` tanımına göre mevcut eventler:

| Event | Alert var mı? | Öneri |
|-------|---------------|-------|
| **Transfer** | ❌ | Token transferi — NFT el değiştirme. Operasyonel değil ama audit için önemli. |
| **Purchased** | Kısmen (>5 adet) | Normal satış (1–5 adet) için low alert? |
| **Refunded** | Kısmen (spike) | Bireysel refund için medium? |
| **ProceedsPaid** | Kısmen (spike) | Bireysel ödeme için low? |
| **Withdraw** | ✅ | — |
| **Deposit** | ✅ | — |
| **OwnerMinted** | ❌ | Rezerve mint — admin işlemi, önemli. |
| **TokenURIsUpdated** | ❌ | Metadata değişikliği — nadir, düşük öncelik. |
| **ContractURIUpdated** | ❌ | Kontrat metadata — nadir. |
| **SaleEnabledUpdated** | ✅ | — |
| **MaxPerWalletUpdated** | ❌ | Cüzdan başına limit değişti — satış politikası. |
| **PaymentTokenUpdated** | ✅ | — |
| **SaleQuantitiesUpdated** | ❌ | Public/reserve miktar değişikliği. |
| **SalePricesUpdated** | ❌ | Fiyat değişikliği — finansal etki. |
| **RefundParamsUpdated** | ❌ | İade parametreleri — politika değişikliği. |
| **DueDateUpdated** | ✅ | — |
| **AuctionProceedsPerTokenUpdated** | ❌ | Açık artırma parametresi. |
| **OwnershipTransferred** | ✅ | — |
| **WalletLimitExclusionUpdated** | ✅ | — |
| **RoleGranted/Revoked/AdminChanged** | ✅ | — |
| **ArtSenseCreated** | ✅ (Factory) | — |

---

## 3. Önerilen Yeni Alertler — Event Tabanlı

### 3.1 Bireysel Event Alertleri (Spike Dışı)

| Event | Tip | Severity | Kod | Durum / Gerekçe |
|-------|-----|----------|-----|-----------------|
| **Refunded** | event_financial | medium? | refund | Gürültü riski yüksek, **şimdilik uygulanmayacak** (sadece spike kalıyor). |
| **ProceedsPaid** | event_financial | low? | proceeds_paid | Gürültü riski yüksek, **şimdilik uygulanmayacak** (sadece spike kalıyor). |
| **Purchased** | event_sales | low? | purchased | Gürültü riski yüksek, **şimdilik uygulanmayacak** (sadece büyük alım kalıyor). |
| **Transfer** | event_sales | low? | transfer | ERC721 Transfer çok sık, **şimdilik uygulanmayacak**. |
| **OwnerMinted** | event_admin | medium | owner_minted | **Karar:** Rezerve mint için **medium** seviye alert eklenecek. |

**Not:** İlk genişletme fazında sadece **OwnerMinted** için bireysel alert implemente edilecek; diğer bireysel event alertleri (Refunded/ProceedsPaid/Purchased/Transfer) ileride ihtiyaç olursa ele alınacak.

### 3.2 Admin/Config Eventleri

| Event | Tip | Severity | Kod | Durum / Gerekçe |
|-------|-----|----------|-----|-----------------|
| **MaxPerWalletUpdated** | event_admin | medium | max_per_wallet_updated | **Karar:** Satış limiti değişimi için medium alert eklenecek. |
| **SaleQuantitiesUpdated** | event_admin | medium | sale_quantities_updated | **Karar:** Public/reserve miktar değişikliği için medium alert eklenecek. |
| **SalePricesUpdated** | event_admin | medium | sale_prices_updated | **Karar:** Fiyat değişimi için **medium** seviye alert eklenecek. |
| **RefundParamsUpdated** | event_admin | medium | refund_params_updated | **Karar:** İade parametre değişimi için medium alert eklenecek. |
| **AuctionProceedsPerTokenUpdated** | event_admin | medium | auction_proceeds_updated | **Karar:** Açık artırma parametresi değişimi için medium alert eklenecek. |
| **TokenURIsUpdated** | event_admin | low? | token_uris_updated | Metadata güncellemesi; **karar:** alert ihtiyacı yok, **şimdilik eklenmeyecek**. |
| **ContractURIUpdated** | event_admin | low? | contract_uri_updated | Kontrat metadata; **karar:** alert ihtiyacı yok, **şimdilik eklenmeyecek**. |

**Not:** `SalePricesUpdated` için başlangıçta high önerilmişti; son karar tüm bu config eventlerinin **medium** seviyede tutulması yönünde.

---

## 4. Önerilen Operasyonel Alertler

### 4.1 Altyapı / Bağlantı Hataları

| Senaryo | Önerilen Kod | Severity | Nerede tetiklenir? |
|---------|--------------|----------|-------------------|
| DB bağlantı hatası | db_connection_error | critical | Prisma client error handler |
| RPC/Alchemy erişim hatası | rpc_connection_error | high | getLogs, getBlockNumber fail |
| Alchemy webhook variable güncelleme hatası | webhook_variable_update_failed | ✅ Mevcut | factory-webhook-handler |

**Tartışma:** DB/RPC hataları genelde exception fırlatır; global error handler veya try-catch içinde `createAlert` gerekir. Worker crash ederse `worker_started` restart’ta tetiklenir.

### 4.2 Sync ve Backfill

| Senaryo | Kod | Severity | Durum |
|---------|-----|----------|-------|
| sync-known-contracts başarısız | sync_known_contracts_failed | medium | **Karar:** Operasyonel medium alert eklenecek. |
| sync-known-contracts toparlandı | sync_known_contracts_recovered | low | **Karar:** Başarılı toparlanma için low alert opsiyonel olarak eklenecek. |
| Backfill başladı | backfill_started | low | Opsiyonel bilgi amaçlı alert (mevcut backfill error/recovered/summary'ye ek). |

**Not:** `sync-known-contracts` için severity **medium** olarak belirlendi; diğer önerilen operasyonel alertler (webhook parse, verify worker vb.) aynı kalacak.

### 4.3 Verify Worker

| Senaryo | Önerilen Kod | Severity | Gerekçe |
|---------|--------------|----------|---------|
| Etherscan verify submit hatası | verify_submit_failed | medium | Kontrat doğrulama başarısız |
| Etherscan verify poll hatası | verify_poll_failed | low | Geçici olabilir |
| Verify başarılı | verify_success | low | Bilgi amaçlı |

**Tartışma:** Verify worker şu an alert üretmiyor. Fail durumları operatör için faydalı olabilir.

### 4.4 JSON Parse ve Diğer Webhook Hataları

| Senaryo | Önerilen Kod | Severity | Durum |
|---------|--------------|----------|-------|
| Webhook body JSON parse hatası | webhook_parse_error | high | ❌ Şu an sadece return |
| Factory webhook JSON parse hatası | webhook_parse_error | high | ❌ |

---

## 5. Severity Revizyonu (Karar)

Mevcut severity’lerin iş etkisine göre güncel kararlar:

| Kod | Mevcut | Yeni | Gerekçe |
|-----|--------|------|---------|
| sale_enabled_updated | low | **medium** | Satış aç/kapa önemli operasyonel karar — medium'a çekilecek. |
| due_date_updated | medium | **high** | Son ödeme tarihi finansal etki yaratır — high'a çekilecek. |
| wallet_limit_exclusion_updated | medium | medium | ✅ Uygun, değişiklik yok. |
| backfill_summary | low | low | ✅ Bilgi amaçlı, değişiklik yok. |
| backfill_recovered | low | low | ✅ Toparlanma bilgisi, değişiklik yok. |

---

## 6. Tip (Type) Sınıflandırması

Mevcut tipler: `operational`, `event_financial`, `event_sales`, `event_admin`, `event_security`.

**event_security:**
- Özellikle **güvenlik / yetki devri** odaklı eventler için kullanılıyor.
- Şu an kapsadığı eventler:
  - `OwnershipTransferred`
  - `RoleGranted`
  - `RoleRevoked`
  - `RoleAdminChanged`

**event_admin:**
- Kontrat konfigürasyonu, satış parametreleri gibi **idari/işsel ayarlar** için kullanılıyor.
- Örnekler: `PaymentTokenUpdated`, `SaleEnabledUpdated`, `DueDateUpdated`, `OwnerMinted`, `MaxPerWalletUpdated`, `SaleQuantitiesUpdated`, `SalePricesUpdated`, `RefundParamsUpdated`, `AuctionProceedsPerTokenUpdated`, `WalletLimitExclusionUpdated` vb.

İleride ihtiyaç olursa ayrıca `event_audit` / `event_compliance` gibi tipler eklenebilir.

---

## 7. Özel Senaryolar ve Edge Case’ler

### 7.1 Duplicate / Replay

- Aynı event (txHash+logIndex) iki kez işlenirse: DB unique constraint ile engelleniyor, `onInserted` tetiklenmiyor. Alert tekrarlanmaz. ✅

### 7.2 Backfill Stale Event’ler

- 24 saatten eski event’ler için per-event alert üretilmiyor. Bu bilinçli; eski event’ler için gürültü önleniyor.

### 7.3 Factory’dan Gelen ArtSenseCreated

- Factory webhook’tan gelen event için `artsense_created` critical alert var. sync-known-contracts’tan bulunan kontratlar için ayrı bir alert yok — bu kasıtlı mı?

### 7.4 Approval Event

- Webhook’ta Approval event’leri atlanıyor (gürültü). Alert yok. ✅ Uygun.

### 7.5 Çok Yüksek Hacim

- Örn. 1000 Refunded/dk: Her biri için alert = 1000 Slack mesajı. Spike + bireysel birlikte kullanılırsa flood riski var.
- **Öneri:** Bireysel alert’lerde opsiyonel eşik (örn. tutar > X USDC) veya sadece spike.

---

## 8. Öncelik Matrisi (Öneri)

| Öncelik | Kategori | Örnekler |
|---------|----------|----------|
| **Yüksek** | Eksik kritik event’ler | OwnerMinted, SalePricesUpdated |
| **Yüksek** | Operasyonel hata alertleri | sync_known_contracts_failed, webhook_parse_error |
| **Orta** | Admin config eventleri | MaxPerWalletUpdated, SaleQuantitiesUpdated, RefundParamsUpdated |
| **Orta** | Verify worker | verify_submit_failed |
| **Düşük** | Bireysel event (gürültü riski) | Refunded, ProceedsPaid, Purchased bireysel |
| **Düşük** | Bilgi amaçlı | backfill_started, verify_success, Transfer |

---

## 9. Sonuç ve Tartışma Soruları

1. **Bireysel Refunded/ProceedsPaid/Purchased:** Hepsi için alert mi, yoksa sadece spike/büyük işlem mi?
2. **Transfer:** Hiç mi, sadece mint (from=0x0) mi, yoksa hepsi mi?
3. **Admin config eventleri:** MaxPerWallet, SaleQuantities, SalePrices, RefundParams — hepsi alert’e alınmalı mı?
4. **Operasyonel:** sync-known-contracts fail, webhook JSON parse fail, verify fail — hangileri mutlaka olmalı?
5. **Severity:** sale_enabled_updated ve due_date_updated için revizyon yapılmalı mı?
6. **Yeni tip:** event_security veya event_audit gibi bir tip eklenmeli mi?

Bu sorulara verilecek yanıtlar, bir sonraki implementasyon adımlarını belirleyecektir.
