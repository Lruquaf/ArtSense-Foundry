-- CreateTable
CREATE TABLE "backfill_state" (
    "contractAddress" TEXT NOT NULL,
    "lastBackfillBlock" BIGINT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "backfill_state_pkey" PRIMARY KEY ("contractAddress")
);
