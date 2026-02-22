# Branch'leri Birleştirerek Monorepo'yu Tamamlama

**Durum:** factory-v3 üzerinde taşıma tamamlandı; kontratlar `foundry/` altında. Sırada tüm branch'leri tek, çalışan bir monorepo'da toplamak var.

---

## Mevcut branch özeti

| Branch | Kökte ne var? | foundry/ |
|--------|----------------|----------|
| **factory-v3** (güncel) | Sadece .github, .gitignore, .vscode, **foundry/** | ✅ Güncel (V3, Factory, tüm script’ler) |
| **admin-dashboard** | apps, foundry, infra, packages, subgraph, package.json, Makefile, birçok .md | Eski (V2Optimized dönemi) |
| **main** | Eski kök Foundry (foundry.toml, src, test, script…) | Yok |

**Hedef:** Tek branch (öneri: **factory-v3** → sonra **main** yapılacak) üzerinde: `apps/`, `subgraph/`, `foundry/`, `infra/`, `packages/` + kök README, .gitignore, gerekirse package.json/Makefile.

---

## Strateji (kısa)

1. **Baz = factory-v3** (doğru yapı + güncel kontratlar).
2. **admin-dashboard**’u factory-v3’e **merge** et; çakışmalarda **foundry/** için factory-v3’ü, **apps/packages/subgraph/infra** ve kök dosyalar için admin-dashboard’u tercih et.
3. **main**’i ya merge et (sadece tarih için) ya da sonunda main’i factory-v3’e eşitle (fast-forward).

---

## Adım adım yapılacaklar

### Adım 1: Yedek ve senkron

```bash
cd "/Users/yavuzselim/Desktop/Dashone/Fragmented Art"
git fetch origin
git checkout factory-v3
git pull origin factory-v3
```

İsterseniz yedek tag:

```bash
git tag pre-merge-monorepo factory-v3
```

---

### Adım 2: admin-dashboard’u factory-v3’e merge et

```bash
git merge origin/admin-dashboard -m "merge: admin-dashboard into factory-v3 (monorepo)"
```

**Beklenen çakışmalar ve nasıl çözüleceği:**

- **foundry/** altındaki dosyalar  
  → **factory-v3 tarafını alın** (güncel kontratlar ve script’ler).

- **Kök dosyalar** (README, Makefile, .env.example, .md dokümanlar)  
  → **admin-dashboard tarafını alın**; sonra kök Makefile’ı, rehberdeki gibi `forge -C foundry` kullanacak şekilde güncelleyebilirsiniz (foundry’deki Makefile ile çakışmıyorsa foundry/Makefile’ı olduğu gibi bırakın).

- **apps/, packages/, subgraph/, infra/**  
  → Bu klasörler şu an sadece admin-dashboard’da commit’li. Merge sonrası **admin-dashboard tarafı** gelecek; genelde **hepsini kabul edin**.

- **package.json, package-lock.json (kökte)**  
  → **admin-dashboard tarafını alın** (monorepo root için).

Çakışma çözümü örneği (foundry için factory-v3’ü seçmek):

```bash
git checkout --ours foundry/
git add foundry/
```

Sonra diğer çakışan dosyalarda admin-dashboard (theirs) veya elle düzenleyin. Tüm çakışmaları çözdükten sonra:

```bash
git add .
git commit -m "merge: admin-dashboard into factory-v3 (monorepo)"
```

---

### Adım 3: .gitignore’u monorepo’ya göre düzenle

Merge’den sonra **apps/** ve **packages/** artık takip edilsin istiyorsanız, bu satırları **kaldırın**:

```
apps/
packages/
```

Eğer bu satırlar kalırsa, bu klasörler merge ile gelse bile “untracked” görünmez; commit’e eklenmez. Monorepo’da hepsi takip edilecekse kaldırın.

**docs/** için: Takip etmek istiyorsanız `docs/` ignore’ı da kaldırın; istemiyorsanız bırakın.

---

### Adım 4: Kök Makefile (isteğe bağlı)

Merge ile kökte **Makefile** gelirse ve bu Makefile hâlâ `forge` komutlarını kökten (foundry’siz) çağırıyorsa, rehberdeki gibi **foundry** dizininde çalıştıracak şekilde güncelleyin:

- `forge` → `forge -C foundry`
- `node scripts/...` → `node foundry/scripts/...`
- `rm -rf broadcast` → `rm -rf foundry/broadcast`

Kök Makefile’ı kullanmayacaksanız, sadece `foundry/Makefile` kullanıp köktekini silebilir veya “dashboard/root için” ayrı hedefler bırakabilirsiniz.

---

### Adım 5: Doğrulama

- `cd foundry && forge build && forge test`  
- `apps/` varsa: `npm install` (kökte veya apps/dashboard vb.) ve gerekirse çalıştırma.
- `subgraph/` varsa: subgraph komutlarının path’leri doğru mu kontrol.

---

### Adım 6: main’i güncelleme (monorepo’yu ana branch yapmak)

İki seçenek:

**A) main’i factory-v3 ile değiştir (önerilen)**

```bash
git checkout main
git reset --hard factory-v3
git push origin main --force-with-lease
```

Böylece main = monorepo olur. **Dikkat:** main’i force-push ediyorsunuz; başka biri main kullanıyorsa önce haber verin.

**B) main’i merge et (tarihi korumak)**

```bash
git checkout factory-v3
git merge main -m "merge main into factory-v3"
```

Çakışmalarda factory-v3 (monorepo) tarafını alın. Sonra ileride main’i factory-v3’e eşitlemek isterseniz A’yı uygulayabilirsiniz.

---

### Adım 7: Push ve (isteğe bağlı) branch temizliği

```bash
git push origin factory-v3
```

İsterseniz admin-dashboard’u silmeyin; “merged” olarak bırakıp yeni geliştirmeyi factory-v3 veya main üzerinden yapın.

---

## Kısa kontrol listesi

- [ ] factory-v3 güncel, `git fetch` / `git pull` yapıldı.
- [ ] `git merge origin/admin-dashboard` yapıldı; çakışmalar çözüldü (foundry = factory-v3, apps/packages/subgraph/infra/kök = admin-dashboard).
- [ ] .gitignore’dan `apps/`, `packages/` (ve istenirse `docs/`) kaldırıldı.
- [ ] Kök Makefile varsa `forge -C foundry` ile uyumlu.
- [ ] `forge build` / `forge test` foundry içinden geçiyor.
- [ ] main istenen şekilde güncellendi (force veya merge).
- [ ] `git push origin factory-v3` (ve gerekirse main) yapıldı.

Bu adımlarla branch’ler tek bir çalışan monorepo’da birleştirilmiş olur.
