# Merge Çakışmaları — Çözüm Özeti

**Merge:** admin-dashboard → factory-v3  
**Durum:** Tüm çakışmalar çözüldü; merge commit yapılmaya hazır.

---

## Çakışan öğeler ve yapılanlar

### 1. `deleted by them: .DS_Store` ve `foundry/src/.DS_Store`

- **Anlam:** factory-v3 (biz) bu dosyalara sahipti, admin-dashboard (onlar) silmişti.
- **Karar:** Silmeyi kabul ettik — .DS_Store takip etmiyoruz.
- **Yapılan:** `git rm .DS_Store` ve `git rm foundry/src/.DS_Store`.

---

### 2. `added by them` / `added by us` — foundry/test/invariant/

- **ArtSenseV2Optimized** (Handler.t.sol, Invariant.t.sol): admin-dashboard’da vardı, factory-v3’te yoktu.
- **ArtSenseV3** (Handler.t.sol, Invariant.t.sol): factory-v3’te vardı, admin-dashboard’da yoktu.
- **Karar:** İkisini de tuttuk — hem V2Optimized hem V3 invariant testleri kalsın.
- **Yapılan:** Her iki klasör de stage edildi:  
  `foundry/test/invariant/ArtSenseV2Optimized/` ve `foundry/test/invariant/ArtSenseV3/`.

---

### 3. `both deleted: test/invariant/ArtSenseV2Optimized/*.t.sol`

- **Anlam:** Kökteki `test/` artık yok (factory-v3’te foundry’e taşındı; admin-dashboard’da da kök test bu dosyalara sahip değildi). İki tarafta da “silinmiş” durumda.
- **Karar:** Silinmiş kalsın (kökte test/ olmayacak).
- **Yapılan:** `git add test/invariant/ArtSenseV2Optimized/Handler.t.sol` ve `Invariant.t.sol` ile silme kaydedildi.

---

## Merge sonrası not: kökteki `broadcast/`

Merge ile admin-dashboard’dan **kökte** `broadcast/` (31337 anvil logları) geldi. Asıl broadcast’in **foundry/broadcast/** altında olması hedefleniyordu. İsterseniz:

- **Seçenek A:** Kökteki `broadcast/` klasörünü silip sadece `foundry/broadcast/` kullanın; veya  
- **Seçenek B:** Kök `broadcast/` kalsın (tarih/arşiv için), yeni çalışmalarda hep `foundry/broadcast/` kullanın.

Kök `broadcast/`’i ignore etmek için `.gitignore`’a `/broadcast/` ekleyebilirsiniz (sadece kök; foundry/broadcast etkilenmez).

---

## Sırada ne var?

1. Merge commit’i atın:
   ```bash
   git commit -m "merge: admin-dashboard into factory-v3 (monorepo)"
   ```
2. İsteğe bağlı: Kök `broadcast/`’i kaldırın veya .gitignore’a ekleyin.
3. Push: `git push origin factory-v3`
