# Database Migration Best Practices

Bu dokümanda veritabanı şema değişiklikleri için takip edilmesi gereken süreç ve komutlar açıklanmaktadır.

---

## 1. Genel Prensipler

| Prensip | Açıklama |
|---------|----------|
| **Her değişiklik ayrı migration** | Her schema değişikliği için tek bir migration dosyası oluştur |
| **Backup önce** | Production/staging migration öncesi mutlaka yedek al |
| **Rollback planı** | Her migration için geri alma SQL'i hazır tut |
| **Staging test** | Önce staging ortamında dene, sonra production |

---

## 2. Ortamlar ve Komutlar

### Geliştirme (Local)

Yeni migration **oluşturmak** için (schema değişikliği yaptıktan sonra):

```bash
cd packages/db

# DATABASE_URL gerekli (ör: postgresql://artsense:dev_password@localhost:5432/artsense_dev)
export DATABASE_URL=postgresql://artsense:dev_password@localhost:5432/artsense_dev

# Yeni migration oluştur ve uygula
npm run db:migrate:dev -- --name add_event_stats
```

**Not:** `db:migrate:dev` sadece local geliştirme için kullanılır. Migration dosyası `prisma/migrations/` altında oluşur.

### Staging / Production

Mevcut migration'ları **uygulamak** için:

```bash
cd packages/db

# 1. Backup al (zorunlu)
npm run db:backup

# 2. Migration'ları uygula
npm run db:migrate
```

**Not:** Docker ortamında worker `docker-entrypoint-worker.sh` ile başlarken otomatik olarak `db:migrate` çalıştırır.

---

## 3. Adım Adım Migration Akışı

### 3.1 Yeni Migration Oluşturma

1. `packages/db/prisma/schema.prisma` dosyasını düzenle (yeni model, sütun, indeks vb.)
2. **Backup al** (staging/production için):
   ```bash
   npm run db:backup
   ```
3. Migration oluştur ve uygula:
   ```bash
   npm run db:migrate:dev -- --name aciklama_adi
   ```
4. Oluşan `prisma/migrations/YYYYMMDDHHMMSS_aciklama_adi/migration.sql` dosyasını incele
5. İlgili migration için rollback SQL'ini `scripts/rollback-example.sql` formatında hazırla (veya migration klasörüne `rollback.sql` ekle)

### 3.2 Staging'de Test

1. Staging veritabanına bağlan (`DATABASE_URL` staging'e işaret etmeli)
2. Backup al: `npm run db:backup`
3. Migration uygula: `npm run db:migrate`
4. Uygulamanın düzgün çalıştığını doğrula
5. Sorun varsa backup'tan restore veya rollback SQL ile geri al

### 3.3 Production'da Uygulama

1. Onaylanan migration'ları production'da çalıştır
2. Öncesinde mutlaka backup al
3. Migration: `npm run db:migrate` (veya CI/CD pipeline'da `prisma migrate deploy`)

---

## 4. Backup ve Restore

### Backup

```bash
cd packages/db
export DATABASE_URL=postgresql://...

# Varsayılan: packages/db/backups/ klasörüne yazar
npm run db:backup

# Özel klasör belirtmek için (script doğrudan çalıştırılırsa):
./scripts/backup.sh /path/to/backups
```

Çıktı: `backups/artsense_backup_YYYYMMDD_HHMMSS.dump`

### Restore

```bash
pg_restore -d "$DATABASE_URL" --clean --if-exists packages/db/backups/artsense_backup_YYYYMMDD_HHMMSS.dump
```

**Uyarı:** `--clean --if-exists` mevcut objeleri siler. Production'da dikkatli kullan.

---

## 5. Rollback

Prisma otomatik rollback sunmaz. İki yöntem:

### A) Backup'tan Restore

Migration öncesi aldığınız backup ile veritabanını eski haline getirin.

### B) Manuel Rollback SQL

Migration'ın yaptığı işlemin tersini uygulayan SQL yazın. Örnekler için `scripts/rollback-example.sql` dosyasına bakın.

Rollback sonrası `_prisma_migrations` tablosundan ilgili kaydı silmek gerekebilir:

```sql
DELETE FROM "_prisma_migrations" WHERE migration_name = 'YYYYMMDDHHMMSS_migration_adi';
```

---

## 6. NPM Scriptleri Özeti

| Script | Açıklama |
|--------|----------|
| `db:generate` | Prisma client oluşturur |
| `db:migrate` | Mevcut migration'ları uygular (deploy) |
| `db:migrate:dev` | Yeni migration oluşturur ve uygular (sadece dev) |
| `db:backup` | Migration öncesi veritabanı yedeği alır |
| `db:push` | Schema'yı doğrudan veritabanına uygular (migration oluşturmaz, sadece prototip için) |

---

## 7. Dosya Yapısı

```
packages/db/
├── prisma/
│   ├── schema.prisma
│   └── migrations/
│       ├── 20260202120000_init/
│       │   └── migration.sql
│       ├── 20260204174049_add_system_status/
│       │   └── migration.sql
│       └── ...
├── scripts/
│   ├── backup.sh
│   └── rollback-example.sql
├── backups/              # .gitignore'da (yedeğe commit etme)
└── MIGRATION.md          # Bu dosya
```

---

## 8. CI/CD Entegrasyonu

Production deployment sırasında migration genelde şu şekilde çalıştırılır:

```yaml
# Örnek: GitHub Actions
- name: Run migrations
  run: npm -w @fragmented-art/db run db:migrate
  env:
    DATABASE_URL: ${{ secrets.DATABASE_URL }}
```

**Öneri:** CI/CD'de migration öncesi otomatik backup job'u eklenebilir (cloud provider'ın backup özelliği veya pg_dump + S3 vb.).

---

**Son Güncelleme:** Şubat 2026
