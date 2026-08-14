CREATE TYPE "RotationOperationKind" AS ENUM ('APPLICANT_JWE', 'LOOKUP_HMAC');
CREATE TYPE "RotationOperationStatus" AS ENUM ('PENDING', 'APPLIED', 'EXPIRED');

CREATE TABLE "RotationOperation" (
  "id" TEXT NOT NULL,
  "electionId" TEXT NOT NULL,
  "kind" "RotationOperationKind" NOT NULL,
  "status" "RotationOperationStatus" NOT NULL DEFAULT 'PENDING',
  "sourceEncryptionKeyId" TEXT,
  "targetEncryptionKeyId" TEXT,
  "sourceLookupHashVersion" INTEGER,
  "targetLookupHashVersion" INTEGER,
  "expectedRecordCount" INTEGER NOT NULL,
  "snapshotJson" JSONB NOT NULL,
  "nonceCommitment" TEXT NOT NULL,
  "createdByAdminId" TEXT NOT NULL,
  "appliedByAdminId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "appliedAt" TIMESTAMP(3),
  CONSTRAINT "RotationOperation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RotationOperation_electionId_fkey" FOREIGN KEY ("electionId") REFERENCES "Election"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RotationOperation_createdByAdminId_fkey" FOREIGN KEY ("createdByAdminId") REFERENCES "AdminUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "RotationOperation_appliedByAdminId_fkey" FOREIGN KEY ("appliedByAdminId") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "rotation_operation_expected_record_count_check" CHECK ("expectedRecordCount" >= 0 AND "expectedRecordCount" <= 10000),
  CONSTRAINT "rotation_operation_expiry_check" CHECK ("expiresAt" > "createdAt"),
  CONSTRAINT "rotation_operation_terminal_metadata_check" CHECK (
    ("status" = 'PENDING' AND "appliedAt" IS NULL AND "appliedByAdminId" IS NULL)
    OR ("status" = 'EXPIRED' AND "appliedAt" IS NULL AND "appliedByAdminId" IS NULL)
    OR ("status" = 'APPLIED' AND "appliedAt" IS NOT NULL AND "appliedByAdminId" IS NOT NULL)
  ),
  CONSTRAINT "rotation_operation_kind_fields_check" CHECK (
    ("kind" = 'APPLICANT_JWE'
      AND "sourceEncryptionKeyId" IS NOT NULL AND "targetEncryptionKeyId" IS NOT NULL
      AND "sourceLookupHashVersion" IS NULL AND "targetLookupHashVersion" IS NULL)
    OR
    ("kind" = 'LOOKUP_HMAC'
      AND "sourceEncryptionKeyId" IS NULL AND "targetEncryptionKeyId" IS NULL
      AND "sourceLookupHashVersion" IS NOT NULL AND "targetLookupHashVersion" = "sourceLookupHashVersion" + 1
      AND "sourceLookupHashVersion" > 0)
  )
);

CREATE INDEX "RotationOperation_electionId_status_expiresAt_idx" ON "RotationOperation"("electionId", "status", "expiresAt");
CREATE INDEX "RotationOperation_createdByAdminId_createdAt_idx" ON "RotationOperation"("createdByAdminId", "createdAt");
CREATE UNIQUE INDEX "rotation_operation_one_pending_per_election" ON "RotationOperation"("electionId") WHERE "status" = 'PENDING';
