-- J-1: Opsiyonel FK — AuditLog.knownContractId -> KnownContract.id
-- Eski veriler için doldurma yapılmaz; sadece yeni kayıtlar için ilişki kurulur.

ALTER TABLE "audit_logs" ADD COLUMN "knownContractId" VARCHAR(42);

ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_knownContractId_fkey" 
  FOREIGN KEY ("knownContractId") REFERENCES "known_contracts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
