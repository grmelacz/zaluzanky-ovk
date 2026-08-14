ALTER TABLE "RotationOperation"
  ADD CONSTRAINT "rotation_operation_exact_ttl_check"
    CHECK ("expiresAt" = "createdAt" + INTERVAL '24 hours'),
  ADD CONSTRAINT "rotation_operation_nonce_commitment_check"
    CHECK ("nonceCommitment" ~ '^[a-f0-9]{64}$'),
  ADD CONSTRAINT "rotation_operation_applicant_key_values_check"
    CHECK (
      "kind" <> 'APPLICANT_JWE'
      OR (
        length("sourceEncryptionKeyId") > 0
        AND length("targetEncryptionKeyId") > 0
        AND "sourceEncryptionKeyId" <> "targetEncryptionKeyId"
      )
    ),
  ADD CONSTRAINT "rotation_operation_lookup_version_values_check"
    CHECK (
      "kind" <> 'LOOKUP_HMAC'
      OR (
        "sourceLookupHashVersion" > 0
        AND "targetLookupHashVersion" = "sourceLookupHashVersion" + 1
      )
    );
