# Event Gruplama Karşılaştırması

Bu not, eski tx-bazlı frontend gruplaması ile güncel V3 gruplama mantığı arasındaki farkı özetler.

---

## 1. Eski Yaklaşım

- Her tx için tek bir primary seçiliyordu
- `Transfer` eventleri kendinden sonraki `Minted/BoughtRefunded` eventine bağlanıyordu
- Bu mantık V3 için artık geçerli değil; çünkü bu eventler emit edilmiyor

Sonuç:

- Aynı tx içindeki çoklu `Purchased` akışları tek kartta toplanabiliyordu
- Inventory satışı ile yeni mint aynı hiyerarşide doğru ayrışmıyordu
- Dashboard ve worker tarafı aynı gerçeği göstermiyordu

---

## 2. Yeni Yaklaşım

- Her primary event kendi group'unu oluşturur
- `Purchased` doğrudan `Transfer` child'larına bağlanır
- `OwnerMinted` ve `Refunded` doğrudan `Transfer` child'larına bağlanır
- `RoleGranted` için `DEFAULT_ADMIN_ROLE` istisnası korunur

---

## 3. Davranış Farkları

| Konu | Eski | Yeni |
|------|------|------|
| Purchased grouping | Tx başına tek kart | Her `Purchased` ayrı kart |
| Alt event modeli | `Purchased -> Minted/BoughtRefunded -> Transfer` | `Purchased -> Transfer` |
| Inventory satışı | Ayrı legacy event varsayımı | `Transfer.from == contract` ile anlaşılır |
| OwnerMinted | Transfer'ler bazen dağınık kalabiliyordu | Doğrudan child |
| Refunded | Semantik eşleşme zayıftı | `from=user`, `to=contract`, `tokenId` ile eşleşir |
| Sıralama | Çoğunlukla emit sırası | Aynı seviyede `logIndex DESC` |

---

## 4. Örnek

```text
logIndex 40: Transfer(to=Alice, tokenId=10)
logIndex 41: Transfer(to=Alice, tokenId=11)
logIndex 42: Purchased(buyer=Alice, quantity=2)
logIndex 50: Transfer(from=contract, to=Bob, tokenId=3)
logIndex 51: Purchased(buyer=Bob, quantity=1)
```

Yeni model:

- Group 1: `Purchased(Alice)` + iki transfer
- Group 2: `Purchased(Bob)` + inventory transferi

---

## 5. Sonuç

Karşılaştırmanın ana mesajı şudur:

- V3 için grouping artık `Minted` veya `BoughtRefunded` aramaz
- Satış akışının alt katmanı yalnızca `Transfer` eventleriyle temsil edilir
- Dashboard, worker testleri, shared event tipleri ve ABI bu gerçeğe göre hizalanmalıdır
