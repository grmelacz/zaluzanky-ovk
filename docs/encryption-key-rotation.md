# Applicant-key rotation

Applicant-key rotation is an explicit offline operation. The OVK web and worker processes never
receive an applicant private JWK or passphrase, and they cannot decrypt applicant payloads.

1. Take and verify an encrypted PostgreSQL backup. Record the current public-JWK thumbprint and keep
   the corresponding private file under the documented backup-retention policy.
2. While the web and worker are still running, an authenticated admin downloads an applicant rotation
   request for exactly one election. It contains every `ACTIVE` and `RELEASED` retained application,
   opaque metadata, associations, source ciphertext, a 24-hour expiry, and a one-use nonce.
3. Build with `pnpm applicant-decryptor:build` and share only
   `tools/applicant-decryptor/dist/ovk-applicant-decryptor.html` together with its SHA-256 manifest.
   `tools/applicant-decryptor/index.html` is a repository build input, never an operator artifact.
   Open the self-contained decryptor artifact on the trusted offline administrator machine. Supply the
   request, old private-key file and passphrase, then supply the new strict X25519 public JWK. Keep the
   generated result file; it contains replacement JWE values only, never plaintext or private material.
4. Immediately before dry-run/apply, stop both remote services: `./scripts/pnpm dev:stack stop` in
   development, or the equivalent production-owned web/worker stop procedure. Do not stop PostgreSQL.
5. Upload the result with its exact applicant-result media type and run dry-run. Any added, released,
   reassigned, changed, expired, or duplicate record rejects the complete result. Create a fresh
   operation instead of editing a request or result file.
6. Apply only after dry-run succeeds. Apply updates every retained row in one transaction, writes a
   PII-free audit summary, and consumes the operation; replay is rejected.
7. Replace `APPLICANT_ENCRYPTION_KEY_ID` and `APPLICANT_ENCRYPTION_PUBLIC_JWK_B64URL` together. Verify
   the JWK RFC 7638 thumbprint equals the configured key ID, prove a synthetic encrypt/decrypt challenge
   using the matching new private file, then restart web and worker.

If apply did not commit, keep the old runtime public key. If it committed, recovery requires restoring
the pre-cutover database backup and old public configuration together. Rotation cannot revoke copies of
old ciphertext or private files.
