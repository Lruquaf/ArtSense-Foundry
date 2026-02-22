# Dizin Mimarisi ve Branch Birleştirme Raporu

**Tarih:** 22 Şubat 2025  
**Amaç:** Repo kökündeki Foundry dağınıklığının giderilmesi, tüm kontrat geliştirmenin `foundry/` altında toplanması ve branch’lerin dosya/işleyiş kaybı olmadan birleştirilmesi için yol haritası.

---

## 1. Ne Amaçlıyorsunuz? (Özet Anlayış)

Şu anki durumda:

- **main** ve **factory-v3** branch’lerinde kontrat geliştirmesi **ana dizinde** yapılıyor: `foundry.toml`, `src/`, `test/`, `script/`, `lib/`, `broadcast/`, `out/`, `cache/` doğrudan repo kökünde. Aynı anda kökte `apps/`, `subgraph/`, `infra/`, `packages/` gibi web/backend klasörleri de var. Yani yapı “bir Foundry reposunun içine serpiştirilmiş frontend/backend” gibi; hem Foundry hem diğer uygulamalar kökte karışık.
- **admin-dashboard** branch’inde ise frontend, backend, veritabanı ve subgraph geliştirmesi yapılıyor ve Foundry tarafı **zaten** `foundry/` klasörü altında (foundry/foundry.toml, foundry/src, foundry/script, foundry/test vb.).

Sizin hedefiniz:

1. **Tek, net bir kök yapısı:** Ana dizinde yalnızca şu üst seviye klasörler olsun: **apps**, **subgraph**, **foundry**, **infra**, **packages**.
2. **Foundry sadece `foundry/` altında:** Kontrat yazma, test ve script’lerin hepsi `foundry/` içinde olsun. Ana dizinde doğrudan `foundry.toml`, `src/`, `test/`, `script/`, `lib/`, `broadcast/`, `out/`, `cache/` **olmasın**.
3. **Branch’leri birleştirmek:** main, factory-v3 ve admin-dashboard’u bu yeni mimariye göre tek bir tutarlı yapıda toplamak, dosya ve işleyiş kaybına yol açmamak.

Yani amaç: “Monorepo” hissi veren, kökü sadece uygulama/alt proje klasörlerinden oluşan ve tüm smart contract işinin `foundry/` altında toplandığı bir yapı.

---

## 2. Mevcut Durum Özeti (Branch Bazında)

### 2.1 main

- **Kök yapı:** Neredeyse sadece Foundry. Kökte: `foundry.toml`, `foundry.lock`, `src/`, `test/`, `script/`, `scripts/`, `broadcast/`, `.env.example`, dokümanlar, `.github`, `.vscode`.
- **apps, packages, subgraph, infra, foundry/:** main’de yok (veya çok sınırlı).
- **Özet:** “Saf” bir Foundry projesi; kontratlar kökte.

### 2.2 factory-v3

- **Kök yapı:** Hem Foundry hem diğerleri bir arada.
  - **Kökte Foundry:** `foundry.toml`, `foundry.lock`, `src/`, `test/`, `script/`, `lib/`, `broadcast/`, `cache/`, `out/` (kontratlar ve testler kökte).
  - **Diğerleri:** `apps/` (dashboard, worker, contracts, db), `docs/`, `foundry/` (içinde ayrı bir foundry projesi: kendi src, script, test, broadcast, lib, out, cache), `infra/`, `packages/`, `subgraph/`.
- **Önemli:** En güncel kontrat seti (ArtSenseFactory, ArtSenseV3 vb.) ve script’ler (DeployArtSenseV3, CreateArtSense, Interactions, e2e) **kökteki** `src/` ve `script/` altında. `foundry/` içindeki kopya daha eski (ArtSenseV2Optimized ağırlıklı, ArtSenseV3 yok).
- **.gitignore:** Kökte `foundry/`, `apps/`, `packages/` ignore ediliyor; bu da branch stratejisiyle ilgili karmaşıklığı artırıyor.

### 2.3 admin-dashboard

- **Kök yapı:** Monorepo benzeri. Kökte: `apps/`, `foundry/`, `infra/`, `packages/`, `subgraph/`, `package.json`, `package-lock.json`, `scripts/`, çeşitli dokümanlar. **Kökte** `foundry.toml`, `src/`, `test/` yok.
- **Foundry nerede:** Tüm Foundry yapısı **foundry/** altında: `foundry/foundry.toml`, `foundry/src/`, `foundry/test/`, `foundry/script/`, `foundry/lib/`, `foundry/broadcast/` vb. Yani sizin hedeflediğiniz “kontratlar foundry/ altında” düzeni admin-dashboard’da **zaten var**.
- **Eksik:** factory-v3’teki en güncel kontratlar (ArtSenseV3, ArtSenseFactory) ve buna bağlı script’ler (DeployArtSenseV3, CreateArtSense, ArtSenseV3 invariant testleri) admin-dashboard’daki `foundry/` içinde yok; admin-dashboard’daki foundry daha çok V2Optimized dönemine ait.

---

## 3. Hedef Dizin Mimarisi

```
Fragmented Art/                    # repo kökü
├── apps/                          # frontend, worker, vb.
│   ├── dashboard/
│   ├── worker/
│   ├── contracts/   # (ihtiyaca göre)
│   └── db/
├── subgraph/                      # The Graph subgraph
├── foundry/                       # Tüm kontrat geliştirme (tek yer)
│   ├── foundry.toml
│   ├── foundry.lock
│   ├── src/
│   ├── test/
│   ├── script/
│   ├── lib/
│   ├── broadcast/
│   ├── cache/        # (genelde .gitignore)
│   ├── out/          # (genelde .gitignore)
│   ├── .env / .env.example
│   └── (isteğe bağlı: README, Makefile, vb.)
├── infra/                         # altyapı / deployment
├── packages/                      # paylaşılan paketler
├── docs/                          # (isteğe bağlı, kökte veya foundry içinde)
├── .github/
├── .gitignore
├── README.md
└── (kökte foundry.toml, src/, test/, script/, lib/, broadcast/, out/, cache/ YOK)
```

- **Kök:** Sadece üst seviye klasörler + repo geneli için dosyalar (.gitignore, README, CI). Doğrudan Foundry kurulumu yok.
- **foundry/:** Tek bir Foundry projesi; tüm build/test/deploy komutları bu dizinden veya bu dizine referansla çalışır.

---

## 4. Branch’leri Nasıl Birleştirirsiniz? (Dosya ve İşleyiş Kaybı Olmadan)

Strateji: Önce “hedef mimari”yi oluşturacak bir **birleştirme branch’i** oluşturup, tüm içeriği bu yapıya taşıyın; sonra main/factory-v3/admin-dashboard’u bu branch’e merge edin veya bu branch’i onların yerine geçirin.

### 4.1 Ön Hazırlık (Kayıt ve Yedek)

1. Tüm branch’lerin uzakla senkron olduğundan emin olun: `git fetch origin`.
2. İsterseniz bir “backup” branch’i oluşturun:  
   `git branch backup-factory-v3 origin/factory-v3`  
   Böylece factory-v3’ün mevcut hali silinmeden saklanır.
3. Önemli değişiklikleri (özellikle factory-v3 ve admin-dashboard) not alın; gerekirse tag’leyin:  
   `git tag pre-restructure-factory-v3 origin/factory-v3`.

### 4.2 Birleştirme Branch’inin Oluşturulması

- **Öneri:** `admin-dashboard`’u baz alın; çünkü zaten “foundry altında” yapısı var. Eksik olan factory-v3’teki güncel kontratlar ve script’ler sonradan eklenir.
- Yeni branch:  
  `git checkout -b unified-monorepo origin/admin-dashboard`

### 4.3 Kökteki Foundry İçeriğini `foundry/` İçine Taşıma (factory-v3’ten)

Bu adımı **unified-monorepo** üzerinde yaparsınız; ama taşınacak “kaynak” bilgisi factory-v3’teki kök Foundry (src, test, script, lib, broadcast, foundry.toml, foundry.lock).

- **Mantık:** factory-v3’te kökte olan ve admin-dashboard’daki `foundry/` içinde olmayan veya eski olan her şeyi `foundry/` altına taşıyın.
- **Pratik yol (dosya kaybı olmadan):**
  1. factory-v3’ü geçici bir yerde açın veya `git show origin/factory-v3:path` ile dosyaları okuyun.
  2. Kök Foundry dosyalarını tek tek veya toplu kopyalayın:
     - `src/*` → `foundry/src/` (ArtSenseV3.sol, ArtSenseFactory.sol vb. factory-v3’teki güncel halleriyle)
     - `test/*` → `foundry/test/` (ArtSenseV3 invariant testleri dahil)
     - `script/*` → `foundry/script/` (DeployArtSenseV3, CreateArtSense, Interactions, e2e, data)
     - `lib/` → `foundry/lib/` (veya mevcut foundry/lib ile birleştirip güncel olanı alın)
     - `foundry.toml` → `foundry/foundry.toml` (foundry.toml zaten foundry/ içinde relative path’lerle çalışır: src, out, lib)
     - `foundry.lock` → `foundry/foundry.lock`
     - Gerekli broadcast dosyaları → `foundry/broadcast/` (çakışanları factory-v3 versiyonuyla güncelleyin)
  3. Köktekileri **silmek** için ayrı bir commit atın: kökten `foundry.toml`, `foundry.lock`, `src/`, `test/`, `script/`, `lib/`, `broadcast/`, `cache/`, `out/` kaldırılır. Böylece kökte Foundry kalmaz.

Bu taşıma işlemi “birleştirme branch’i”nde yapılacağı için bu raporda **dosya/klasörde değişiklik yapılmıyor**; sadece adımlar yazılıyor.

### 4.4 Merge Stratejisi (Çakışmaları Azaltmak İçin)

- **Seçenek A – unified-monorepo’yu oluşturup sonra merge:**
  1. unified-monorepo’da yukarıdaki taşıma ve kök temizliği yapılır.
  2. `git merge origin/factory-v3` (veya `origin/main`) yapılır. Çakışmalar çıkarsa:
     - Kökteki `src/`, `test/`, `script/` için: “bizim taraf” = unified-monorepo (yani bu dosyalar artık foundry/ altında; kökteki versiyonları silin).
     - foundry/ içeriği için: factory-v3’teki güncel kontrat/script versiyonlarını tercih edin.
  3. Merge sonrası bir kez daha kontrol: Tüm kontrat ve testler sadece `foundry/` altında mı, kökte kalan Foundry dosyası var mı?

- **Seçenek B – factory-v3’ü merge edip sonra taşıma:**
  1. unified-monorepo = admin-dashboard’dan dallanmış olsun.
  2. `git merge origin/factory-v3` yapın; çakışmaları çözün (foundry/ ve kök src/ aynı anda varsa, kök src’yi foundry/src ile birleştirip kök src’yi kaldırın).
  3. Merge’den sonra kökte kalan Foundry dosyalarını (src, test, script, lib, foundry.toml, foundry.lock, broadcast, cache, out) foundry/ içine taşıyıp kökten silin.
  4. Son durumda kök yapısı yalnızca: apps, subgraph, foundry, infra, packages (ve .github, .gitignore, README vb.) olsun.

Hangi seçeneği kullanırsanız kullanın, **son kontrol listesi:**

- [ ] Kökte `foundry.toml`, `foundry.lock` yok.
- [ ] Kökte `src/`, `test/`, `script/`, `lib/`, `broadcast/`, `out/`, `cache/` yok.
- [ ] Tüm kontratlar ve testler `foundry/src/`, `foundry/test/` altında.
- [ ] Tüm deploy/interaction script’leri `foundry/script/` altında.
- [ ] foundry/foundry.toml path’leri `src`, `out`, `lib` olarak relative (foundry klasörüne göre); remappings aynı.
- [ ] apps, subgraph, infra, packages içerikleri yerinde ve çalışıyor.

### 4.5 main’i Dahil Etmek

- main’de sadece kök Foundry var; apps/subgraph/infra/packages yok. Birleştirme branch’inize main’i merge ederseniz:
  - Çakışmalarda “unified” yapıyı koruyun (yani kontratlar foundry/ altında kalsın).
  - main’deki doküman veya konfigürasyon değişiklikleri varsa, bunları foundry/ veya kök için uygun yere taşıyın.

### 4.6 .gitignore Güncellemesi

- **Mevcut (factory-v3):** `foundry/`, `apps/`, `packages/` ignore ediliyor; bu hedef yapıyla çelişir.
- **Hedef:** foundry/ artık repo’nun asıl parçası olduğu için **ignore edilmemeli**. Sadece:
  - `foundry/cache/`, `foundry/out/`, `foundry/lib/` (veya sadece cache/out) gibi build/artifact klasörleri ignore edilebilir (Foundry varsayılanıyla uyumlu).
  - Kökteki `cache/`, `out/`, `lib/` artık olmayacağı için ilgili satırlar kaldırılabilir veya `foundry/` altına taşınan path’lere çevrilebilir.

Bu güncellemeyi taşıma + merge işlemlerinden sonra, unified-monorepo üzerinde yapın.

---

## 5. Taşıma Sonrası Güncellenecek Referanslar (İşleyiş Kaybı Olmaması İçin)

Aşağıdakiler, taşıma ve merge tamamlandıktan sonra **güncellenmesi gereken** yerler; bu raporda sadece listeleniyor, dosyada değişiklik yapılmıyor.

### 5.1 foundry/foundry.toml

- Zaten foundry/ içinde olduğu için `src = "src"`, `out = "out"`, `libs = ["lib"]` relative path’ler doğru kalır.
- `fs_permissions` içindeki `./broadcast`, `./script/data` vb. foundry/ köküne göre olduğu sürece değişiklik gerekmez.
- optimizer_runs, via_ir, remappings factory-v3’teki son haliyle foundry/foundry.toml’a taşınmış olmalı.

### 5.2 Makefile

- **Şu an (factory-v3):** Makefile kökte ve `forge` komutları kök dizinde çalışıyor; script path’leri `script/...`, `test/...` köke göre.
- **Hedef:** Ya Makefile’ı **foundry/** içine taşır ve tüm `forge`/`script`/`test` komutlarını foundry/ içinden çalıştırırsınız, ya da Makefile kökte kalır ve her Foundry komutunda `-C foundry` (veya `cd foundry && forge ...`) kullanırsınız.
- Güncellenecek tipik satırlar (örnek):
  - `forge script script/...` → `forge -C foundry script script/...` veya `cd foundry && forge script script/...`
  - `forge build` → `forge -C foundry build`
  - `forge test` → `forge -C foundry test`
  - BATCH_JSON gibi path’ler: `script/data/...` → `foundry/script/data/...` (Makefile kökteyse) veya `script/data/...` (Makefile foundry içindeyse).
- .env: Makefile kökteyse ve foundry’deki script’ler RPC/KEY bekliyorsa, .env’i kökte tutup `forge -C foundry` ile env’i inherit ettirmek genelde yeterli.

### 5.3 CI/CD (.github)

- `forge build`, `forge test`, `forge script` çalıştıran adımlar için working directory’yi `foundry` yapın veya `forge -C foundry ...` kullanın.
- Artifact path’leri (ör. ABI) `foundry/out/` altına göre güncellenir.

### 5.4 subgraph / apps / infra

- Subgraph veya frontend ABI/artifact kullanıyorsa, path’ler `../foundry/out/...` veya projeye göre `foundry/out/...` olacak şekilde güncellenmeli.
- İnfra script’leri kontrat path’i veya ABI path’i kullanıyorsa yine `foundry/` altına referans verilmeli.

### 5.5 Dokümanlar

- `docs/ACCESS_MANAGER_ANALIZ_RAPORU.md` gibi dosyalarda `src/ArtSenseFactory.sol`, `src/ArtSenseV3.sol` referansları `foundry/src/...` olarak güncellenebilir (isteğe bağlı, tutarlılık için).

---

## 6. Özet Adım Listesi (Uygulama Sırası)

1. **Yedek:** `git fetch origin`, gerekirse backup branch ve tag.
2. **Branch:** `admin-dashboard`’dan `unified-monorepo` (veya benzeri isim) oluştur.
3. **İçerik birleştirme:** factory-v3’teki kök Foundry içeriğini (src, test, script, lib, foundry.toml, foundry.lock, gerekli broadcast) foundry/ altına taşı; kökteki bu dosya/klasörleri sil.
4. **Merge:** factory-v3 (ve istenirse main) unified-monorepo’ya merge edin; çakışmalarda “foundry/ tek yer” kuralını uygulayın.
5. **.gitignore:** foundry/, apps/, packages/ ignore’ı kaldır; foundry/cache, foundry/out (veya lib) gibi sadece artifact’ları ignore edin.
6. **Referans güncellemesi:** Makefile, CI, subgraph/apps/infra path’leri foundry/ altına göre güncelleyin.
7. **Test:** `cd foundry && forge build && forge test` ve önemli script’lerin bir kısmını çalıştırın.
8. **Ana branch’i güncelleme:** unified-monorepo’yu main veya factory-v3 ile değiştirmek istiyorsanız, merge veya reset ile ilerleyin; takım varsa iletişim kurun.

Bu rapor, **sadece plan ve açıklama** amaçlıdır; dosya veya klasörde herhangi bir değişiklik yapılmamıştır. Uygulama sırasında adımları kendi ortamınıza göre (ör. merge conflict çözümü, CI yapınız) uyarlayabilirsiniz.
