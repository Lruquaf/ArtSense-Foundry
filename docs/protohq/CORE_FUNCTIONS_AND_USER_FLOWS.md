# ProtoHQ - Temel Islevler ve Kullanici Akislari

**Tarih:** 31 Mart 2026  
**Durum:** Taslak v1  
**Amac:** 4 temel urun islevini (Overview, Activities, Alerts, Actions) kaynak-veri-isleme-sunum-kullanici akisina gore netlestirmek

---

## 1) Tasarim Prensibi (Kisa Ozet)

- Kullanici dili sade olur: teknik terimler gizlenir.
- Tüm kritik kararlar backend'de verilir (yetki, policy, dogrulama, audit).
- UI sadece etkile sim ve anlatim katmanidir.
- Her ekran su 3 soruya cevap verir:
  - Su an ne oluyor?
  - Risk var mi?
  - Bir sonraki en iyi adim ne?

---

## 2) Domain ve Baglam

Urun baglami:

- `Organization` -> sirket/ekip
- `Project` -> ortam veya urun birimi (dev/staging/prod benzeri)
- `Contract` -> yonetilen kontrat

Kullanici her zaman bir baglamda calisir:

`Organization > Project > Contract`

Bu baglam hem API query'lerine hem yetkiye hem cache anahtarlarina girer.

---

## 3) Islev 1 - Overview (Durum Kartlari)

## 3.1 Neleri Nereden Aliriz?

Kaynaklar:

- On-chain read RPC:
  - state variables
  - view function cagrilari
- Off-chain metadata:
  - kontrat profili/capability bilgisi
  - onceki snapshotlar (karsilastirma icin)

Input tipleri:

- Ham on-chain degerler (BigInt, address, timestamp)
- Kontrat capability seti (role mgmt, pausable, treasury vs.)

## 3.2 Nasil Isleriz?

Pipeline:

1. Contract profile okunur
2. Capability'ye gore kart seti secilir
3. Gerekli read'ler multicall/batch ile cekilir
4. Normalization:
   - unit conversion
   - tarih format
   - address short format
5. Derived metrics uretilir:
   - limit kullanim yuzdesi
   - kalan sure
   - health score
6. Cache'e yazilir (kisa TTL + force refresh opsiyonu)

## 3.3 Kullaniciya Nasil Sunariz?

Kart gruplari:

- **Anlik Durum** (durum gostergeleri)
- **Risk/Health** (sorun sinyalleri)
- **Performans Ozet** (kisa trend)

UI davranisi:

- Varsayilan sade kartlar
- "Detayi gor" ile teknik detay acilir
- "Neden bu oneri?" tooltip/aciklama

## 3.4 Overview Kullanici Akisi

1. Kullanici kontrat secer
2. 1-2 saniye icinde kartlar yuklenir
3. Sistem bir anomali gorurse "Dikkat gerekebilir" etiketi cikar
4. Kullanici karttan:
   - Activities'e gider (sebebi gormek icin)
   - Alerts'e gider (kural olusturmak icin)
   - Actions'a gider (mudahale etmek icin)

---

## 4) Islev 2 - Activities (Aktivite Kartlari)

## 4.1 Neleri Nereden Aliriz?

Kaynaklar:

- Zincir eventleri (webhook + backfill)
- Isleme metadatasi (block time, tx hash, actor, related events)
- Sistem aktiviteleri (alert tetiklenmesi, action sonucu gibi)

Input tipleri:

- Raw log/event payload
- Tx-level iliski bilgisi

## 4.2 Nasil Isleriz?

Pipeline:

1. Webhook event gelir
2. Signature dogrulama
3. Event decode + normalize
4. Idempotency kontrolu (`txHash-logIndex`)
5. Gruplama:
   - ayni tx altindaki iliskili olaylar
6. Zenginlestirme:
   - actor label
   - insan dili aciklama
   - onem derecesi (info/warn/critical)
7. DB'ye yazim + stream publish (SSE)

Backfill akisi:

- Baslangic blogundan chunk chunk cekim
- Eksik araliklari tamamlama
- Replay sonrasi consistency kontrolu

## 4.3 Kullaniciya Nasil Sunariz?

Sunum modeli:

- Kart veya timeline
- Filtreler:
  - aktivite tipi
  - tarih araligi
  - aktor
  - islem kimligi (tx)
- Kaydedilebilir filtre gorunumleri

Teknik terim azaltma:

- Event adi yerine kullanici dostu cumle:
  - "Yetki degistirildi"
  - "Yuksek tutarli islem gerceklesti"
  - "Satis durumu degisti"

## 4.4 Activities Kullanici Akisi

1. Kullanici "Son 24 saat" aktivitesini acar
2. Kritik bir kart gorur (warn/critical)
3. Karta tiklayip detay panelini acar
4. "Bu durum icin kural olustur" ile Alerts akisini baslatir

---

## 5) Islev 3 - Alerts (Uyari Kartlari)

## 5.1 Neleri Nereden Aliriz?

Kaynaklar:

- Activities stream (ana kaynak)
- Overview health sinyalleri
- Sistem saglik sinyalleri (index gecikmesi, webhook hatasi)

Input tipleri:

- Rule definitions (kullanicinin kurallari)
- Event/metric stream

## 5.2 Nasil Isleriz?

Pipeline:

1. Rule engine kurallari yukler
2. Yeni aktivite/sinyal geldiginde evaluate eder
3. Kosul saglanirsa alert olusur
4. Alert'e severity ve onerilen aksiyon eklenir
5. Notification kanalina dispatch edilir
6. Ack/snooze/escalation lifecycle takip edilir

Rule turleri:

- Esik bazli (tutar > X)
- Davranis bazli (Y dakika icinde N adet)
- Durum degisimi bazli (owner degisti, pause acildi)

## 5.3 Kullaniciya Nasil Sunariz?

Sunum:

- "Acil", "Takip et", "Bilgilendirme" sekmeleri
- Her alert kartinda:
  - ne oldu
  - neden onemli
  - onerilen sonraki adim

Etkilesim:

- `Acknowledge`
- `Snooze`
- `Create action`
- `Open related activity`

## 5.4 Alerts Kullanici Akisi

1. Kullanici hazir kural setini aktif eder
2. Alert tetiklenir, panelde gorunur
3. Kullanici alert kartindan:
   - nedenini okur
   - aktivite zincirini inceler
   - gerekli ise action baslatir
4. Alert kapatilir veya takip durumuna alinir

---

## 6) Islev 4 - Actions (Islem Kartlari)

## 6.1 Neleri Nereden Aliriz?

Kaynaklar:

- ABI/function listesi
- Contract capability/policy
- Kullanici role/permission bilgisi
- Simulasyon motoru (RPC/engine)

Input tipleri:

- Form parametreleri
- Yetki ve policy kontrolleri

## 6.2 Nasil Isleriz?

Pipeline:

1. Kullanici islem karti secer
2. Backend policy check yapar:
   - bu rol bu islemi yapabilir mi?
3. Parametre validasyonu
4. Dry-run/simulation:
   - tahmini sonuc
   - olasi hata
   - maliyet tahmini
5. Onay adimi (gerekirse multisig/proposal)
6. Execute/propose
7. Sonuc + audit log + activity kaydi

Guvenlik:

- Kritik islemlerde cift onay
- Revert decode + kullanici dilinde hata aciklama

## 6.3 Kullaniciya Nasil Sunariz?

Sunum:

- Islem katalogu:
  - Gunluk islemler
  - Yetki/guvenlik islemleri
  - Acil durum islemleri
- Her kartta:
  - ne ise yarar
  - risk seviyesi
  - geri alma durumu

UI dili:

- "Fonksiyon cagir" yerine "Islem baslat"
- "Execute" yerine "Uygula"
- "Proposal" yerine "Onaya gonder"

## 6.4 Actions Kullanici Akisi

1. Kullanici "Satisi durdur" islemini secer
2. Sistem risk ve etki alanini gosterir
3. Simulasyon sonucu basariliyse onay ister
4. Islem uygulanir veya onaya gonderilir
5. Sonuc Activities ve Alerts'e otomatik yansir

---

## 7) Uctan Uca Ortak Veri Akisi (Core Loop)

1. Kontrat verisi toplanir (read/event/system)
2. Normalize + enrich edilir
3. Store + stream edilir
4. Rule engine degerlendirir
5. Alert olusursa bildirir
6. Kullanici action alir
7. Action sonucu tekrar aktiviteye doner

Bu dongu, urunun ana deger dongusudur.

---

## 8) Backend-First Uygulama Sinirlari

Frontend'de olmayanlar:

- Yetki karari
- Rule evaluation
- Kritik veri dogrulama
- Islem guvenlik policy'si
- Audit kaydi kurallari

Frontend'de olanlar:

- Gorselles tirme
- Form ve etkile sim
- Filtreleme deneyimi
- Durum aciklamasi ve yonlendirme

---

## 9) Kullanici Segmentlerine Gore Akis

### 9.1 Owner (stratejik kullanici)

- Overview ile baslar
- Kritik alertleri izler
- Yuksek riskli islemleri onaylar

### 9.2 Operator (gunluk kullanim)

- Activities ekraninda calisir
- Uyari geldiginde prosedur uygular
- Duzgun yetki dahilinde action alir

### 9.3 Viewer (izleme)

- Tum gorunumleri okuyabilir
- Islem yapamaz
- Yalnizca raporlama/takip

---

## 10) MVP Scope (Ilk Teslimde Olmali)

- Organization/Project/Contract baglami
- Overview temel kart seti
- Activities stream + temel filtreler
- Hazir alert kurallari + ack
- Temel action katalogu + simulation
- Audit trail (minimum yeterlilik)

MVP disi (sonraki faz):

- Gelismis analytics
- Runbooks/otomasyon playbook
- Cok kanal bildirim orkestrasyonu
- AI destekli otomatik kural onerileri

---

## 11) Basari Kriterleri (Islev Bazli)

Overview:

- ilk yukleme suresi
- veri tazeligi

Activities:

- event gorunurluk gecikmesi
- filtre kullanim orani

Alerts:

- false positive orani
- alert->aksiyon donusum orani

Actions:

- simulation basari orani
- failed execution orani

---

## 12) Acik Kararlar (Birlikte Netlestirilecek)

1. Ilk etapta desteklenecek chain listesi
2. ABI import UX'i (otomatik + manual dengesi)
3. Notification kanallari onceligi (email/in-app disinda)
4. Multisig/proposal entegrasyon kapsam derinligi
5. Hazir kural paketleri (domain'e gore)

Bu kararlar netlesince, endpoint ve schema seviyesinde "implementable spec" dokumani cikartilabilir.

