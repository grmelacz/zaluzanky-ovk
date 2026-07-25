DROP INDEX IF EXISTS "Application_emailHash_key";
DROP INDEX IF EXISTS "Application_phoneHash_key";
DROP INDEX IF EXISTS "ImportRun_electionId_status_idx";
DROP INDEX IF EXISTS "EmailOutbox_status_availableAt_idx";

CREATE UNIQUE INDEX "Application_emailHash_active_key" ON "Application"("emailHash") WHERE "status" = 'ACTIVE';
CREATE UNIQUE INDEX "Application_phoneHash_active_key" ON "Application"("phoneHash") WHERE "status" = 'ACTIVE';
CREATE INDEX "Application_emailHash_idx" ON "Application"("emailHash");
CREATE INDEX "Application_phoneHash_idx" ON "Application"("phoneHash");
CREATE INDEX "ImportRun_electionId_status_createdAt_idx" ON "ImportRun"("electionId", "status", "createdAt");
CREATE INDEX "EmailOutbox_status_availableAt_id_idx" ON "EmailOutbox"("status", "availableAt", "id");
