CREATE TABLE "PollingPlace" (
  "id" TEXT NOT NULL,
  "electionId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "address" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PollingPlace_pkey" PRIMARY KEY ("id")
);

INSERT INTO "PollingPlace" ("id", "electionId", "name", "address", "createdAt", "updatedAt")
SELECT
  'pp_' || md5(p."electionId" || E'\x1f' || COALESCE(p."pollingPlaceName", 'Volební místo') || E'\x1f' || p."pollingPlaceAddress"),
  p."electionId",
  COALESCE(p."pollingPlaceName", 'Volební místo'),
  p."pollingPlaceAddress",
  MIN(p."createdAt"),
  CURRENT_TIMESTAMP
FROM "Precinct" p
GROUP BY p."electionId", COALESCE(p."pollingPlaceName", 'Volební místo'), p."pollingPlaceAddress";

ALTER TABLE "Precinct" ADD COLUMN "pollingPlaceId" TEXT;

UPDATE "Precinct" p
SET "pollingPlaceId" = 'pp_' || md5(p."electionId" || E'\x1f' || COALESCE(p."pollingPlaceName", 'Volební místo') || E'\x1f' || p."pollingPlaceAddress");

DROP INDEX "Precinct_electionId_precinctNumber_key";

UPDATE "Precinct"
SET "precinctNumber" = "sourcePayload"->>'voc'
WHERE "sourceDataset" = 'brno-arcgis-g_volebni_mistnosti_b'
  AND "sourcePayload"->>'voc' ~ '^[0-9]+$';

ALTER TABLE "Precinct" ALTER COLUMN "pollingPlaceId" SET NOT NULL;
ALTER TABLE "Precinct" DROP CONSTRAINT "Precinct_districtId_fkey";
DROP INDEX "Precinct_districtId_precinctNumber_idx";
DROP INDEX "Precinct_electionId_districtId_idx";
ALTER TABLE "Precinct" DROP COLUMN "districtId";
ALTER TABLE "Precinct" DROP COLUMN "pollingPlaceName";
ALTER TABLE "Precinct" DROP COLUMN "pollingPlaceAddress";

DROP TABLE "District";

CREATE UNIQUE INDEX "PollingPlace_electionId_name_address_key"
ON "PollingPlace"("electionId", "name", "address");
CREATE INDEX "PollingPlace_electionId_name_idx"
ON "PollingPlace"("electionId", "name");
CREATE UNIQUE INDEX "Precinct_electionId_precinctNumber_key"
ON "Precinct"("electionId", "precinctNumber");
CREATE INDEX "Precinct_pollingPlaceId_precinctNumber_idx"
ON "Precinct"("pollingPlaceId", "precinctNumber");
CREATE INDEX "Precinct_electionId_pollingPlaceId_idx"
ON "Precinct"("electionId", "pollingPlaceId");

ALTER TABLE "PollingPlace"
  ADD CONSTRAINT "PollingPlace_electionId_fkey"
  FOREIGN KEY ("electionId") REFERENCES "Election"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Precinct"
  ADD CONSTRAINT "Precinct_pollingPlaceId_fkey"
  FOREIGN KEY ("pollingPlaceId") REFERENCES "PollingPlace"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
