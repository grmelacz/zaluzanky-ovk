DROP INDEX IF EXISTS "Application_emailHash_active_key";
DROP INDEX IF EXISTS "Application_phoneHash_active_key";

CREATE UNIQUE INDEX "Application_electionId_emailHash_active_key"
ON "Application"("electionId", "emailHash")
WHERE "status" = 'ACTIVE';

CREATE UNIQUE INDEX "Application_electionId_phoneHash_active_key"
ON "Application"("electionId", "phoneHash")
WHERE "status" = 'ACTIVE';
