# Encryption-key rotation

v1 has no runtime keyring. Rotate the applicant/outbox encryption key only during a maintenance window, with web and worker stopped. The procedure re-encrypts every historical `Application` and `EmailOutbox` envelope before the new key ID becomes the active runtime key.

1. Back up PostgreSQL and keep the old key material in the approved secret record.
2. Set `OVK_REKEY_OLD_KEY_HEX` and `OVK_REKEY_OLD_KEY_ID` to the current key; set `APPLICANT_ENCRYPTION_KEY_HEX` and `APPLICANT_ENCRYPTION_KEY_ID` to the new key. Do not put either key on a command line or in git.
3. Run `./scripts/pnpm tsx --env-file=.env scripts/re-encrypt-applicant-data.ts`. This dry run decrypts and validates every envelope without writing changes. Any failure aborts the procedure.
4. Run the same command with `OVK_REKEY_APPLY=true` in the protected remote environment. It writes every new envelope in one database transaction.
5. Start web and worker with the new active key, run detail/export/outbox tests and a controlled worker delivery smoke, then retain the old encrypted database backup until the change window is accepted.

Never change `APPLICANT_ENCRYPTION_KEY_ID` before the successful dry run and apply. The script emits counts only; it never logs plaintext, ciphertext, or keys.
