CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE "AdminRole" AS ENUM ('ADMIN');
CREATE TYPE "ApplicationStatus" AS ENUM ('ACTIVE', 'RELEASED');
CREATE TYPE "AuditActorType" AS ENUM ('SYSTEM', 'ADMIN', 'WORKER');
CREATE TYPE "EmailOutboxStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'FAILED', 'DEAD_LETTER');
CREATE TYPE "ImportRunStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CONFLICT');

CREATE TABLE "Election" (
  "id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "year" INTEGER NOT NULL,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Election_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "District" (
  "id" TEXT NOT NULL,
  "electionId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "externalId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "District_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Precinct" (
  "id" TEXT NOT NULL,
  "electionId" TEXT NOT NULL,
  "districtId" TEXT NOT NULL,
  "precinctNumber" TEXT NOT NULL,
  "pollingPlaceName" TEXT,
  "pollingPlaceAddress" TEXT NOT NULL,
  "sourceDataset" TEXT NOT NULL,
  "sourceFeatureId" TEXT NOT NULL,
  "sourceUpdatedAt" TIMESTAMP(3),
  "sourcePayload" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Precinct_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AdminUser" (
  "id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "role" "AdminRole" NOT NULL DEFAULT 'ADMIN',
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "createdByAdminId" TEXT,
  CONSTRAINT "AdminUser_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Application" (
  "id" TEXT NOT NULL,
  "electionId" TEXT NOT NULL,
  "precinctId" TEXT NOT NULL,
  "status" "ApplicationStatus" NOT NULL DEFAULT 'ACTIVE',
  "encryptedPayload" BYTEA NOT NULL,
  "encryptionVersion" INTEGER NOT NULL,
  "encryptionKeyId" TEXT NOT NULL,
  "emailHash" TEXT NOT NULL,
  "phoneHash" TEXT NOT NULL,
  "submittedIpHash" TEXT,
  "releasedAt" TIMESTAMP(3),
  "releaseReason" TEXT,
  "releasedByAdminId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Application_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ImportRun" (
  "id" TEXT NOT NULL,
  "electionId" TEXT NOT NULL,
  "sourceKey" TEXT NOT NULL,
  "status" "ImportRunStatus" NOT NULL DEFAULT 'PENDING',
  "summaryJson" JSONB,
  "conflictReportJson" JSONB,
  "errorMessage" TEXT,
  "startedAt" TIMESTAMP(3),
  "finishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "createdByAdminId" TEXT,
  CONSTRAINT "ImportRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EmailOutbox" (
  "id" TEXT NOT NULL,
  "applicationId" TEXT,
  "templateKey" TEXT NOT NULL,
  "status" "EmailOutboxStatus" NOT NULL DEFAULT 'PENDING',
  "payloadCiphertext" BYTEA NOT NULL,
  "encryptionVersion" INTEGER NOT NULL,
  "encryptionKeyId" TEXT NOT NULL,
  "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "claimedAt" TIMESTAMP(3),
  "claimedBy" TEXT,
  "sentAt" TIMESTAMP(3),
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "EmailOutbox_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AuditLog" (
  "id" TEXT NOT NULL,
  "actorType" "AuditActorType" NOT NULL,
  "actorAdminId" TEXT,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "payloadJson" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Election_slug_key" ON "Election"("slug");
CREATE UNIQUE INDEX "District_electionId_slug_key" ON "District"("electionId", "slug");
CREATE UNIQUE INDEX "District_electionId_name_key" ON "District"("electionId", "name");
CREATE UNIQUE INDEX "Precinct_electionId_precinctNumber_key" ON "Precinct"("electionId", "precinctNumber");
CREATE UNIQUE INDEX "Precinct_electionId_sourceDataset_sourceFeatureId_key" ON "Precinct"("electionId", "sourceDataset", "sourceFeatureId");
CREATE INDEX "Precinct_districtId_precinctNumber_idx" ON "Precinct"("districtId", "precinctNumber");
CREATE INDEX "Precinct_electionId_districtId_idx" ON "Precinct"("electionId", "districtId");
CREATE UNIQUE INDEX "AdminUser_email_key" ON "AdminUser"("email");
CREATE UNIQUE INDEX "Application_emailHash_key" ON "Application"("emailHash");
CREATE UNIQUE INDEX "Application_phoneHash_key" ON "Application"("phoneHash");
CREATE INDEX "Application_precinctId_status_idx" ON "Application"("precinctId", "status");
CREATE INDEX "Application_electionId_status_idx" ON "Application"("electionId", "status");
CREATE UNIQUE INDEX "Application_one_active_precinct_idx" ON "Application"("precinctId") WHERE "status" = 'ACTIVE';
CREATE INDEX "ImportRun_electionId_status_idx" ON "ImportRun"("electionId", "status");
CREATE INDEX "EmailOutbox_status_availableAt_idx" ON "EmailOutbox"("status", "availableAt");
CREATE INDEX "AuditLog_entityType_entityId_createdAt_idx" ON "AuditLog"("entityType", "entityId", "createdAt");

ALTER TABLE "District"
  ADD CONSTRAINT "District_electionId_fkey"
  FOREIGN KEY ("electionId") REFERENCES "Election"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Precinct"
  ADD CONSTRAINT "Precinct_electionId_fkey"
  FOREIGN KEY ("electionId") REFERENCES "Election"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Precinct"
  ADD CONSTRAINT "Precinct_districtId_fkey"
  FOREIGN KEY ("districtId") REFERENCES "District"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AdminUser"
  ADD CONSTRAINT "AdminUser_createdByAdminId_fkey"
  FOREIGN KEY ("createdByAdminId") REFERENCES "AdminUser"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Application"
  ADD CONSTRAINT "Application_electionId_fkey"
  FOREIGN KEY ("electionId") REFERENCES "Election"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Application"
  ADD CONSTRAINT "Application_precinctId_fkey"
  FOREIGN KEY ("precinctId") REFERENCES "Precinct"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Application"
  ADD CONSTRAINT "Application_releasedByAdminId_fkey"
  FOREIGN KEY ("releasedByAdminId") REFERENCES "AdminUser"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ImportRun"
  ADD CONSTRAINT "ImportRun_electionId_fkey"
  FOREIGN KEY ("electionId") REFERENCES "Election"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ImportRun"
  ADD CONSTRAINT "ImportRun_createdByAdminId_fkey"
  FOREIGN KEY ("createdByAdminId") REFERENCES "AdminUser"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "EmailOutbox"
  ADD CONSTRAINT "EmailOutbox_applicationId_fkey"
  FOREIGN KEY ("applicationId") REFERENCES "Application"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "AuditLog"
  ADD CONSTRAINT "AuditLog_actorAdminId_fkey"
  FOREIGN KEY ("actorAdminId") REFERENCES "AdminUser"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
