-- Problem 16: Composite indexes for getAlerts WHERE severity/type + createdAt queries
-- Drop single-column indexes (replaced by composite)
DROP INDEX IF EXISTS "alerts_severity_idx";
DROP INDEX IF EXISTS "alerts_type_idx";

-- Create composite indexes for filtered + ordered queries
CREATE INDEX "alerts_severity_createdAt_idx" ON "alerts"("severity", "createdAt" DESC);
CREATE INDEX "alerts_type_createdAt_idx" ON "alerts"("type", "createdAt" DESC);
