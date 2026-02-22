-- CreateTable
CREATE TABLE "system_status" (
    "id" TEXT NOT NULL,
    "webhookLastErrorAt" TIMESTAMP(3),
    "backfillLastErrorAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "system_status_pkey" PRIMARY KEY ("id")
);

-- Insert default row
INSERT INTO "system_status" ("id", "webhookLastErrorAt", "backfillLastErrorAt", "updatedAt")
VALUES ('default', NULL, NULL, NOW());
