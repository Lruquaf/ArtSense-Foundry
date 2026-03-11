-- AlterTable: KnownContract – Etherscan verify durumu
ALTER TABLE "known_contracts"
  ADD COLUMN "verificationStatus" VARCHAR(30),
  ADD COLUMN "etherscanUrl"       TEXT;

-- CreateTable: deploy_intents
CREATE TABLE "deploy_intents" (
  "id"                  TEXT         NOT NULL,
  "chainId"             INTEGER      NOT NULL,
  "artSenseTemplate"    VARCHAR(40)  NOT NULL,
  "safeTxHash"          VARCHAR(66),
  "txHash"              VARCHAR(66),
  "artSenseAddress"     VARCHAR(42),
  "constructorArgsRaw"  JSONB        NOT NULL,
  "source"              VARCHAR(20)  NOT NULL DEFAULT 'form',
  "createdAt"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"           TIMESTAMP(3) NOT NULL,

  CONSTRAINT "deploy_intents_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "deploy_intents_safeTxHash_idx"      ON "deploy_intents"("safeTxHash");
CREATE INDEX "deploy_intents_txHash_idx"           ON "deploy_intents"("txHash");
CREATE INDEX "deploy_intents_artSenseAddress_idx"  ON "deploy_intents"("artSenseAddress");

-- CreateTable: verify_jobs
CREATE TABLE "verify_jobs" (
  "id"                TEXT         NOT NULL,
  "chainId"           INTEGER      NOT NULL,
  "artSenseAddress"   VARCHAR(42)  NOT NULL,
  "artSenseTemplate"  VARCHAR(40)  NOT NULL,
  "txHash"            VARCHAR(66)  NOT NULL,
  "status"            VARCHAR(30)  NOT NULL,
  "etherscanGuid"     VARCHAR(128),
  "etherscanUrl"      TEXT,
  "lastError"         TEXT,
  "retryCount"        INTEGER      NOT NULL DEFAULT 0,
  "nextRetryAt"       TIMESTAMP(3),
  "deployIntentId"    TEXT,
  "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"         TIMESTAMP(3) NOT NULL,

  CONSTRAINT "verify_jobs_pkey"              PRIMARY KEY ("id"),
  CONSTRAINT "verify_jobs_deployIntentId_key" UNIQUE ("deployIntentId"),
  CONSTRAINT "verify_jobs_chainId_artSenseAddress_key" UNIQUE ("chainId", "artSenseAddress")
);

CREATE INDEX "verify_jobs_status_nextRetryAt_idx" ON "verify_jobs"("status", "nextRetryAt");
CREATE INDEX "verify_jobs_artSenseAddress_idx"     ON "verify_jobs"("artSenseAddress");

-- AddForeignKey
ALTER TABLE "verify_jobs"
  ADD CONSTRAINT "verify_jobs_deployIntentId_fkey"
  FOREIGN KEY ("deployIntentId")
  REFERENCES "deploy_intents"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
