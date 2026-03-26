-- CreateTable: AdminWallet - Dashboard ve Worker API yetkili cüzdan listesi
CREATE TABLE "admin_wallets" (
    "id" TEXT NOT NULL,
    "address" VARCHAR(42) NOT NULL,
    "label" VARCHAR(100) NOT NULL,
    "addedBy" VARCHAR(42),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "deactivatedAt" TIMESTAMP(3),
    "deactivatedBy" VARCHAR(42),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "admin_wallets_pkey" PRIMARY KEY ("id")
);

-- CreateTable: SiweNonce - SIWE replay saldırısı koruması
CREATE TABLE "siwe_nonces" (
    "id" TEXT NOT NULL,
    "address" VARCHAR(42) NOT NULL,
    "nonce" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "siwe_nonces_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "admin_wallets_address_key" ON "admin_wallets"("address");

-- CreateIndex: address + isActive birlikte sorgu için
CREATE INDEX "admin_wallets_address_isActive_idx" ON "admin_wallets"("address", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "siwe_nonces_nonce_key" ON "siwe_nonces"("nonce");

-- CreateIndex
CREATE INDEX "siwe_nonces_address_idx" ON "siwe_nonces"("address");

-- CreateIndex: Süresi dolmuş nonce temizliği için
CREATE INDEX "siwe_nonces_expiresAt_idx" ON "siwe_nonces"("expiresAt");
