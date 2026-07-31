ALTER TABLE "ImportRun" ADD COLUMN "errorCode" TEXT;

CREATE UNIQUE INDEX "District_electionId_externalId_key"
ON "District"("electionId", "externalId");

CREATE UNIQUE INDEX "ImportRun_electionId_sourceKey_in_flight_key"
ON "ImportRun"("electionId", "sourceKey")
WHERE "status" IN ('PENDING', 'RUNNING');
