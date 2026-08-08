BEGIN;

ALTER TABLE "EmailOutbox"
  ALTER COLUMN "payloadCiphertext" DROP NOT NULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "EmailOutbox" WHERE "status" = 'PROCESSING') THEN
    RAISE EXCEPTION 'Phase 9.5 rollout requires the email worker to be stopped; PROCESSING outbox rows exist.';
  END IF;
END $$;

INSERT INTO "AuditLog" ("id", "actorType", "entityType", "entityId", "action", "payloadJson", "createdAt")
SELECT
  'legacy-email-outbox-' || "id",
  'SYSTEM'::"AuditActorType",
  'EmailOutbox',
  "id",
  'email_outbox_legacy_discarded',
  jsonb_build_object('templateKey', "templateKey", 'priorStatus', "status"),
  now()
FROM "EmailOutbox"
WHERE "status" IN ('PENDING', 'PROCESSING', 'DEAD_LETTER');

DELETE FROM "EmailOutbox"
WHERE "status" IN ('PENDING', 'PROCESSING', 'DEAD_LETTER');

UPDATE "EmailOutbox"
SET "payloadCiphertext" = NULL
WHERE "status" = 'SENT';

ALTER TABLE "EmailOutbox"
  ADD CONSTRAINT "email_outbox_status_payload_check"
  CHECK (
    ("status" = 'SENT' AND "payloadCiphertext" IS NULL)
    OR
    ("status" IN ('PENDING', 'PROCESSING', 'DEAD_LETTER') AND "payloadCiphertext" IS NOT NULL)
  );

COMMIT;
