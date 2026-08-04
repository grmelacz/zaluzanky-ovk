DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "EmailOutbox" WHERE "status"::text = 'FAILED') THEN
    RAISE EXCEPTION 'Cannot remove EmailOutboxStatus.FAILED while EmailOutbox rows still use it';
  END IF;
END $$;

ALTER TABLE "EmailOutbox" ALTER COLUMN "status" DROP DEFAULT;
ALTER TYPE "EmailOutboxStatus" RENAME TO "EmailOutboxStatus_old";
CREATE TYPE "EmailOutboxStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'DEAD_LETTER');
ALTER TABLE "EmailOutbox" ALTER COLUMN "status" TYPE "EmailOutboxStatus" USING "status"::text::"EmailOutboxStatus";
ALTER TYPE "EmailOutboxStatus_old" RENAME TO "EmailOutboxStatus_removed_20260804";

ALTER TABLE "EmailOutbox" ALTER COLUMN "status" SET DEFAULT 'PENDING';
