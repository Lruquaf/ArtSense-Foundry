## Factory Sekmesi Implementasyon Planı

**Tarih:** 27 Şubat 2026  
**Amaç:** Dashboard uygulamasına yeni bir **Factory** sekmesi ekleyerek `ArtSenseFactory` kontratı üzerinden **ArtSenseV3** instancelarını **Safe proposal** yoluyla oluşturmak, bu akışı mevcut **Actions / Events / Alerts** mimarisi ve **audit log** sistemiyle entegre etmek.  
**Not:** Bu doküman yalnızca tasarım ve planlama içindir; burada tarif edilen adımlar henüz uygulanmamıştır.

---

## 1. Genel Bakış ve Hedefler

### 1.1 Yüksek Seviye Hedef

- **Yeni Factory sekmesi**:
  - `ArtSenseV3.InitParams` alanlarını alan bir **deploy formu**.
  - Bu formdan çıkan işlemler, **her zaman Safe proposal** olarak gönderilir (EOA ile direkt `createArtSense` çağrısı yapılmaz).
  - Factory üzerinden üretilen kontratların oluşturulma eventleri (`ArtSenseCreated`) **sadece bu sekmede** gösterilir.
- **Safe & audit log entegrasyonu**:
  - Safe owner olan cüzdan üzerinden `createArtSense` proposal’ları üretilir.
  - Bu proposal’lar ve execute edilen deploy işlemleri, worker üzerindeki **audit log API’si**ne yazılır ve `Actions` sayfasındaki audit log zaman çizelgesinde görünür.
- **Events refactor**:
  - Genel `Events` sekmesi, artık `ArtSenseCreated` akışını göstermez.
  - `ArtSenseCreated` eventleri yalnızca Factory sekmesinin kendi “factory events” listesinde yer alır.

### 1.2 Mimari Bağlam (Kısa Özet)

- **UI & Routing**
  - Ana layout: `apps/dashboard/app/layout.tsx` + `LayoutContent.tsx`
  - Top navigation: `apps/dashboard/components/Navigation.tsx`  
    Mevcut sekmeler: `Dashboard / Events / Alerts / Actions`
- **Events sekmesi**
  - Route: `apps/dashboard/app/events/page.tsx`
  - Veri kaynağı: worker API → `/api/events`, `/api/events/stream`  
    Hook: `apps/dashboard/lib/hooks/useEventStream.ts`
- **Alerts sekmesi**
  - Route: `apps/dashboard/app/alerts/page.tsx`
  - Veri kaynağı: worker API → `/api/alerts`, `/api/alerts/stream`  
    Hook: `apps/dashboard/lib/hooks/useAlertStream.ts`
- **Actions sekmesi**
  - Route: `apps/dashboard/app/actions/page.tsx`
  - Audit log görünümü: `TransactionHistoryWidget.tsx`  
    Hook: `useAuditLog` → worker API `/api/audit-log`
  - Safe proposal listesi ve işlemler: `SafeProposalList` ve ilgili hook’lar.
- **Factory & deployment bilgisi**
  - `foundry/LatestDeployment.json`  
    - `networks.sepolia.ArtSenseFactory.address`
    - `networks.sepolia.ArtSenseFactory.abi`
  - `foundry/src/ArtSenseFactory.sol`  
    - `createArtSense(ArtSenseV3.InitParams)` fonksiyonu  
    - `event ArtSenseCreated(address artsense, string name, string symbol, address deployer);`
- **Subgraph durumu**
  - Eski subgraph tabanlı çözüm (schema, factory.ts vb.) **artık kullanılmayacak**.  
  - Factory eventleri tamamen worker’ın **events API** katmanından ve zincirden beslenecek.

---

## 2. Factory Sekmesinin Rolü

Factory sekmesi iki temel işlevi birleştirir:

- **Safe Proposal Üretme:**
  - `ArtSenseV3.InitParams` formu ile `createArtSense` çağrısını üreten **Safe proposal**’lar.
  - İşlem hiçbir zaman doğrudan EOA ile gönderilmez; her zaman seçili Safe üzerinden gider (factory owner = Safe).
- **Factory Eventleri Gösterme:**
  - `ArtSenseCreated` ve ileride eklenecek olası diğer factory eventlerini listeleyen, filtreleyen bir görünüm.
  - Genel `Events` sekmesinden tamamen ayrıştırılmıştır.

Ek olarak:

- Sayfanın uygun bir bölümünde **Actions sayfasına yönlendirici** bir açıklama metni ve buton:
  - “Safe proposal’ların yönetimi ve tüm audit log kayıtları için Actions sekmesine gidin.”

---

## 3. Navigation ve Routing Değişiklikleri

### 3.1 Navigation’a Factory Sekmesinin Eklenmesi

- **Dosya:** `apps/dashboard/components/Navigation.tsx`
- **Değişiklikler:**
  - `navItems` dizisine yeni bir öğe eklenir:
    - `{ href: "/factory", label: "Factory" }`
  - Aktif tab belirleme mantığı (`pathname === item.href`) aynen kullanılabilir.

### 3.2 Yeni Route: /factory

- **Dosya:** `apps/dashboard/app/factory/page.tsx`
- **İskelet:**
  - `"use client"` ile client component.
  - Önerilen yapı:
    - Başlık ve kısa açıklama (`FactoryPage` bileşeni).
    - Wallet / Safe durumu ve network uyarıları.
    - Global pending Safe proposal uyarısı (varsa).
    - Sol tarafta `InitParams` formu (Safe proposal oluşturma).
    - Sağ/alt tarafta `FactoryEventsList` (factory eventleri).
    - Alt/yan bölümde `Actions` sekmesine yönlendiren açıklama ve buton.

---

## 4. Factory Kontratına Erişim (LatestDeployment + Thirdweb)

### 4.1 Config / Helper Katmanı

- **Hedef:** Dashboard app içinde `ArtSenseFactory` adresi ve ABI’sini reusable bir helper’a taşımak.
- Kaynak:
  - `foundry/LatestDeployment.json` içinden:
    - `networks.sepolia.ArtSenseFactory.address`
    - `networks.sepolia.ArtSenseFactory.abi`
- Örnek yaklaşım:
  - `apps/dashboard/lib/contracts.ts` benzeri bir dosyada:
    - `getFactoryAddress(network)`  
    - `getFactoryAbi()`  
    fonksiyonları tanımlanabilir.

### 4.2 Thirdweb Kullanımı

- Dashboard root layout zaten `ThirdwebProvider` ile sarmalanmış durumda.
- Factory sayfasında thirdweb’in hook’larıyla:
  - Aktif cüzdan ve bağlı Safe (mevcut Safe entegrasyonu ile uyumlu şekilde) okunur.
  - `ArtSenseFactory` kontratı üçüncü taraf client ile instantiate edilir (örneğin `useContract` / custom client).

---

## 5. Safe Sahipliği ve Pending Proposal Kuralları

### 5.1 Factory Owner = Safe Cüzdanı

- `ArtSenseFactory.owner()` fonksiyonu, ilgili Safe’in adresine ayarlanmıştır.
- UI tarafında:
  - Aktif wallet, bu Safe’in signer’ı olmalıdır (mevcut Actions/Safe akışıyla uyumlu).
  - Owner kontrolü sadece UX için; asıl güvenlik kontrattaki `onlyOwner` ile enforce edilir.

### 5.2 Global Pending Safe Proposal Kontrolü

- **Önemli:** Pending kontrolü sadece factory’ye özel değildir.
- **Kural:** Factory sekmesinden **yeni bir `createArtSense` proposal’ı**, ancak ilgili Safe için **hiçbir pending proposal yoksa** oluşturulabilir.

#### 5.2.1 Veri Kaynağı

- Mevcut Safe proposal listesi için kullanılan hook / API (Actions sekmesindeki `SafeProposalList`’in veri kaynağı) yeniden kullanılır:
  - Parametre: seçili Safe (veya Safe adresi).
  - Dönen veri: ilgili Safe için tüm pending proposal’lar.

#### 5.2.2 UI Davranışı

- Eğer **herhangi bir pending proposal** varsa:
  - `InitParams` formundaki **“Create / Deploy”** butonu **disable** edilir.
  - Üstte/yanında uyarı gösterilir:
    - “Bu Safe için bekleyen proposal’lar var. Yeni bir factory deploy proposal’ı oluşturmadan önce mevcut proposal’ları sonuçlandırın veya iptal edin.”
  - Uyarı içinde `/actions` sayfasına giden bir **“Actions’a git”** linki/butonu bulunur.
- Eğer pending proposal yoksa:
  - Form ve butonlar aktif, yeni `createArtSense` Safe proposal’ı üretilebilir.

---

## 6. InitParams Formu ve Safe Proposal Oluşturma Akışı

### 6.1 InitParams Analizi

- **Kaynak:** `foundry/src/ArtSenseV3.sol` içindeki `struct InitParams` tanımı.
- Alanların üç kategoriye ayrılması önerilir:
  - **Zorunlu temel alanlar:**
    - `name`, `symbol`
    - Satış başlangıç parametreleri
    - Payment token adresi
    - Fiyat ve miktar parametreleri
  - **Opsiyonel / advanced alanlar:**
    - Limitler, tarih aralığı, geri ödeme parametreleri vb.
  - **Geliştirici / teknik alanlar:**
    - Son kullanıcıya gösterilmesi gerekmeyen veya makul varsayılan verilebilecek alanlar.

### 6.2 Form Bileşeni

- Önerilen dosya: `apps/dashboard/components/factory/FactoryInitForm.tsx`
- Özellikler:
  - Controlled form state → `InitParams` ile bire bir map edilebilir JS nesnesi.
  - Validation (zorunlu alanlar, adres formatı, sayısal alanlar).
  - Hata mesajları ve helper text’ler.
  - Safe ve network durumu (örn. yanlış network, Safe seçilmemiş) için uyarılar.

### 6.3 Safe Proposal Oluşturma Akışı

- Kullanıcı formu doldurup `Create` butonuna tıkladığında:
  1. Validation çalışır, hatalar varsa kullanıcıya gösterilir.
  2. `InitParams` → ABI’ye uygun `createArtSense(initParams)` çağrısına encode edilir.
  3. Seçili Safe için mevcut Safe entegrasyonu (Actions’ta kullanılan) üzerinden:
     - **Yeni Safe proposal** oluşturulur:
       - `to = factoryAddress`
       - `data = encoded createArtSense(initParams)`
       - `value = 0` (varsayılan, değişiyorsa belirtilir)
  4. Proposal oluşturma işlemi sırasında:
     - Loading state + feedback (örn. “Safe proposal oluşturuluyor…”).
     - Hata durumunda kullanıcıya okunabilir mesaj.
  5. Başarılı olduktan sonra:
     - Kullanıcıya özet bir banner/toast:
       - “Factory için yeni deploy proposal’ı oluşturuldu. Detay ve onay işlemleri için Actions sekmesine gidin.”
     - Gerekirse proposal ID veya Safe tx hash bilgisi kısa bir şekilde gösterilebilir.

---

## 7. Audit Log Entegrasyonu (Actions Sekmesiyle Bağlantı)

### 7.1 Veri Modeli ve API (Özet)

- Audit log sistemi hali hazırda worker tarafında aşağıdakilerle modellenmiştir:
  - **Model:** `AuditLog` (Prisma / DB)
  - **API:** `/api/audit-log`  
    - `POST /api/audit-log` → yeni kayıt oluşturma  
    - `PATCH /api/audit-log/:id` → mevcut kaydı güncelleme  
    - `GET /api/audit-log` → kayıt listeleme
- Dashboard tarafında:
  - **Hook:** `useAuditLog`  
  - **Widget:** `TransactionHistoryWidget`  
    - Actions sekmesinde audit log zaman çizelgesini gösterir.

### 7.2 Factory Deploy İçin Yeni Audit Log Tipi

- Factory üzerinden yapılan deploy işlemleri için yeni bir `type` veya `code` değeri tanımlanır:
  - Örn. `factory_deploy`
- Audit log kaydında tutulması önerilen alanlar:
  - `factoryAddress`
  - `newContractAddress`
  - `name`, `symbol`
  - `deployer` (Safe üzerinden proposal/execute eden taraf veya Safe adresi)
  - `transactionHash`
  - `mode = "safe"`
  - Gerekirse `metadata` içinde `initParams` özet bilgisi.

### 7.3 Yazma Akışı

**Not:** Safe proposal oluşturma anında mı yoksa execute anında mı audit log’a yazılacağı, mevcut audit log stratejisi ile hizalı olmalıdır. Önerilen yaklaşım:

- **Proposal oluşturulduğunda:**
  - Audit log’a isteğe bağlı (opsiyonel) bir kayıt açılabilir (status: `pending`, `safeActionType: "propose"`).
  - Bu, Safe tarafında zaten genel olarak kullanılan pattern ile aynıdır.
- **Deploy execute edildiğinde (on-chain tx başarılı olduğunda):**
  - Audit log’a mutlaka bir **`factory_deploy`** kaydı yazılır:
    - `status: "success"` veya `"fail"`
    - `transactionHash`, `blockNumber`, `blockTimestamp`
    - `newContractAddress`, `name`, `symbol`

### 7.4 Actions UI Güncellemesi

- `TransactionHistoryWidget` ve ilgili bileşenler:
  - `type === "factory_deploy"` kayıtları için:
    - Özel ikon veya etiket (örn. “Factory deploy”).
    - Kontrat bilgisi: `name (symbol)` vurgulu gösterim.
    - Etherscan linki: `transactionHash` üzerinden.
  - Diğer tüm audit log kayıtları ile birlikte tek bir zaman çizelgesinde kalır.
- Böylece:
  - **Factory sekmesi**: deploy’u başlatır, kendi küçük özetlerini gösterir.
  - **Actions sekmesi**: tüm sistemin tek audit log merkezi olmaya devam eder.

---

## 8. Factory Eventleri (ArtSenseCreated) ve Events Sekmesinden Soyutlama

### 8.1 Veri Kaynağı: Worker Events API

- Subgraph çözümü kaldırıldığı için factory eventleri için tek kaynak:
  - Worker’ın **events ingestion** katmanı ve `/api/events` / `/api/events/stream` API’leri.
- `ArtSenseCreated` eventleri:
  - Worker içinde, event parsing ve normalize etme aşamasında `type: "ArtSenseCreated"` veya benzeri bir `eventType` ile temsil edilir.
  - Event objesinde en az şu alanlar bulunmalıdır:
    - `timestamp`
    - `transactionHash`
    - `factoryAddress`
    - `artsenseAddress` (yeni kontrat adresi)
    - `name`, `symbol`
    - `deployer`

### 8.2 Factory Sekmesinde Gösterim

- **Bileşen:** `FactoryEventsList` (önerilen)
- **Veri akışı:**
  - `useEventStream` veya benzeri bir hook’tan türetilen Factory’ye özel hook:
    - `filterType = "ArtSenseCreated"`
    - `filterAddress = factoryAddress`
  - İstedikçe backfill / incremental fetch endpoint’leri ile tarih aralığına göre daha fazla veri alınabilir.
- **UI özellikleri:**
  - Kolonlar:
    - Tarih / saat
    - `artsenseAddress` (Etherscan ve/veya dahili Dashboard linki)
    - `name`
    - `symbol`
    - `deployer` adresi
    - `transactionHash` (Etherscan linki)
  - Filtreler (opsiyonel):
    - Tarih aralığı
    - Deployer adresi

### 8.3 Events Sekmesinden Soyutlama

- **Amaç:** Genel `Events` sekmesi, Factory’nin yarattığı `ArtSenseCreated` eventlerini artık göstermesin.
- **Uygulama:**
  - `apps/dashboard/app/events/page.tsx` ve `useEventStream` kullanımında:
    - `type === "ArtSenseCreated"` eventleri default filtrede **hariç** tutulur.
  - Eğer Events UI’ında event tipi seçimi varsa:
    - `ArtSenseCreated` tipi kullanıcıya seçenek olarak sunulmaz.
  - Böylece:
    - `Events` sekmesi: ArtSenseV3 kontratlarına ait runtime eventlere odaklanır (mint, refund, transfer vb.).
    - `Factory` sekmesi: Contract creation (`ArtSenseCreated`) akışının tek kaynağı olur.

---

## 9. Kullanıcı Deneyimi ve Hata Senaryoları

### 9.1 Güvenlik ve Yetkilendirme

- Kontrat tarafında:
  - `createArtSense` fonksiyonu `onlyOwner` ile korunmaktadır (owner = Safe).
- UI tarafında:
  - Aktif wallet Safe signer değilse veya yanlış network’teyse:
    - Deploy formu ve butonlar disable edilir.
    - Açıklayıcı uyarılar gösterilir.
- Pending proposal kuralı:
  - İlgili Safe için **herhangi** pending proposal varsa yeni deploy proposal’ı oluşturulamaz.

### 9.2 Hata Yönetimi

- Safe API / proposal oluşturma hataları:
  - Kullanıcıya okunabilir mesajlar (örn. network hatası, imza reddi).
  - Deploy butonu otomatik tekrar enable edilir.
- Audit log API hataları:
  - Deploy / execute başarılı olsa bile, audit log yazımı başarısız olabilir.
  - Bu durumda non-blocking bir uyarı:
    - “Deploy başarılı ancak audit log kaydı oluşturulamadı; lütfen daha sonra tekrar deneyin.”

### 9.3 UX Önerileri

- Deploy sonrası:
  - Yeni oluşturulan `ArtSenseV3` kontratı, `SelectedContract` context’ine eklenebilir.
  - Kullanıcıya “Bu kontrata geç” gibi bir buton sunulabilir.
- Factory sekmesinde:
  - Son oluşturulan birkaç kontratın küçük bir listesi (örn. “Recent deployments”).
  - Her satırdan `Dashboard`, `Events`, `Actions` görünümlerine hızlı geçiş linkleri.

---

## 10. Test Stratejisi (Yüksek Seviye)

### 10.1 Unit / Integration (Frontend)

- Factory sayfası:
  - Navigation’da `Factory` tabının doğru şekilde göründüğü.
  - Safe bağlı değilken / yanlış network’teyken formun ve butonların kilitlenmesi.
  - Safe bağlı ve pending proposal **yokken**:
    - `InitParams` formunun çalışması, validation davranışı.
    - `Create` tıklandığında Safe proposal oluşturma helper’ının doğru parametrelerle çağrılması.
  - Safe bağlı ve **en az bir pending proposal varken**:
    - `Create` butonunun disable olması.
    - Uyarı metninin ve `Actions` linkinin görünmesi.

### 10.2 Manual E2E Senaryoları

- **Senaryo 1: Mutlu Yol (Deploy)**
  1. Safe owner cüzdanı ile login ol.
  2. Actions’ta Safe için hiç pending proposal olmadığını doğrula.
  3. Factory sekmesine git, `InitParams` formunu doldur.
  4. `Create` butonuna bas → Safe proposal oluşturulsun.
  5. Actions sekmesine git:
     - Yeni proposal’ın listede olduğunu,
     - Audit log timeline’da ilgili kaydın (varsa) göründüğünü doğrula.
  6. Safe proposal’ı execute et:
     - On-chain tx’in başarılı olduğunu,
     - Audit log’ta `factory_deploy` kaydının oluştuğunu doğrula.
  7. Factory sekmesine dön:
     - `ArtSenseCreated` eventinin Factory events listesinde göründüğünü kontrol et.

- **Senaryo 2: Pending Proposal Varken**
  1. Safe için başka bir kontrat üzerinde pending proposal oluştur.
  2. Factory sekmesine git:
     - `Create` butonunun disable olduğunu,
     - Uyarı metninin ve `Actions` linkinin göründüğünü doğrula.

- **Senaryo 3: Events Soyutlama**
  1. Herhangi bir yeni `ArtSenseV3` deploy et.
  2. `Events` sekmesine git:
     - `ArtSenseCreated` eventinin görünmediğini doğrula.
  3. `Factory` sekmesine git:
     - Aynı `ArtSenseCreated` eventinin Factory events listesinde göründüğünü doğrula.

- **Senaryo 4: Hata Durumları**
  - Safe imzası reddedildiğinde:
    - Uygun hata mesajı ve formun tekrar kullanılabilir hale gelmesi.
  - Audit log API hatası:
    - Deploy başarılı ama log yazılamadığında kullanıcıya bilgilendirme.

---

## 11. Adım Adım Implementasyon Sırası

Bu bölüm, yukarıdaki tasarım kararlarını gerçek koda dönüştürmek için takip edilebilecek **sıralı uygulama adımlarını** özetler. Adımlar **fazlara** bölünmüştür; her faz bağımsızca geliştirilebilir ve test edilebilir.

---

### Faz 1: Altyapı ve Kontrat Erişimi

#### Adım 1.1: Factory adresi ve ABI için helper oluşturma

- **Dosyalar:**
  - `foundry/LatestDeployment.json`
  - (Varsayılan) `apps/dashboard/lib/contracts.ts` veya benzer bir shared config dosyası
- **Yapılacaklar:**
  - `LatestDeployment.json` yapısını inceleyerek:
    - `networks.sepolia.ArtSenseFactory.address`
    - `networks.sepolia.ArtSenseFactory.abi`
    alanlarını okuyan küçük bir helper tasarla.
  - Dashboard projesinde (örn. `apps/dashboard/lib/contracts.ts`):
    - **Factory adresi** için bir fonksiyon:
      - `getFactoryAddress(): string`
    - **Factory ABI** için bir fonksiyon:
      - `getFactoryAbi(): any[]`
  - Bu helper, ileride hem Factory sekmesinde hem de başka yerlerde kullanılabilecek şekilde reusable olmalı.

#### Adım 1.2: Thirdweb ve Safe context’ini doğrulama

- **Dosyalar:**
  - `apps/dashboard/app/layout.tsx`
  - `apps/dashboard/app/LayoutContent.tsx`
  - Mevcut Safe entegrasyonu ve Thirdweb provider kullanılan yerler
- **Yapılacaklar:**
  - `ThirdwebProvider` konfigürasyonunu kontrol et:
    - Network olarak sepolia kullanıldığını,
    - RPC URL ve chain ID’nin `LatestDeployment.json` ile uyumlu olduğunu teyit et.
  - Safe entegrasyonunun (Actions sekmesinde kullanılan) hangi context / hook üzerinden sağlandığını belirle:
    - Örn. `useSafeProposals`, `useSafeContext`, `useSafeWallet` vb.
  - Bu context’in Factory sayfasında da kullanılabilir olduğundan emin ol (gerekirse provider kapsamını genişlet).

---

### Faz 2: Navigation ve /factory Route’unun İskeleti

#### Adım 2.1: Navigation güncellemesi

- **Dosya:** `apps/dashboard/components/Navigation.tsx`
- **Yapılacaklar:**
  - `navItems` dizisine `{ href: "/factory", label: "Factory" }` ekle.
  - Aktif tab belirleme mantığının (`pathname`) yeni route ile de düzgün çalıştığını doğrula.

#### Adım 2.2: /factory route iskeletinin oluşturulması

- **Dosya:** `apps/dashboard/app/factory/page.tsx`
- **Yapılacaklar:**
  - `"use client"` ile bir `FactoryPage` bileşeni oluştur.
  - İçerik iskeleti:
    - Sayfa başlığı ve kısa açıklama (Factory sekmesinin ne yaptığını anlatan 1–2 paragraf).
    - Safe / wallet durumu için basit bir bilgi alanı (örn. “Safe bağlı / bağlı değil”, “Network: Sepolia”).
    - Placeholder alanlar:
      - `FactoryInitForm` (deploy formu)
      - `FactoryEventsList` (event listesi)
      - `Actions` sekmesine giden yönlendirme alanı

---

### Faz 3: Global Pending Safe Proposal Kontrolü

#### Adım 3.1: Safe proposal veri kaynağını soyutlamak

- **Dosyalar:**
  - `apps/dashboard/components/tx-builder/SafeProposalList.tsx`
  - İlgili Safe hook’ları (`useSafeProposals` vb.)
- **Yapılacaklar:**
  - Actions sekmesinde kullanılan Safe proposal listesinin veri kaynağını incele:
    - Pending proposal’ların hangi field ile (örn. status, executed flag, confirmation count) belirlendiğini netleştir.
  - Bu veri kaynağını, Factory sekmesinde de kullanılabilecek bir hook’a soyutla:
    - Örn. `useSafePendingProposals(safeAddress)` gibi bir yardımcı hook.

#### Adım 3.2: Factory sayfasında global pending kontrolü

- **Dosya:** `apps/dashboard/app/factory/page.tsx` (veya ilgili iç bileşen)
- **Yapılacaklar:**
  - Seçili Safe adresini (veya Safe context’ini) al.
  - `useSafePendingProposals` ile bu Safe için **herhangi** pending proposal olup olmadığını kontrol et.
  - Eğer en az bir pending varsa:
    - `InitParams` formuna giden `canCreate` veya benzeri bir prop üzerinden **deploy butonunu disable** et.
    - Sayfada uyarı metni ve `/actions` sayfasına link göster.
  - Pending yoksa:
    - Formun ve butonların normal şekilde aktif olmasını sağla.

---

### Faz 4: InitParams Formunun Tasarımı ve Safe Proposal Oluşturma

#### Adım 4.1: InitParams alanlarını çıkarmak

- **Dosya:** `foundry/src/ArtSenseV3.sol`
- **Yapılacaklar:**
  - `struct InitParams` tanımını incele.
  - Alanları üç kategoriye ayır:
    - Zorunlu temel alanlar
    - Opsiyonel / advanced alanlar
    - Geliştirici / teknik alanlar (UI’dan saklanabilecek veya varsayılan atanabilecek)
  - Bu sınıflandırmayı dokümanda kısa bir tablo halinde not et (gerekirse bu dosyaya eklenecek ayrı bir bölümde).

#### Adım 4.2: FactoryInitForm bileşeninin oluşturulması

- **Önerilen dosya:** `apps/dashboard/components/factory/FactoryInitForm.tsx`
- **Yapılacaklar:**
  - Controlled input’lar ile `InitParams`’a bire bir map eden bir form state tasarla.
  - Validasyon kuralları:
    - Zorunlu alanların boş olmaması.
    - Adres alanlarının (`0x...`) uzunluk ve format kontrolü.
    - Sayısal alanlar için minimum değerler ve tip dönüşümleri.
  - Props:
    - `onSubmit(initParams: InitParamsLike): void | Promise<void>`
    - `disabled: boolean` (pending proposal veya network durumuna göre)
    - `isSubmitting: boolean`, `errorMessage?: string`

#### Adım 4.3: Safe proposal oluşturma entegrasyonu

- **Dosyalar:**
  - `apps/dashboard/app/factory/page.tsx`
  - Safe transaction oluşturmak için kullanılan mevcut yardımcılar (Actions tarafındaki implementasyon referans alınacak)
- **Yapılacaklar:**
  - `FactoryPage` içinde:
    - `FactoryInitForm`’un `onSubmit` handler’ında:
      - `InitParams`’ı ABI uyumlu objeye dönüştür.
      - `createArtSense(initParams)` için call data encode edecek yardımcı fonksiyonu kullan (veya yeni bir helper yaz).
      - Seçili Safe üzerinden yeni proposal yarat:
        - `to = factoryAddress`
        - `data = encodedCalldata`
        - `value = 0`
      - Proposal başarılı olursa:
        - Kullanıcıya başarı mesajı ve `Actions` sayfasına link göster.
        - İlgili Safe hook’larıyla listeyi invalidate / refresh et.
      - Hata durumunda:
        - Form üzerinde okunabilir hata mesajı göster.

---

### Faz 5: Audit Log Entegrasyonu

#### Adım 5.1: factory_deploy tipi için backend tarafını netleştirme

- **Dosyalar:**
  - `apps/worker` içindeki audit log API route’ları
  - `packages/db/prisma/schema.prisma` içindeki `AuditLog` modeli
- **Yapılacaklar:**
  - Audit log modelinde factory deployları için kullanılacak alanları netleştir:
    - `type` veya `code` alanına `"factory_deploy"` gibi bir sabit.
    - `metadata` veya spefisik alanlar ile:
      - `factoryAddress`
      - `newContractAddress`
      - `name`, `symbol`
  - `POST /api/audit-log` endpoint’inin bu tip kayıtları kabul edecek şekilde tasarlanmış olduğundan emin ol.

#### Adım 5.2: Safe execute akışında audit log yazımı

- **Dosyalar:**
  - `apps/dashboard/components/tx-builder/SafeProposalList.tsx`
  - Safe execute akışını yöneten hook / yardımcılar
- **Yapılacaklar:**
  - Safe proposal execute edildiğinde (deploy tx’i zincire gittiğinde):
    - Tx receipt’ten:
      - `transactionHash`
      - `ArtSenseCreated` eventinden `artsense` (yeni kontrat adresi), `name`, `symbol`, `deployer`
      bilgilerini parse edecek bir yardımcı fonksiyon planla.
    - Audit log API’ye `factory_deploy` tipinde bir kayıt göndermeyi tasarla:
      - `mode: "safe"`
      - `transactionHash`
      - `factoryAddress`
      - `newContractAddress`
      - `name`, `symbol`
  - Bu akış Actions sekmesinde zaten Safe execute sonrası audit log yazım pattern’i varsa onunla uyumlu olacak şekilde tasarlanmalıdır (sadece yeni `type` ve metadata farklı).

#### Adım 5.3: TransactionHistoryWidget’ta yeni tipin gösterimi

- **Dosya:** `apps/dashboard/components/tx-builder/TransactionHistoryWidget.tsx`
- **Yapılacaklar:**
  - Audit log kayıtları içinde `type === "factory_deploy"` olanları tespit etmek için bir yardımcı (örn. `isFactoryDeployLog(log)`).
  - Bu kayıtlar için:
    - Özel bir ikon veya badge (örn. “Factory deploy”).
    - Kontrat adı ve sembolünü vurgulu göstermek.
    - Etherscan linkini `transactionHash` üzerinden bağlamak.

---

### Faz 6: Factory Eventlerinin Entegrasyonu

#### Adım 6.1: Worker events API’de ArtSenseCreated desteğini teyit etme

- **Dosyalar:**
  - `apps/worker` içindeki events ingestion ve `/api/events` route’ları
- **Yapılacaklar:**
  - Worker tarafında `ArtSenseCreated` eventlerinin:
    - İlgili kontrat (ArtSenseFactory) için dinlendiğini,
    - Normalize edilip `type: "ArtSenseCreated"` benzeri bir alanla kaydedildiğini,
    - `/api/events` ve `/api/events/stream` cevaplarında yer aldığını analiz et.
  - Eğer henüz destek yoksa:
    - Bu event için minimal ingestion ve mapping tasarımını (hangi alanlar tutulacak) ayrı bir dokümana aktarmak.

#### Adım 6.2: FactoryEventsList bileşeninin tasarımı

- **Önerilen dosya:** `apps/dashboard/components/factory/FactoryEventsList.tsx`
- **Yapılacaklar:**
  - `useEventStream` veya türetilmiş bir hook ile:
    - `filterType = "ArtSenseCreated"`
    - `filterAddress = factoryAddress`
    parametreleriyle sadece factory eventlerini çekecek bir akış tasarla.
  - UI’da:
    - Tarih/saat, `artsenseAddress`, `name`, `symbol`, `deployer`, `transactionHash` kolonlarını göster.
    - Etherscan linklerini hem `artsenseAddress` hem de `transactionHash` için planla.
  - (Opsiyonel) Tarih aralığı ve deployer filtrelerini nasıl ekleyeceğini belirle.

#### Adım 6.3: Events sekmesinden ArtSenseCreated soyutlaması

- **Dosya:** `apps/dashboard/app/events/page.tsx`
- **Yapılacaklar:**
  - `useEventStream` çağrılarında:
    - Varsayılan filtreler içinde `type === "ArtSenseCreated"` kayıtlarını dışarıda bırakacak bir koşul planla.
  - Eğer Events UI’ında event type dropdown’u varsa:
    - `ArtSenseCreated` seçeneğini kullanıcıya sunmama kararını burada uygula.
  - Böylece, aynı backend akışı kullanılırken, UI düzeyinde `ArtSenseCreated` sadece Factory sekmesinde gösterilir.

---

### Faz 7: UX İyileştirmeleri ve Nihai Kontroller

#### Adım 7.1: SelectedContract ile entegrasyon

- **Dosyalar:**
  - `apps/dashboard/components/Navigation.tsx` (contract selector)
  - `apps/dashboard/context/SelectedContractProvider` (varsa)
- **Yapılacaklar:**
  - Yeni deploy edilen `ArtSenseV3` adresini, uygun bir noktada `SelectedContract` listesine eklemeyi planla.
  - Deploy sonrası kullanıcıya, bu kontrata geçiş için bir aksiyon (örn. “Bu kontrata geç”) sunma akışını tasarla.

#### Adım 7.2: Hata mesajları ve boş durum ekranları

- **Yapılacaklar:**
  - FactoryInitForm için:
    - Validation hataları, network / Safe hataları, pending proposal uyarıları için net ve kullanıcı dostu metinler belirle.
  - FactoryEventsList için:
    - “Henüz hiç deployment yapılmadı”, “Filtrelere uygun kayıt bulunamadı” gibi boş durum mesajlarını tanımla.

#### Adım 7.3: E2E senaryoları checklist’e dönüştürme

- Bu dokümandaki **10. bölümdeki** test senaryolarını:
  - Gerekirse bir QA checklist’ine dönüştür.
  - CI/CD’de otomatik veya yarı otomatik testler için hangi senaryoların kodla kapsanacağını, hangilerinin manuel kalacağını işaretle.

---

## 12. Sonuç

Bu doküman, yeni **Factory** sekmesinin:

- **Safe tabanlı deploy akışını**,
- **global pending Safe proposal kuralını**,
- **audit log sistemiyle entegrasyonunu**,
- **factory eventlerinin (ArtSenseCreated) yalnızca Factory sekmesinde gösterilmesini**

tanımlamanın yanında, bu özellikleri koda dökmek için izlenebilecek **fazlara ayrılmış, dosya bazlı bir implementasyon planı** sunar.  
Bu adımlar sırasıyla takip edildiğinde, mevcut dashboard mimarisiyle uyumlu, bakımı kolay ve kullanıcı deneyimi güçlü bir Factory ekranı hayata geçirilebilir.
