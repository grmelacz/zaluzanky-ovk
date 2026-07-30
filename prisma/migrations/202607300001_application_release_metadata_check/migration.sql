ALTER TABLE "Application"
ADD CONSTRAINT "Application_release_metadata_check"
CHECK (
  (
    "status" = 'ACTIVE'
    AND "releasedAt" IS NULL
    AND "releasedByAdminId" IS NULL
    AND "releaseReason" IS NULL
  )
  OR
  (
    "status" = 'RELEASED'
    AND "releasedAt" IS NOT NULL
    AND "releasedByAdminId" IS NOT NULL
    AND "releaseReason" IS NOT NULL
    AND btrim("releaseReason") <> ''
  )
);
