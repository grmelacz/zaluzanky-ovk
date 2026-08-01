DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "PollingPlace" WHERE "cityQuarterId" IS NULL) THEN
    RAISE EXCEPTION 'City-quarter backfill is required before this migration.';
  END IF;
END $$;

ALTER TABLE "PollingPlace" ALTER COLUMN "cityQuarterId" SET NOT NULL;
ALTER TABLE "PollingPlace"
  ADD CONSTRAINT "PollingPlace_cityQuarterId_fkey"
  FOREIGN KEY ("cityQuarterId") REFERENCES "CityQuarter"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
