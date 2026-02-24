# Kontrat Seçici (Dropdown) ve Alerts Mimari Tartışma

**Tarih:** 23 Şubat 2025  
**Kapsam:** Factory ile deploy edilen ArtSense kontratları için arayüzde kontrat seçimi, Events/Dashboard/Actions filtreleme ve Alerts davranışı.  
**Amaç:** Kod yazmadan mimari ve işleyiş seçeneklerini netleştirmek, karar vermek için tartışma dokümanı.

> **Uygulama planı:** Detaylı adım adım uygulama [CONTRACT_SELECTOR_UYGULAMA_PLANI.md](./CONTRACT_SELECTOR_UYGULAMA_PLANI.md) dokümanında.

---

## 1. Özet ve Hedef

- **Mevcut durum:** Uygulama tek bir ArtSense kontratına göre yapılandırılmış (örn. `LatestDeployment.json` veya `NEXT_PUBLIC_CONTRACT_ADDRESS`). Dashboard, Events ve Actions bu tek adresi kullanıyor.
- **Hedef:**
  - **Kontrat seçimi:** Factory’den deploy edilmiş tüm ArtSense kontratlarından birini dropdown ile seçebilmek.
  - **Dashboard & Events:** Seçilen kontrat için sorguların yapılması ve yanıtların dönmesi (ana filtre = kontrat adresi).
  - **Actions:** Seçilen kontrat üzerinde işlem yapılması.
  - **Alerts:** Tüm kontratlardan gelen alert’lerin gösterilmesi; her alert’te hangi kontrat olduğunun belirtilmesi (kontrat adresi zaten metadata’da mevcut).

Bu dokümanda bu hedeflere ulaşmak için **mimari seçenekler**, **dropdown konumu**, **veri kaynakları** ve **alerts davranışı** tartışılmaktadır.

---

## 2. Mevcut Yapı Özeti

| Bileşen | Kontrat adresi kaynağı | Not |
|--------|------------------------|-----|
| **Dashboard** | `getContractAddress()` → `lib/web3.ts` (env veya LatestDeployment) | `useContractStates()` aynı adresi kullanıyor |
| **Events** | Varsayılan: `getContractAddress()`; filtre: serbest metin input | `useEventStream({ filterAddress })`, `useEventStats({ address })` zaten adres parametreli |
| **Actions** | Kontrat adresi doğrudan sayfada görünmüyor; tx-builder / Safe muhtemelen aynı tek kontratı kullanıyor | Kontrat seçimine bağlanması gerekecek |
| **Alerts (sayfa + sidebar)** | Filtre yok; tüm alert’ler çekiliyor. `metadata.contractAddress` / `contractName` ile kontrat bilgisi gösteriliyor | “Tüm kontratlar” davranışına uygun; kontrat etiketi zaten var |

**Subgraph:**  
- `ArtSenseContract` entity’si her deploy edilen kontrat için var (id = adres, name, symbol, deployer, events ilişkisi).  
- Event’ler `contract` / `contractAddress` ile kontrata bağlı.  
Yani subgraph tarafında “tüm deploy edilmiş kontratlar” listesi ve “kontrata göre event” sorguları mümkün.

---

## 3. Kontrat Listesi Kaynağı

Dropdown’daki seçeneklerin nereden geleceği:

- **Seçenek A – Subgraph (önerilen):**  
  Subgraph’te `artSenseContracts` (veya eşdeğer) GraphQL sorgusu ile tüm `ArtSenseContract` kayıtları çekilir. Tek kaynak; Factory’den üretilen her kontrat zaten orada.  
  - Dashboard’da bir “contracts API” route’u subgraph’e proxy yapabilir veya doğrudan client’tan (CORS izinli ise) subgraph endpoint’i kullanılabilir.

- **Seçenek B – Env / config listesi:**  
  `NEXT_PUBLIC_CONTRACT_ADDRESSES` gibi virgülle ayrılmış liste. Yeni kontrat eklenince env güncellemek gerekir; subgraph ile senkron tutmak ayrı iş.

- **Seçenek C – Hybrid:**  
  Varsayılan/öne çıkan adres(ler) env’den, tam liste subgraph’ten. En güncel liste subgraph’te kalır.

**Öneri:** A veya C. Uzun vadede tek gerçek kaynak subgraph olmalı; yeni deploy’lar otomatik listede görünür.

---

## 4. Dropdown Konumu ve “App-Wide” Seçim

İki ana yaklaşım:

### 4.1 Navbar’da tek dropdown (app context)

- **Davranış:** Üst navbar’da “Kontrat: [dropdown]” gibi bir seçim. Seçim tüm uygulamada geçerli.
- **Artıları:**
  - Tek yerden kontrol; kullanıcı hangi sayfada olursa olsun “şu an hangi kontrat” net.
  - Dashboard, Events ve Actions aynı seçimi kullanır; tutarlılık yüksek.
  - Implementasyon: bir React Context (örn. `SelectedContractContext`) + navbar’da dropdown; sayfalar context’i okuyarak sorgu/ işlem yapar.
- **Eksileri:**
  - Navbar kalabalıklaşabilir; tasarım ile hafifletilebilir (compact dropdown, sadece symbol/name).
  - “Hiç kontrat seçili değil” durumu için politika gerekir (varsayılan: son deploy / LatestDeployment veya listeden ilk).

### 4.2 Sayfa bazlı dropdown

- **Davranış:** Dashboard, Events ve Actions’ta kendi dropdown’ları; birinde seçilen diğerini etkilemez.
- **Artıları:** Sayfa başına bağımsız filtre; kullanıcı Events’te A, Dashboard’da B kontratına bakabilir.
- **Eksileri:** Aynı anda farklı kontratlar açık olunca kullanıcı kafası karışabilir; “şu an işlem yapılan kontrat” net olmayabilir. Actions için özellikle tek bir “işlem yapılan kontrat” olması isteniyorsa sayfa bazlı seçim yine de bu sayfada zorunlu, ama diğer sayfalarla senkron değilse tutarsızlık riski var.

**Öneri:**  
- **Ana seçim:** Navbar’da app-wide context ile tek dropdown.  
- **Opsiyonel:** Events sayfasında ek olarak “başka bir kontrat adresi ile filtrele” (serbest metin veya ikinci bir dropdown) bırakılabilir; ana bağlam yine navbar’daki seçim olsun.

---

## 5. Seçimin Saklanması (Persistence)

- **localStorage:** `selectedContractAddress` gibi bir key ile. Sayfa yenilense veya kullanıcı geri gelse aynı kontrat seçili kalır.
- **URL (query):** Örn. `?contract=0x...`. Paylaşılabilir link; bookmark ile belirli kontrata gidilebilir.  
  - URL ile localStorage birlikte kullanılabilir: URL’de varsa onu kullan, yoksa localStorage, o da yoksa varsayılan.
- **Sadece session:** Hiç persist etmemek; her açılışta varsayılan. Daha az tercih edilir çünkü kullanıcı her seferinde tekrar seçer.

**Öneri:** En azından localStorage; mümkünse URL query ile birlikte (paylaşım ve bookmark için).

---

## 6. Sayfa Bazlı Davranış (Hedef)

### 6.1 Dashboard

- **Filtre / veri kaynağı:** Seçilen kontrat adresi (context’ten).
- **Sorgular:** `useContractStates(selectedAddress)` veya mevcut hook’a `address` parametresi eklenir; `selectedAddress ?? getContractAddress()`.
- **Gösterim:** Header’daki “Contract: 0x…” badge’i seçilen kontratı göstermeli (zaten var; sadece kaynak context olur).

### 6.2 Events

- **Filtre:** Ana filtre = seçilen kontrat adresi. Varsayılan `filterAddress` = context’teki seçim.
- **Mevcut yapı:** Zaten `filterAddress` ile çalışıyor; default’u `getContractAddress()` yerine context’ten gelen adres yapılır. İstenirse “Tüm kontratlar” seçeneği de eklenebilir (opsiyonel).
- **Backfill / stats:** Mevcut “address” parametreli API’ler seçilen kontrat ile çağrılır.

### 6.3 Actions

- **Hedef:** Seçilen kontrat üzerinde işlem. Yani tx-builder ve Safe proposal’lar hedef kontratı context’ten almalı.
- **Mimari:** Tüm “contract’a gönderilecek” çağrılar tek bir adrese bağlanmalı; bu adres navbar’daki seçim olmalı. Mevcut Actions sayfası ve tx-builder’ın kontrat adresini nereden aldığı kod incelemesi ile netleştirilip oraya context inject edilir.

### 6.4 Alerts (sayfa + sidebar)

- **Hedef:** Tüm kontratlardan gelen alert’ler; her alert’te kontrat adresi (ve istenirse isim) belirtiliyor.
- **Mevcut durum:** Alerts API’de kontrat filtresi yok; liste zaten “tümü”. Alert item’da `metadata.contractAddress` / `contractName` kullanılıyor (Alerts sayfası ve AlertsSidebar’da “Kontrat” sütunu var).
- **Yapılacaklar:**
  - Backend’de alert oluşturulurken ilgili kontrat adresi (ve isim) metadata’ya yazılıyor olmalı (worker / webhook tarafında). Zaten varsa ek iş yok.
  - İsteğe bağlı: Alerts sayfasına “Kontrat: Tümü / dropdown ile tek kontrat” filtresi eklenebilir; varsayılan “Tümü” kalır.
- **Sidebar:** “Latest Alerts” tüm kontratlardan; her kartta kontrat bilgisi zaten gösterilebilir (kısa adres + isim). Gerekirse etiket daha belirgin hale getirilir.

Özet: Alerts tarafı çoğunlukla mevcut yapıyla uyumlu; kritik nokta backend’de her alert’in `contractAddress` (ve mümkünse `contractName`) ile işaretlenmesi.

---

## 7. Mimari Seçenekler Özeti

| Konu | Seçenekler | Öneri |
|------|------------|--------|
| Kontrat listesi kaynağı | Subgraph / Env listesi / Hybrid | Subgraph (veya Hybrid: varsayılan env, liste subgraph) |
| Dropdown konumu | Navbar (app-wide) / Sayfa bazlı | Navbar + app context |
| Persistence | localStorage / URL / Yok | localStorage + opsiyonel URL query |
| Varsayılan seçim | LatestDeployment / Listedeki ilk / “Tümü” (sadece Events için) | LatestDeployment veya listedeki ilk kontrat |
| Alerts filtre | Hep tümü / Opsiyonel kontrat filtresi | Hep tümü (kontrat etiketi ile); opsiyonel filtre eklenebilir |

---

## 8. Bağımlılıklar ve Dikkat Edilecekler

- **Worker / Backend:** Şu an worker tek kontrat adresi ile çalışıyor (getContractAddress). Çoklu kontrat desteklenecekse:
  - Webhook’ların hangi kontrat için tetiklendiği,
  - Backfill / event toplama ve alert üretiminde `contractAddress`’in metadata’ya yazılması  
  netleştirilmeli. Alerts “tüm kontratlar” + “kontrat etiketi” hedefi için backend’in her alert’e kontrat bilgisi yazması yeterli olabilir; worker’ın tek kontrat mı yoksa tüm kontratları mı dinlediği ayrı bir tasarım konusu.
- **Subgraph endpoint:** Dashboard’dan subgraph’e erişim (CORS, auth, rate limit) tanımlanmalı. Gerekirse dashboard’da bir API route ile proxy yapılır.
- **Actions / Safe:** Safe proposal’lar ve tx-builder’da hedef kontratın dinamik (seçilen adres) olması için ilgili yerlerin context’i okuyacak şekilde güncellenmesi gerekir.

---

## 9. Sonuç ve Tartışma Soruları

- **Kontrat listesi:** Subgraph’i tek kaynak kabul edip dropdown’ı oradan doldurmak senin kullanım senaryona uygun mu? (Yeni deploy’ların otomatik listeye girmesi.)
- **Navbar vs sayfa bazlı:** Tek navbar dropdown + app context ile tüm sayfaların aynı seçimi kullanması senin için yeterli mi, yoksa Events’te “bazen tüm kontratlar” veya “farklı kontrat” görme ihtiyacı var mı?
- **Alerts:** Backend’de alert’ler zaten `contractAddress` ile mi kaydediliyor? Eğer evet ise arayüz tarafında sadece etiketleme netleştirilebilir; yoksa worker/webhook tarafında metadata güncellemesi planlanmalı.
- **Worker:** Alert’lerin “tüm kontratlardan” gelmesi için worker’ın tek kontrat mı yoksa Factory’den çıkan tüm kontratları mı dinlemesi gerektiği ve mevcut worker mimarisinin buna uyumu ayrıca netleştirilmeli.

Bu doküman, kod değişikliği yapılmadan mimari kararların tartışılması için hazırlanmıştır. **Netleştirilen kararlara göre adım adım uygulama planı:** [CONTRACT_SELECTOR_UYGULAMA_PLANI.md](./CONTRACT_SELECTOR_UYGULAMA_PLANI.md).
