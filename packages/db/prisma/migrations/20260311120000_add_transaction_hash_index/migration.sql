-- Add index on transactionHash for efficient getEventsByTxHashes queries
CREATE INDEX "events_transactionHash_idx" ON "events"("transactionHash");
