-- Phase 9.7 Stage A: retain AES-v1 material while the stopped maintenance
-- converter populates the JWE-v2 column. The contract migration is separate.
ALTER TABLE "Application"
  ADD COLUMN "encryptedPayloadJwe" TEXT;
