BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "EmailOutbox" WHERE "status" = 'PROCESSING') THEN
    RAISE EXCEPTION 'Phase 9.7 outbox cutover requires the worker to be stopped; PROCESSING rows exist.';
  END IF;
END $$;

INSERT INTO "AuditLog" ("id", "actorType", "entityType", "entityId", "action", "payloadJson", "createdAt")
SELECT
  'phase97-outbox-discard',
  'SYSTEM'::"AuditActorType",
  'EmailOutboxMaintenance',
  'phase97-plaintext-cutover',
  'email_outbox_phase97_discarded',
  jsonb_build_object(
    'totalCount', COALESCE(sum(count_by_status), 0),
    'countsByStatus', COALESCE(jsonb_object_agg("status"::text, count_by_status), '{}'::jsonb)
  ),
  now()
FROM (
  SELECT "status", count(*) AS count_by_status
  FROM "EmailOutbox"
  GROUP BY "status"
) counts;

DELETE FROM "EmailOutbox";

ALTER TABLE "EmailOutbox"
  DROP CONSTRAINT IF EXISTS "email_outbox_status_payload_check";

ALTER TABLE "EmailOutbox"
  DROP COLUMN "payloadCiphertext",
  DROP COLUMN "encryptionVersion",
  DROP COLUMN "encryptionKeyId",
  ADD COLUMN "payloadJson" JSONB;

ALTER TABLE "EmailOutbox"
  ADD CONSTRAINT "email_outbox_status_payload_check"
  CHECK (
    ("status" = 'SENT' AND "payloadJson" IS NULL)
    OR
    ("status" IN ('PENDING', 'PROCESSING', 'DEAD_LETTER') AND "payloadJson" IS NOT NULL)
  );

COMMIT;
