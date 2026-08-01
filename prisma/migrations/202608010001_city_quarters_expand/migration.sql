CREATE TABLE "CityQuarter" (
  "id" TEXT NOT NULL,
  "electionId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "normalizedKey" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CityQuarter_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CityQuarter_electionId_normalizedKey_key"
ON "CityQuarter"("electionId", "normalizedKey");
CREATE INDEX "CityQuarter_electionId_name_id_idx"
ON "CityQuarter"("electionId", "name", "id");

ALTER TABLE "PollingPlace" ADD COLUMN "cityQuarterId" TEXT;
CREATE INDEX "PollingPlace_electionId_cityQuarterId_idx"
ON "PollingPlace"("electionId", "cityQuarterId");
CREATE INDEX "PollingPlace_cityQuarterId_name_address_id_idx"
ON "PollingPlace"("cityQuarterId", "name", "address", "id");

ALTER TABLE "CityQuarter"
  ADD CONSTRAINT "CityQuarter_electionId_fkey"
  FOREIGN KEY ("electionId") REFERENCES "Election"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
