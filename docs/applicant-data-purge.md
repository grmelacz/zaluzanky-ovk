# Historical 2026 applicant-data purge

The application's original retention policy called for applicant data to be removed after the possible second Senate round ended on 17 October 2026. This runbook describes that historical operation; a new operator must establish their own lawful schedule and backup policy. Deleting rows from the live database does not remove copies in backups or previously downloaded exports.

On each environment, stop new writes, take the required audit/backup evidence, and run `pnpm applicants:purge --dry-run`. Inspect aggregate counts only. Remove temporary decrypted downloads and exports, and delete or cryptographically erase applicant-bearing backup snapshots. Then run `pnpm applicants:purge -- --confirm-october-2026` in that environment and verify the resulting aggregate counts.

The command removes applications, encrypted payloads, lookup hashes, related outbox rows, and application audit payloads. It keeps election and import aggregates and writes one non-identifying `ApplicantDataPurge` audit record. It is idempotent; repeating it has zero application counts. Record backup and export erasure in a protected operator log. Do not put applicant identities or decrypted material in that log.
