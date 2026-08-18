# October 2026 applicant-data purge

After the possible Senate second round ends on 17 October 2026, an approved SSH operator runs the purge on each environment. First run `./scripts/pnpm applicants:purge --dry-run`, inspect only aggregate counts, remove temporary downloads and exports, and confirm that applicant-bearing backups or encrypted backup snapshots are deleted or cryptographically erased. Then run `./scripts/pnpm applicants:purge -- --confirm-october-2026`.

The command removes applications (including encrypted payloads and lookup hashes), their outbox rows, and application audit payloads. It keeps election/import aggregates and writes one non-identifying `ApplicantDataPurge` audit record. It is idempotent; a repeat has zero application counts. A routine backup expiry after October is insufficient: restore media must be removed or made irrecoverable in the same operation and the operator must record that action in the deployment log.
