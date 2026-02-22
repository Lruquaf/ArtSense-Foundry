# Batch JSON verileri

Bu klasör batch script'lerin okuduğu JSON dosyalarını içerir.

## purchaseweb2_batch.json

`PurchaseWeb2Batch.s.sol` ile kullanılır. Her satırda bir alıcı ve miktar.

**Format:**
```json
{
  "count": 2,
  "items": [
    { "name": "Etiket", "qty": 2, "to": "0x..." },
    { "name": "Etiket2", "qty": 1, "to": "0x..." }
  ]
}
```

- **name**: Sadece log için (contract'a gitmez).
- **to**: Alıcı adresi.
- **qty**: Satın alınacak adet.

**Kullanım:** `BATCH_JSON=script/data/purchaseweb2_batch.json make web2purchase-batch NET=anvil`

Bir adımda revert olursa script durur; simülasyon fail olduğu için hiçbir tx broadcast edilmez. Kalan satırlarla devam etmek için JSON'u güncelleyip (count ve items'ı kalanlarla) tekrar çalıştırın.

## payproceeds_batch.json

`PayProceedsBatch.s.sol` ile kullanılır. Her satırda bir tokenId ve onchain bilgisi.

**Format:** `script/Interactions/PayProceedsBatch.s.sol` başlığındaki örnek JSON'a bakın.

**Kullanım:** `BATCH_JSON=script/data/payproceeds_batch.json make payproceeds-batch NET=anvil`

# Batch Purchase (PurchaseWeb2Batch) – Kullanım ve Hata Davranışı

## Özet

`PurchaseWeb2Batch` script'i, `BATCH_JSON` env ile verilen path (örn. `script/data/purchaseweb2_batch.json`) içindeki `count` ve `items[]` listesine göre ardışık `purchaseForWeb2User(to, qty)` çağrıları yapar. Her satır tek bir on-chain işlem (tx) olarak gönderilir; tx'ler script içinde sırayla üretilir ve Forge tarafından ardışık broadcast edilir.

---

## 1. JSON formatı

Dosya yolu env ile verilir: `BATCH_JSON=script/data/purchaseweb2_batch.json`.

Örnek içerik:

```json
{
  "count": 3,
  "items": [
    { "name": "Ahmet Yılmaz", "qty": 2, "to": "0x70997970C51812dc3A010C7d01b50e0d17dc79C8" },
    { "name": "Ayşe Kaya", "qty": 1, "to": "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC" },
    { "name": "Mehmet Demir", "qty": 1, "to": "0x90F79bf6EB2c4f870365E785982E1f101E93b906" }
  ]
}
```

- `count`: İşlenecek satır sayısı (items uzunluğu ile uyumlu olmalı).
- `items`: Her eleman `name` (string, takip için; konsol log'da gösterilir), `qty` (uint), `to` (address). Key sırası alfabetik (`name`, `qty`, `to`) kalabilir.

---

## 2. Komut

Proje kökü `foundry/` iken:

```bash
# Varsayılan batch dosyası
make web2purchase-batch NET=anvil BATCH_JSON=script/data/purchaseweb2_batch.json

# Sepolia
make web2purchase-batch NET=eth-sepolia BATCH_JSON=script/data/purchaseweb2_batch.json

# Kısayollar
make web2purchase-batch-anvil BATCH_JSON=script/data/purchaseweb2_batch.json
make web2purchase-batch-eth-sepolia BATCH_JSON=script/data/purchaseweb2_batch.json
```

`BATCH_JSON` zorunludur; verilmezse Makefile uyarı verir.

---

## 3. Hata senaryosu: n. adımda revert (gas, sale kapalı, limit vb.)

### Forge script nasıl çalışır?

1. Script bir kez **simüle** edilir (tüm döngü ve contract çağrıları çalıştırılır).
2. Simülasyon **başarılı** biterse, toplanan tx'ler **sırayla broadcast** edilir.
3. Simülasyon **revert** ederse (n. adımda contract revert), script orada durur ve **hiçbir tx broadcast edilmez**.

Yani: **n. adımda revert = tüm script simülasyonu fail = chain’e hiç tx gitmez.**

### Konsolda ne görürsün?

- Önce tüm “Step i/count” ve “to=… qty=…” log’ları sırayla gelir.
- **Fail eden adımda** (ör. 5. adımda `purchaseForWeb2User` revert ederse):
  - Son log satırı: `Step 5/10` ve `to=0x... qty=...` (fail eden satır).
  - Ardından Forge’un revert çıktısı: contract’taki revert sebebi (örn. `SaleNotEnabled()`, `ExceedsPublicSupply()`, gas yetersiz vb.).
- Process **exit code != 0** ile çıkar; Make/CI bunu hata olarak görür.

Örnek (kavramsal):

```text
...
Step 4/10
  to=0x... qty=2
Step 5/10
  to=0x... qty=3
Error: ...
  [revert reason from contract]
```

Bu senaryoda **0 tx** chain’e gider; bakiyeler değişmez.

### Ne yapmalısın?

1. **Sebebi düzelt**: Gas, sale açık mı, supply/limit, due date vb. contract kurallarını kontrol et.
2. **purchaseweb2_batch.json’u güncelle**: Fail eden satırı (veya geçici olarak sorunlu adresleri) çıkarıp `count` ve `items`’ı buna göre güncelle.
3. **Tekrar çalıştır**: Aynı komutla (`make web2purchase-batch ... BATCH_JSON=...`) yeniden koş.

“n. adım fail oldu, önceki 1..n-1 tx’ler chain’e gitti mi?” sorusu: **Hayır.** Bu tasarımda simülasyon fail olunca hiç tx gönderilmediği için **partial success yok**; ya hepsi simüle olur ve sonra hepsi broadcast edilir, ya da hiçbiri gönderilmez.

---

## 4. İsteğe bağlı: “Partial success” (fail edeni atla, diğerlerini gönder)

Şu anki script **fail eden adımda durur**; kalan adımlar hiç çalışmaz ve hiç tx broadcast edilmez.

İstersen script’i **try/catch** ile değiştirip:
- Bir adım revert ederse: sadece o adımı atla, log’a “Step N failed: …” yaz, döngüye devam et.
- Döngü bitince: sadece **başarılı** adımların tx’leri broadcast edilir; fail edenler chain’e gitmez.

Bu durumda:
- **Göreceğin**: “Step 3 failed: …” gibi log’lar; sonunda “Done” ve sadece başarılı tx’lerin listesi.
- **Davranış**: Bazı satırlar atlanır, bazıları chain’e gider; batch’i tekrar koşmadan önce hangi adreslerin gerçekten mint aldığını takip etmen gerekir (log’ları saklamak veya contract state’e bakmak).

Bu “skip on failure” mantığını eklemek istersen, `PurchaseWeb2Batch.s.sol` içinde ilgili döngüde `try ArtSenseV2(mostRecent).purchaseForWeb2User(to, qty) { ... } catch { console.log("Step ... failed"); }` şeklinde bir blok eklemen yeterli; mevcut örnek kasıtlı olarak “fail = tüm batch iptal” davranışında bırakıldı.

---

## 5. Özet tablo

| Durum | Simülasyon | Broadcast | Konsol |
|-------|------------|-----------|--------|
| Tüm adımlar başarılı | OK | Tüm tx’ler gönderilir | Step 1/N … Step N/N, Done |
| n. adımda revert | n. adımda fail | Hiç tx yok | Step 1/N … Step n/N, sonra revert mesajı |
| (Try/catch variant) n. adım revert | Devam eder | Sadece başarılı adımların tx’leri | “Step n failed” log’u, sonra Done |

Bu dosya ve `PurchaseWeb2Batch.s.sol` içindeki NatSpec yorumları, hata davranışını tek bir yerde toplar; komut ve JSON formatı aynı kalır.
