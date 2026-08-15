# Lookup-HMAC rotation

Lookup-HMAC rotation is an explicit offline operation. The new lookup key is exactly 32 random bytes
encoded as canonical unpadded base64url. It is entered only into the trusted offline artifact and is
never included in a request, result, audit entry, log, or normal runtime history.

1. Take and verify an encrypted PostgreSQL backup, then retain the old lookup key with that backup.
2. An authenticated admin downloads a lookup rotation request for one election. It includes every
   retained encrypted applicant record and server-only fingerprints, but no plaintext or old lookup
   hashes. The target version is exactly source version plus one.
3. On the offline administrator machine, open the static artifact, provide the request, applicant
   private key/passphrase, and the new lookup key. The result contains only ordered application IDs and
   lowercase hexadecimal e-mail/phone HMAC values under `ovk-lookup-hmac-v1`.
4. Stop web and worker immediately before the result dry-run and apply. Mixed-version runtime lookup is
   unsupported.
5. Dry-run then apply the exact result. Database uniqueness checks run in the same transaction; any
   collision, changed row, expiry, missing/extra record, or replay rejects the whole operation.
6. Replace the runtime lookup key and expected lookup version together, verify known-answer vectors and
   row count/version, then restart web and worker.

After a committed apply, rollback requires restoring both the pre-cutover database backup and the old
lookup configuration. Never leave both lookup keys in normal runtime configuration.
