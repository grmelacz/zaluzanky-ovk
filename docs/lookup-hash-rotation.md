# Lookup-hash v2 cutover

Lookup hashes use a browser SHA-256 digest plus the server-only lookup HMAC key.
The browser never receives the HMAC key. Run this cutover only on the remote
host with web and worker stopped.

1. Back up PostgreSQL and apply the Prisma migration that adds `lookupHashVersion`.
2. Run `./scripts/pnpm lookups:rehash` to decrypt and validate every application
   without writing changes.
3. Run the same command with `OVK_LOOKUP_REHASH_APPLY=true`. It updates all
   hashes and their version in one transaction and emits counts only.
4. Restart web and worker only after every application is version 2. Run the
   registration, exact lookup, export, and worker checks.

If validation or apply fails, keep runtime stopped, restore the database backup,
and restart the preceding release. Do not run a mixed v1/v2 runtime.
