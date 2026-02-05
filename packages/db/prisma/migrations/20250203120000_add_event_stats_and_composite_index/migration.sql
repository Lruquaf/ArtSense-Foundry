-- CreateIndex: composite index for contract + blockTimestamp (contract-centric queries)
CREATE INDEX "events_contractAddress_blockTimestamp_idx" ON "events"("contractAddress", "blockTimestamp" DESC);

-- CreateTable: EventStats for aggregation / Stats API
CREATE TABLE "event_stats" (
    "date" DATE NOT NULL,
    "type" VARCHAR(50) NOT NULL,
    "contractAddress" VARCHAR(42) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "event_stats_date_type_contractAddress_pkey" PRIMARY KEY ("date","type","contractAddress")
);

-- CreateIndex
CREATE INDEX "event_stats_contractAddress_date_idx" ON "event_stats"("contractAddress", "date");

-- CreateIndex
CREATE INDEX "event_stats_date_type_idx" ON "event_stats"("date", "type");
