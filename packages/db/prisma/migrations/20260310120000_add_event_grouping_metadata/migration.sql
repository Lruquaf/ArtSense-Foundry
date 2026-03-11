-- AlterTable
ALTER TABLE "events" ADD COLUMN "groupPrimaryId" VARCHAR(128),
ADD COLUMN "parentEventId" VARCHAR(128),
ADD COLUMN "groupOrder" INTEGER;

-- CreateIndex
CREATE INDEX "events_groupPrimaryId_groupOrder_idx" ON "events"("groupPrimaryId", "groupOrder");
