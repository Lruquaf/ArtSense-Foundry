-- =============================================================================
-- ROLLBACK EXAMPLE - Bu dosya referans amaçlıdır, doğrudan çalıştırılmamalıdır.
-- Her migration için özel rollback SQL yazılmalı ve migration klasörüne eklenmelidir.
-- Prisma otomatik rollback sağlamaz; manuel veya backup restore gerekir.
-- =============================================================================

-- Örnek 1: Tablo oluşturma (CREATE TABLE) rollback
-- migration: add_system_status
-- Rollback: Tabloyu sil
-- DROP TABLE IF EXISTS "system_status";

-- Örnek 2: Sütun ekleme (ALTER TABLE ADD COLUMN) rollback
-- migration: add_error_messages_to_system_status
-- Rollback: Eklenen sütunları kaldır
-- ALTER TABLE "system_status" DROP COLUMN IF EXISTS "webhookLastError";
-- ALTER TABLE "system_status" DROP COLUMN IF EXISTS "backfillLastError";

-- Örnek 3: İndeks ekleme rollback
-- migration: add_contract_block_index
-- Rollback: İndeksi kaldır
-- DROP INDEX IF EXISTS "events_contractAddress_blockTimestamp_idx";

-- Örnek 4: Yeni tablo + ilişki rollback
-- migration: add_event_stats
-- Rollback: Tabloyu sil (foreign key yoksa)
-- DROP TABLE IF EXISTS "event_stats";

-- Örnek 5: add_event_stats_and_composite_index migration rollback
-- Rollback: EventStats tablosunu sil, composite index'i kaldır
-- DROP TABLE IF EXISTS "event_stats";
-- DROP INDEX IF EXISTS "events_contractAddress_blockTimestamp_idx";

-- =============================================================================
-- ÖNEMLİ: Migration uygulandıktan sonra _prisma_migrations tablosunda kayıt oluşur.
-- Tam rollback için:
-- 1. Yukarıdaki gibi karşı SQL çalıştır (schema geri al)
-- 2. _prisma_migrations'dan ilgili migration kaydını sil:
--    DELETE FROM "_prisma_migrations" WHERE migration_name = '20260204174421_add_error_messages_to_system_status';
-- 3. Veya backup'tan restore: pg_restore -d $DATABASE_URL --clean --if-exists backup.dump
-- =============================================================================
