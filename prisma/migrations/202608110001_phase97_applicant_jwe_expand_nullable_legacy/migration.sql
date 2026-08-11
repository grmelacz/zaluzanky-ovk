-- New submissions are JWE-only during Stage A. Retained AES-v1 rows remain
-- readable exclusively by the stopped converter until the contract migration.
ALTER TABLE "Application"
  ALTER COLUMN "encryptedPayload" DROP NOT NULL;
