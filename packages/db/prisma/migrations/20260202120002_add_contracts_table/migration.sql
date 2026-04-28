-- Bilinen kontratlar + audit log + system state (schema ile uyumlu temel tablolar).
-- Eski "placeholder" migration: known_contracts hiç CREATE edilmediği için
-- 20260310150000 (verify) ve 20260317120000 (audit FK) başarısız oluyordu.

-- ---------------------------------------------------------------------------
-- events: fromAddress (schema’da var; init’te yoktu)
-- ---------------------------------------------------------------------------
ALTER TABLE "events" ADD COLUMN "fromAddress" VARCHAR(42);

CREATE INDEX "events_fromAddress_createdAt_idx"
  ON "events"("fromAddress", "createdAt" DESC);

-- ---------------------------------------------------------------------------
-- known_contracts (verification kolonları 20260310150000’de eklenir)
-- ---------------------------------------------------------------------------
CREATE TABLE "known_contracts" (
    "id" TEXT NOT NULL,
    "address" VARCHAR(42) NOT NULL,
    "name" VARCHAR(128),
    "symbol" VARCHAR(20),
    "createdAt" BIGINT NOT NULL,
    "createdAtBlock" BIGINT NOT NULL,
    "creator" VARCHAR(42),
    "createdAtDb" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAtDb" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "known_contracts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "known_contracts_address_key" ON "known_contracts"("address");
CREATE INDEX "known_contracts_createdAtBlock_idx" ON "known_contracts"("createdAtBlock");

-- ---------------------------------------------------------------------------
-- audit_logs (knownContractId + FK → 20260317120000_add_audit_log_known_contract_fk)
-- ---------------------------------------------------------------------------
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "transactionHash" VARCHAR(66),
    "safeTxHash" VARCHAR(66),
    "blockNumber" BIGINT,
    "blockTimestamp" BIGINT,
    "contractAddress" VARCHAR(42) NOT NULL,
    "contractName" VARCHAR(128),
    "contractSymbol" VARCHAR(20),
    "functionName" VARCHAR(80) NOT NULL,
    "params" JSONB,
    "description" TEXT,
    "note" TEXT,
    "mode" VARCHAR(10) NOT NULL,
    "safeActionType" VARCHAR(20),
    "fromAddress" VARCHAR(42),
    "status" VARCHAR(20) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "audit_logs_contractAddress_createdAt_idx" ON "audit_logs"("contractAddress", "createdAt" DESC);
CREATE INDEX "audit_logs_contractName_contractSymbol_createdAt_idx" ON "audit_logs"("contractName", "contractSymbol", "createdAt" DESC);
CREATE INDEX "audit_logs_transactionHash_idx" ON "audit_logs"("transactionHash");
CREATE INDEX "audit_logs_safeTxHash_idx" ON "audit_logs"("safeTxHash");
CREATE INDEX "audit_logs_fromAddress_createdAt_idx" ON "audit_logs"("fromAddress", "createdAt" DESC);
CREATE INDEX "audit_logs_status_createdAt_idx" ON "audit_logs"("status", "createdAt" DESC);
CREATE INDEX "audit_logs_createdAt_idx" ON "audit_logs"("createdAt" DESC);

-- ---------------------------------------------------------------------------
-- system_state (schema’da vardı, migration eksikti)
-- ---------------------------------------------------------------------------
CREATE TABLE "system_state" (
    "id" TEXT NOT NULL,
    "lastProcessedBlock" BIGINT NOT NULL DEFAULT 0,
    "lastProcessedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "system_state_pkey" PRIMARY KEY ("id")
);

INSERT INTO "system_state" ("id", "lastProcessedBlock", "lastProcessedAt")
VALUES ('singleton', 0, NOW())
ON CONFLICT ("id") DO NOTHING;
