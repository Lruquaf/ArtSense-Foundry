# Kontrat Seçici ve Çoklu Kontrat Akışı — Uygulama Planı

**Tarih:** 23 Şubat 2025  
**Bağlı doküman:** [CONTRACT_SELECTOR_AND_ALERTS_MIMARI_TARTISMA.md](./CONTRACT_SELECTOR_AND_ALERTS_MIMARI_TARTISMA.md)  
**Amaç:** Netleştirilen kararlara göre adım adım uygulama planı. Kod yazılmadan, sadece doküman.

---

## 1. Alınan Kararlar Özeti

| Konu | Karar |
|------|--------|
| **Kontrat listesi kaynağı** | Factory kontratındaki `getAllArtSense()` fonksiyonu. LatestDeployment.json, env ve hardcoded adres tamamen bırakılacak. |
| **Dropdown** | Navbar’da; ana veri isim + sembol; adres parantez içinde veya alt satırda daha küçük, tıklanabilir Etherscan linki. |
| **Varsayılan seçim** | Listedeki son deploy edilen (son index / `deployedAt` en büyük). |
| **Events sayfası adres filtresi** | Mevcut adres input’u “event args içindeki adresler” (user/buyer/to/from vb.) aramak için optimize edilecek; ana kontrat filtresi navbar seçiminden gelir. |
| **Persistence** | Hem localStorage hem URL query (`?contract=0x...`). |
| **Kontrat gösterimi (tüm sitede)** | Birincil: isim + sembol; altında daha küçük, tıklanabilir Etherscan’li adres. |
| **Events** | Opsiyonel “Tüm kontratlar” seçeneği eklenecek. |
| **Alerts** | Aynı gösterim (isim + sembol, altında adres); Alerts sayfasına opsiyonel kontrat filtresi (dropdown). |
| **Worker/Backend** | Veri kaydetme ve işleme bu yapıya uygun şekilde gözden geçirilip güncellenecek. |

---

## 2. Etkilenen Yapılar — Analiz Özeti

### 2.1 Dashboard (Frontend)

- **`lib/web3.ts`**  
  - `getContractAddress()` şu an: `NEXT_PUBLIC_CONTRACT_ADDRESS` veya `ARTSENSE_V3_SEPOLIA_ADDRESS` (LatestDeployment).  
  - **Hedef:** Bu “tek varsayılan adres” kaldırılacak; uygulama genelinde kontrat bilgisi yalnızca **Contract Context** ve **Factory’den alınan liste** üzerinden gelecek.

- **`packages/contracts` (dashboard tarafından kullanım)**  
  - `getArtSenseV3Contract(opts)` zaten `opts.address` alıyor.  
  - Dashboard her zaman context’ten gelen `address` ile çağıracak; `address` olmadan çağrı yapılmayacak (liste boşsa veya seçim yoksa uygun UI gösterilir).

- **Kontrat adresi kullanan yerler (context’e taşınacak):**
  - `lib/hooks/useContractStates.ts` — `getContractAddress()` → context’ten `selectedContract.address`
  - `lib/hooks/useTxBuilder.ts` — `getContractAddress()` → context’ten
  - `lib/tx-builder/gas.ts` — `getContractAddress()` → context’ten (veya parametre)
  - `app/dashboard/page.tsx` — kontrat bilgisi ve `getArtSenseV3Contract(address)` → context
  - `app/events/page.tsx` — varsayılan `filterAddress` ve “Tüm kontratlar” → context
  - `app/actions/page.tsx` — tx’ler seçilen kontrata gidecek (useTxBuilder/gas context kullanacak)
  - `app/alerts/page.tsx` — gösterim: isim + sembol + adres; opsiyonel kontrat filtresi
  - `components/AlertsSidebar.tsx` — aynı gösterim
  - Navigation / header’daki “Contract: 0x…” gösterimleri — isim + sembol + küçük adres linki

### 2.2 Worker / Backend

- **`apps/worker/src/lib/get-contract-address.ts`**  
  - Şu an: LatestDeployment.json’dan tek ArtSenseV3 adresi.  
  - **Hedef:** Bu dosya “tek kontrat” varsayımı için kullanılmamalı; worker çoklu kontrat ve Factory/subgraph ile uyumlu hale getirilecek (aşağıda adımlar).

- **`apps/worker/src/index.ts`**  
  - Şu an: `getContractAddress()` ile tek kontrat; polling (tick) tek kontrat için.  
  - **Hedef:** Event kaynağı zaten subgraph (tüm kontratlar). Tick/state polling için strateji netleştirilecek (opsiyonel: kaldırılabilir veya tüm kontratlar için genişletilebilir).

- **Event’ler:** Subgraph’ten tüm ArtSense kontratlarından geliyor; DB’de `Event.contractAddress` mevcut. Değişiklik gerekmez; API’deki `address` filtresi aynen kullanılır.

- **Alert metadata:**  
  - `event-alerts.ts`: `contractAddress` event’ten geliyor; `contractName: "ArtSenseV3"` sabit.  
  - **Hedef:** Her alert’te `contractName` ve `contractSymbol` gerçek değerlerle doldurulacak (Factory’den veya DB/cache’ten lookup).

- **Alerts API:**  
  - Şu an: `getAlerts` severity, type, from, to, limit, offset alıyor; kontrat filtresi yok.  
  - **Hedef:** Opsiyonel `contractAddress` (veya `address`) query parametresi; filtre varsa metadata’daki `contractAddress`’e göre filtreleme.

### 2.3 Packages

- **`packages/contracts`**  
  - `addresses.ts`: `ARTSENSE_V3_SEPOLIA_ADDRESS` LatestDeployment’tan.  
  - **Hedef:** Dashboard artık bu “varsayılan tek adres”e güvenmeyecek. Worker ve diğer tüketiciler için: Factory adresi (ArtSenseFactory) tek sabit kalabilir; ArtSense listesi Factory’den okunacak.  
  - ABI ve `getArtSenseV3Contract(opts)` address parametreli kaldığı için ABI/contract helper tarafı aynen kullanılabilir.

- **`packages/db`**  
  - `getAlerts`: metadata JSON’da `contractAddress` var; filtre eklenebilir.  
  - Alert oluştururken `metadata` içine `contractName` ve `contractSymbol` eklenmeli (worker tarafında).

---

## 3. Adım Adım Uygulama Planı

### Faz 1: Factory’den Kontrat Listesi ve Dashboard Altyapı

**1.1 Factory ABI ve adresi**

- ArtSenseFactory ABI’sı dashboard’da kullanılabilir olmalı (zaten `foundry/LatestDeployment.json` veya `packages/contracts` içinde Factory deployment olabilir; kontrol edilmeli).
- Factory kontrat adresi tek “sabit” olarak kalabilir: env’den (`NEXT_PUBLIC_ART_SENSE_FACTORY_ADDRESS`) veya mevcut deployment yapısından (sadece Factory için) alınabilir. LatestDeployment’tan sadece **Factory** adresi okunabilir; ArtSense listesi artık sadece `getAllArtSense()` ile.

**1.2 Kontrat listesi hook / API**

- **Yeni hook (örn. `useArtSenseContractList`):**  
  - RPC ile Factory’e `getAllArtSense()` çağrısı.  
  - Dönüş: `{ artsense: address, name: string, symbol: string, deployedAt: number }[]`.  
  - Sıralama: `deployedAt` veya index (son = en yeni); varsayılan seçim için “son” kullanılacak.
- Bu liste navbar dropdown’unu besler; aynı liste Events’teki “Tüm kontratlar” ve Alerts’teki kontrat filtresi için de kullanılır.

**1.3 Selected Contract Context**

- **Context adı örn. `SelectedContractContext`.**  
- State: `{ address: \`0x${string}\`, name: string, symbol: string } | null`.  
- Persistence:  
  - **localStorage:** key örn. `selectedContractAddress`; sadece adres yeterli (name/symbol listeyle eşleştirilir).  
  - **URL:** `?contract=0x...` (opsiyonel). Öncelik: URL > localStorage > varsayılan (listede son sıradaki).
- Context sağlayıcı:  
  - Kontrat listesini (useArtSenseContractList) ve persistence mantığını kullanır.  
  - Listeden “son deploy” varsayılanı hesaplar; URL/localStorage’daki adres listede yoksa listeden ilkini veya null döner (politika netleştirilebilir).

**1.4 Navbar dropdown bileşeni**

- Navbar’a “Kontrat” alanı eklenir.  
- Görüntülenen ana veri: **isim + sembol** (örn. “ArtSense #1 (ARS)”).  
- Adres: parantez içinde veya hemen altında daha küçük font; tıklanınca Etherscan’e gider.  
- Açılır menü: listedeki her kontrat için isim, sembol, (kısa) adres gösterilir; seçim context’i günceller ve persistence’ı yazar (localStorage + URL güncellemesi).

---

### Faz 2: LatestDeployment / Env Kaldırma ve Hook’ların Context Kullanımı

**2.1 Dashboard’da `getContractAddress()` kullanımının kaldırılması**

- `lib/web3.ts`:  
  - `getContractAddress()` ve `getContractAddressValue()` kaldırılır veya sadece “liste yokken fallback” için tutulup hiçbir yerde varsayılan olarak kullanılmaz.  
  - Tercih: Dashboard’da tamamen kaldırmak; tüm tüketiciler context kullanır.

**2.2 Hook’ların güncellenmesi**

- **useContractStates:**  
  - Parametre: `address?: \`0x${string}\`` (opsiyonel).  
  - İçeride: `address ?? context.selectedContract?.address`; ikisi de yoksa query disable veya hata/boş state.  
  - Dashboard sayfası context’ten seçili kontratı geçer veya hook context’i kendisi okur.

- **useTxBuilder:**  
  - Kontrat adresini `getContractAddress()` yerine context’ten alır. Seçim yoksa “Lütfen navbar’dan kontrat seçin” benzeri hata.

- **useGasEstimate / gas.ts:**  
  - Tahmin yaparken kullanılan adres context’ten (veya useTxBuilder ile aynı kaynaktan) gelir. Parametre olarak `contractAddress` geçilebilir.

**2.3 Dashboard sayfası**

- `app/dashboard/page.tsx`:  
  - `getContractAddress()` ve `getArtSenseV3Contract(..., address)` artık context’ten gelen `address` ile.  
  - Header’daki kontrat gösterimi: **“İsim (SYMBOL)”** + altında küçük, Etherscan linkli adres (tek bir ortak bileşen kullanılabilir).

**2.4 Events sayfası**

- Ana kontrat filtresi: Navbar’daki seçim (context). Varsayılan `filterAddress` = context’teki adres; “Tüm kontratlar” seçeneği eklenir (address parametresi boş gönderilir).  
- Mevcut “Kontrat adresi” input’u:  
  - Etiketi ve amacı değiştirilir: “Event args’ta adres ara (buyer, to, from, owner)” gibi.  
  - Backend’deki `user` parametresi zaten bu amaçla; bu alan `user` filtresine bağlı kalır. Böylece ana filtre = kontrat, ikincil filtre = event arg’larındaki adres.

**2.5 Actions sayfası**

- Ek değişiklik gerekmez; useTxBuilder ve gas context’ten adres alacağı için işlemler otomatik olarak seçilen kontrata gider.  
- Sayfa header’ında kontrat gösterimi: aynı site genelinde bileşen (isim + sembol + adres).

**2.6 Alerts sayfası ve AlertsSidebar**

- **Gösterim:** Her alert’te kontrat için önce **isim + sembol** (metadata’dan `contractName`, `contractSymbol`); altında küçük, Etherscan linkli **adres** (`metadata.contractAddress`).  
- **Alerts sayfası:** Opsiyonel kontrat filtresi dropdown’ı (Factory listesi veya API’den kontrat listesi); seçim yoksa “Tümü”.  
- AlertsSidebar’da da aynı gösterim bileşeni kullanılır.

**2.7 Ortak “kontrat etiketi” bileşeni**

- Tüm sitede kontrat adresi gösterilen yerde kullanılmak üzere tek bir bileşen:  
  - Props: `address`, `name?`, `symbol?` (name/symbol yoksa sadece adres gösterilebilir).  
  - Görünüm: Birincil metin “name (SYMBOL)”; altında veya yanında küçük, Etherscan linkli adres.  
- Navbar dropdown, Dashboard header, Events, Actions, Alerts listesi ve AlertsSidebar bu bileşeni kullanır.

---

### Faz 3: Persistence (localStorage + URL)

**3.1 Okuma sırası**

1. URL’den `contract` query parametresi.  
2. Yoksa localStorage’dan `selectedContractAddress`.  
3. Yoksa varsayılan: Factory listesindeki son kontrat (son index).

**3.2 Yazma**

- Kullanıcı dropdown’dan kontrat seçtiğinde:  
  - Context state güncellenir.  
  - localStorage’a adres yazılır.  
  - URL güncellenir: `?contract=0x...` (mevcut path ve diğer query’ler korunur).  
- Sayfa ilk yüklendiğinde URL’de `contract` varsa context ve localStorage buna göre set edilir (liste yüklendikten sonra eşleşme kontrolü).

---

### Faz 4: Worker / Backend Uyarlamaları

**4.1 Kontrat listesi ve “tek kontrat” kaldırma**

- Worker artık “tek kontrat adresi” varsayımıyla çalışmamalı.  
- `get-contract-address.ts` kullanımı:  
  - Backfill/gap-backfill veya event ingestion için kaldırılır; event kaynağı zaten subgraph (tüm kontratlar).  
  - Gerekirse sadece “varsayılan” veya test amaçlı tek adres için env’de kalabilir; ana akış subgraph + çoklu kontrat.

**4.2 Alert metadata: name ve symbol**

- Event’ten gelen `contractAddress` ile alert oluşturulurken, `contractName` ve `contractSymbol` doldurulmalı.  
- Seçenekler:  
  - **A)** Her event’te subgraph’ten veya RPC’den kontrat bilgisi (name/symbol) çekmek — ek çağrı.  
  - **B)** Worker başlangıçta veya periyodik Factory’den `getAllArtSense()` çağırıp adres → { name, symbol } map’i tutar; alert oluştururken bu map’ten okur.  
  - **C)** DB’de KnownContract veya yeni bir tabloda adres–name–symbol tutulur; subgraph veya Factory ile senkron edilir; alert’te buradan okunur.  
- Öneri: B veya C; ek RPC/subgraph çağrısı maliyetini azaltmak için cache/map kullanımı.

**4.3 Alerts API’ye kontrat filtresi**

- `GET /api/alerts?contractAddress=0x...` (veya `address=0x...`) desteklenir.  
- `packages/db`: `getAlerts` fonksiyonuna opsiyonel `contractAddress` parametresi eklenir; filtre JSON metadata içindeki `contractAddress` alanına göre uygulanır.

**4.4 Worker tick (opsiyonel)**

- Şu an tek kontratın `totalSupply`, `saleEnabled`, `dueDate` değerlerini logluyor.  
- Karar: Çoklu kontrat için genişletmek, tamamen kaldırmak veya sadece “ilk” kontrat için bırakmak. Plan dokümanında “opsiyonel; gerekirse tüm kontratlar için veya kaldırılır” olarak bırakılabilir.

---

### Faz 4 Uygulama Özeti (Tamamlandı)

- **4.1:** index.ts'ten getContractAddress kaldırıldı; tick sadece "✓ Running | Factory: 0x..." logluyor.
- **4.2C:** KnownContract tablosuna `name`, `symbol` eklendi; subgraph (FactoryEvent) ve Factory sync ile dolduruluyor; event-alerts metadata'da contractName/contractSymbol DB'den okunuyor.
- **4.3:** `GET /api/alerts?contractAddress=0x...` veya `?address=0x...` destekleniyor.
- **4.4:** Worker tick → sağlık bildirimi + Factory adresi.

**Schema:** `npm -w @fragmented-art/db run db:push` çalıştırılmalı (KnownContract name/symbol kolonları).

---

### Faz 5: Packages ve Env Temizliği

**Uygulama özeti:**
- **5.1:** ARTSENSE_V3_SEPOLIA_ADDRESS ve getArtSenseV3AddressForNetwork deprecation notu eklendi.
- **5.2:** NEXT_PUBLIC_CONTRACT_ADDRESS kaldırıldı; NEXT_PUBLIC_ART_SENSE_FACTORY_ADDRESS eklendi (Dockerfile, docker-compose).
- **5.3:** LatestDeployment.json sadece ABI ve Factory için; kontrat listesi Factory'den.

**5.1 packages/contracts**

- Dashboard, “varsayılan ArtSense adresi” olarak `ARTSENSE_V3_SEPOLIA_ADDRESS` veya `getArtSenseV3Address()` kullanmayı bırakır.  
- Factory adresi için: Ayrı bir sabit veya env (`NEXT_PUBLIC_ART_SENSE_FACTORY_ADDRESS`) kullanılabilir; bu tek “sabit” adres kalır.  
- `getArtSenseV3Contract(opts)` ve ABI kullanımı aynen kalır; her zaman `opts.address` geçilir.

**5.2 Env ve Docker**

- `NEXT_PUBLIC_CONTRACT_ADDRESS`: Dashboard build’den kaldırılır veya dokümante edilir ki “artık kullanılmıyor”.  
- Docker/build arg’larından `NEXT_PUBLIC_CONTRACT_ADDRESS` çıkarılır veya opsiyonel bırakılır (geri uyumluluk için boş bırakılabilir).  
- Factory adresi için env (örn. `NEXT_PUBLIC_ART_SENSE_FACTORY_ADDRESS`) eklenir ve dokümante edilir.

**5.3 LatestDeployment.json**

- Dashboard ve worker “hangi ArtSense kontratı” sorusu için artık bu dosyaya bağlı olmaz.  
- ABI ve Factory adresi hâlâ bu dosyadan veya `packages/contracts` üzerinden okunabilir (sadece “liste” Factory’den).

---

### Faz 6: Test ve Dokümantasyon

**6.1 Kontrol listesi**

- [ ] Navbar’da liste Factory’den yükleniyor; varsayılan son kontrat.  
- [ ] Seçim değişince Dashboard, Events, Actions aynı kontratı kullanıyor.  
- [ ] Persistence: localStorage ve URL ile seçim korunuyor.  
- [ ] Tüm kontrat gösterimleri: isim + sembol + küçük Etherscan’li adres.  
- [ ] Events: “Tüm kontratlar” seçeneği ve “event args’ta adres” filtresi doğru çalışıyor.  
- [ ] Alerts: metadata’da name/symbol; sayfada opsiyonel kontrat filtresi.  
- [ ] Worker: Alert’lerde contractName/contractSymbol dolu; API’de kontrat filtresi çalışıyor.

**6.2 Dokümantasyon güncellemeleri**

- README veya ENV_SETUP: Yeni env değişkenleri (Factory adresi); `NEXT_PUBLIC_CONTRACT_ADDRESS` kullanımdan kalktı.  
- CONTRACT_SELECTOR_AND_ALERTS_MIMARI_TARTISMA.md: “Uygulama planı CONTRACT_SELECTOR_UYGULAMA_PLANI.md’de” notu eklenir.

---

## 4. Dosya Bazlı Özet (Değişecek / Eklenecek)

| Konum | Değişiklik |
|-------|------------|
| **Dashboard** | |
| `lib/web3.ts` | `getContractAddress` kaldırılır veya sadece fallback; kullanım bırakılır. |
| `lib/context/SelectedContractContext.tsx` (yeni) | Context + persistence (localStorage + URL). |
| `lib/hooks/useArtSenseContractList.ts` (yeni) | Factory `getAllArtSense()` çağrısı. |
| `lib/hooks/useContractStates.ts` | Adres context’ten (veya parametre). |
| `lib/hooks/useTxBuilder.ts` | Adres context’ten. |
| `lib/tx-builder/gas.ts` | Adres context’ten veya parametre. |
| `components/Navigation.tsx` | Contract dropdown eklenir (isim + sembol + adres). |
| `components/ContractLabel.tsx` (yeni) | Ortak bileşen: name + symbol + küçük adres linki. |
| `app/dashboard/page.tsx` | Context kullanımı; ContractLabel. |
| `app/events/page.tsx` | Context = ana filtre; “Tüm kontratlar”; adres input = “args’ta adres ara”. |
| `app/actions/page.tsx` | ContractLabel (header). |
| `app/alerts/page.tsx` | ContractLabel; opsiyonel kontrat filtresi. |
| `components/AlertsSidebar.tsx` | ContractLabel. |
| **Worker** | |
| `apps/worker/src/lib/get-contract-address.ts` | Kullanım kaldırılır veya sadece opsiyonel fallback. |
| `apps/worker/src/index.ts` | Tek kontrat polling (tick) gözden geçirilir; event kaynağı subgraph kalır. |
| `apps/worker/src/lib/event-alerts.ts` | metadata’ya contractName/contractSymbol; lookup (map veya DB). |
| `apps/worker/src/routes/alerts.ts` | Query: `contractAddress`; getAlerts’e parametre. |
| **packages/db** | |
| `getAlerts` (ilgili dosya) | Opsiyonel `contractAddress` filtresi (metadata). |
| **packages/contracts** | |
| (Opsiyonel) Factory adresi / ABI | Factory için tek sabit veya env; dokümante. |
| **Infra / Env** | |
| `infra/docker-compose*.yaml`, `apps/dashboard/Dockerfile` | `NEXT_PUBLIC_CONTRACT_ADDRESS` kaldırılır veya opsiyonel; Factory env eklenir. |
| `ENV_SETUP.md` vb. | Güncellenir. |

---

## 5. Sıra ve Bağımlılıklar

1. **Factory’den liste + Context + persistence** (Faz 1, 3) — Dashboard’da kontrat seçimi çalışır.  
2. **Hook’lar ve sayfalar** (Faz 2) — Tüm sayfalar context ve yeni gösterimi kullanır.  
3. **Worker alert metadata ve API** (Faz 4) — Alerts doğru etiketlenir ve filtrelenir.  
4. **Temizlik ve dokümantasyon** (Faz 5, 6) — Env, LatestDeployment kullanımı ve dokümanlar güncellenir.

Bu plan, kod değişikliği yapılmadan uygulama sırasını ve her adımda ne yapılacağını netleştirir. Uygularken her faz için ayrı PR veya commit grupları kullanılabilir.
