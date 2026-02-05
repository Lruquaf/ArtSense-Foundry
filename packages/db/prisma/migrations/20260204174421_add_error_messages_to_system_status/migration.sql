-- AlterTable
ALTER TABLE "system_status" ADD COLUMN "webhookLastError" TEXT,
ADD COLUMN "backfillLastError" TEXT;
