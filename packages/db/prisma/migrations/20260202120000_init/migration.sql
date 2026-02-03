-- CreateTable
CREATE TABLE "events" (
    "id" TEXT NOT NULL,
    "type" VARCHAR(50) NOT NULL,
    "contractAddress" VARCHAR(42) NOT NULL,
    "transactionHash" VARCHAR(66) NOT NULL,
    "blockNumber" BIGINT NOT NULL,
    "blockTimestamp" BIGINT NOT NULL,
    "logIndex" INTEGER NOT NULL,
    "args" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "events_blockNumber_idx" ON "events"("blockNumber" DESC);

-- CreateIndex
CREATE INDEX "events_type_idx" ON "events"("type");

-- CreateIndex
CREATE INDEX "events_contractAddress_idx" ON "events"("contractAddress");

-- CreateIndex
CREATE INDEX "events_createdAt_idx" ON "events"("createdAt" DESC);
