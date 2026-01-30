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
