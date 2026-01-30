# Batch Pay Proceeds (PayProceedsBatch) – Kullanım ve Hata Davranışı

## Özet

`PayProceedsBatch` script'i, `BATCH_JSON` env ile verilen path (örn. `script/data/payproceeds_batch.json`) içindeki `count` ve `items[]` listesine göre ardışık `payProceeds(tokenId, onchain)` çağrıları yapar. Her satır tek bir on-chain işlem (tx) olarak gönderilir; tx'ler script içinde sırayla üretilir ve Forge tarafından ardışık broadcast edilir.

---

## 1. JSON formatı

Dosya yolu env ile verilir: `BATCH_JSON=script/data/payproceeds_batch.json`.

Örnek içerik:

```json
{
  "count": 3,
  "items": [
    { "amount": 10000000, "holder": "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", "name": "Ahmet Yılmaz", "onchain": true, "tokenId": 1 },
    { "amount": 20000000, "holder": "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC", "name": "Ayşe Kaya", "onchain": false, "tokenId": 2 },
    { "amount": 10000000, "holder": "0x90F79bf6EB2c4f870365E785982E1f101E93b906", "name": "Mehmet Demir", "onchain": true, "tokenId": 3 }
  ]
}
```

- `count`: İşlenecek satır sayısı (items uzunluğu ile uyumlu olmalı).
- `items`: Her eleman:
  - `name` (string): Takip için; konsol log'da gösterilir.
  - `holder` (address): Beklenen token sahibi adresi; log/doğrulama için (contract `ownerOf(tokenId)` kullanır).
  - `tokenId` (uint256): `payProceeds(tokenId, onchain)` için kullanılır.
  - `amount` (uint256): Beklenen ödeme miktarı; sadece log için (contract tokenInfo üzerinden hesaplar).
  - `onchain` (bool): `payProceeds(tokenId, onchain)` için kullanılır.

---

## 2. Komut

Proje kökü `foundry/` iken:

```bash
# Varsayılan batch dosyası
make payproceeds-batch NET=anvil BATCH_JSON=script/data/payproceeds_batch.json

# Sepolia
make payproceeds-batch NET=eth-sepolia BATCH_JSON=script/data/payproceeds_batch.json

# Kısayollar
make payproceeds-batch-anvil BATCH_JSON=script/data/payproceeds_batch.json
make payproceeds-batch-eth-sepolia BATCH_JSON=script/data/payproceeds_batch.json
```

`BATCH_JSON` zorunludur; verilmezse Makefile uyarı verir.

---

## 3. Hata senaryosu: n. adımda revert

### Forge script nasıl çalışır?

1. Script bir kez **simüle** edilir (tüm döngü ve contract çağrıları çalıştırılır).
2. Simülasyon **başarılı** biterse, toplanan tx'ler **sırayla broadcast** edilir.
3. Simülasyon **revert** ederse (n. adımda contract revert), script orada durur ve **hiçbir tx broadcast edilmez**.

Yani: **n. adımda revert = tüm script simülasyonu fail = chain'e hiç tx gitmez.**

### Konsolda ne görürsün?

- Önce tüm "Step i/count", "name=", "holder=", "tokenId=", "amount=", "onchain=" log'ları sırayla gelir.
- **Fail eden adımda** (ör. 2. adımda `payProceeds` revert ederse):
  - Son log satırları: `Step 2/3`, `name= Ayşe Kaya`, `holder= 0x...`, `tokenId= 2`, `amount= 20000000`, `onchain= false`.
  - Ardından Forge'un revert çıktısı: contract'taki revert sebebi (örn. `ProceedsNotAvailableYet()`, `ProceedsNotSet()`, zaten ödenmiş vb.).
- Process **exit code != 0** ile çıkar.

### Ne yapmalısın?

1. **Sebebi düzelt**: dueDate geçti mi, auctionProceedsPerToken set edildi mi, bu tokenId için proceeds zaten ödendi mi vb. kontrol et.
2. **payproceeds_batch.json'u güncelle**: Fail eden satırı (veya sorunlu tokenId'leri) çıkarıp `count` ve `items`'ı buna göre güncelle.
3. **Tekrar çalıştır**: Aynı komutla (`make payproceeds-batch ... BATCH_JSON=...`) yeniden koş.

---

## 4. Özet tablo

| Durum | Simülasyon | Broadcast | Konsol |
|-------|------------|-----------|--------|
| Tüm adımlar başarılı | OK | Tüm tx'ler gönderilir | Step 1/N … Step N/N, Done |
| n. adımda revert | n. adımda fail | Hiç tx yok | Step 1/N … Step n/N, sonra revert mesajı |

Bu dosya ve `PayProceedsBatch.s.sol` içindeki NatSpec yorumları, hata davranışını tek bir yerde toplar.
