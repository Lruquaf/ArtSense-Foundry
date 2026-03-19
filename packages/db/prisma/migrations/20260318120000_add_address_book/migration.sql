-- Address Book tablosu: adres → isim/etiket eşleştirme
-- Settings sayfasından yönetilir; tüm UI'da adresler yerine isimler gösterilir.

CREATE TABLE "address_book" (
    "id"        TEXT         NOT NULL,
    "address"   VARCHAR(42)  NOT NULL,  -- lowercase 0x adres
    "name"      VARCHAR(100) NOT NULL,  -- görünen isim/etiket
    "category"  VARCHAR(50),            -- signer | wallet | contract | team | null
    "note"      TEXT,                   -- opsiyonel açıklama
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "address_book_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "address_book_address_key" ON "address_book"("address");
CREATE INDEX "address_book_address_idx" ON "address_book"("address");
CREATE INDEX "address_book_category_idx" ON "address_book"("category");

-- AuditLog: mode alanı "settings" değerini de kabul eder (VarChar(10), 8 karakter uyumlu)
-- Bu sadece bir yorum — yapısal değişiklik gerektirmez; mode zaten serbest VarChar.
-- settings mode'da contractAddress için sentinel: '0x0000000000000000000000000000000000000000'
