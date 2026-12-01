# Architecture and data flow

OVK 2026 is one Next.js application, a PostgreSQL database, and a separate email worker. Shared Traefik terminates HTTPS and forwards to the web process on a loopback-only port. The worker has no public listener. Prisma is the normal data access layer; migrations contain the PostgreSQL constraints that protect reservations.

## Registration and availability

The public page reads the current election and available precincts from the database. Availability is derived from `ACTIVE` applications, rather than a mutable precinct flag. Public routes validate external input and the reCAPTCHA Enterprise assessment server-side. The registration service normalizes email and phone, derives stable HMAC lookup values, encrypts the applicant payload with the configured public X25519 JWK, and creates the application, reservation, audit metadata, and encrypted outbox jobs transactionally. Partial failure does not leave a reservation without its related records. PostgreSQL partial unique indexes prevent a second active reservation for the same precinct, email, or phone even under concurrent requests.

`RELEASED` applications remain for audit and no longer occupy the precinct or block a later application by the same applicant. Availability is refreshed after create and release. The configured deadline is checked on the server; the supplied environment examples use an illustrative 2050 deadline so a fresh install can show the open form.

## Protected administration

Auth.js Credentials checks a persisted admin user and Argon2id password hash. Admin pages and mutations re-check the current active admin, validate inputs, and write metadata-only audit events. Admins can review applications, perform exact lookup using HMAC values, release a reservation, export protected data, manage admin users, and trigger imports. Role scope is `ADMIN` only.

The online application stores encrypted applicant JWE payloads and lookup hashes. It does not have the applicant private JWK. Authorized export packages are handled with the self-contained offline decryptor artifact; decrypted data must be managed as sensitive operator material. Rotation operations use a request, offline transformation, dry-run, and transactional apply so a changed dataset or stale request cannot silently mix keys.

## Import and mail

The manual Brno importer fetches a bounded ArcGIS snapshot using an explicit field map, validates identifiers and addresses, and upserts municipal parts, polling places, and precincts. Repeated imports are idempotent. Changes that conflict with occupied precincts produce a conflict report and do not destructively alter those records.

The outbox worker claims due jobs with PostgreSQL concurrency control, sends through Gmail SMTP with required STARTTLS, schedules retries for transient failures, and records terminal failure. Delivery is **at least once**: a worker crash after SMTP accepts a message but before the `SENT` update can produce a duplicate. Outbox IDs appear in message headers for correlation. Sent jobs clear their encrypted payload.

## Boundaries and limitations

Secrets and applicant plaintext must not appear in logs. TLS, rate limits, backups, certificate renewal, and host hardening belong to the operator's deployment. The 2026 election facts, age-eligibility date, election seed, Brno ArcGIS mapping, Czech privacy text, email copy, and Gmail provider assumption reflect the original campaign; adapting the app for a later election requires reviewing and updating them in addition to the registration deadline. See [deployment](deploy.md) and [operational processes](processes.md).
