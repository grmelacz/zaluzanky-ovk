DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Application" WHERE "encryptedPayloadJwe" IS NULL) THEN
    RAISE EXCEPTION 'Phase 9.7 contract blocked: every application must be converted to JWE first.';
  END IF;
  IF EXISTS (SELECT 1 FROM "Application") AND NOT EXISTS (
    SELECT 1 FROM "AuditLog"
    WHERE "entityType" = 'Phase97'
      AND "entityId" = 'all-applications'
      AND "action" = 'phase97_conversion_verified'
  ) THEN
    RAISE EXCEPTION 'Phase 9.7 contract blocked: offline conversion verification is not recorded.';
  END IF;
END $$;

UPDATE "Application" SET "encryptionVersion" = 2;
ALTER TABLE "Application" DROP COLUMN "encryptedPayload";
ALTER TABLE "Application" RENAME COLUMN "encryptedPayloadJwe" TO "encryptedPayload";
ALTER TABLE "Application" ALTER COLUMN "encryptedPayload" SET NOT NULL;
ALTER TABLE "Application" ADD CONSTRAINT "application_jwe_encryption_version_check" CHECK ("encryptionVersion" = 2);
