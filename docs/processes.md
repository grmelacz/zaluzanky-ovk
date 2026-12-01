# Application and operator processes

These steps describe the workflow used in 2026. The sample environments use a 2050 deadline to show the form on a fresh install; set the real deadline and review election-specific content before collecting applications. All commands that touch a database or send mail must run in an environment owned by the operator, with appropriate access controls and backups.

## Applicant registration

1. The server reads the current election and derives available precincts from applications in `ACTIVE` state. The browser presents municipal part, polling place, and precinct choices.
2. The applicant enters identity, address, email, and phone details and acknowledges the privacy notice. The server validates and normalizes the request and verifies a short-lived reCAPTCHA Enterprise assessment.
3. In a database transaction, the registration service enforces the open deadline and current precinct relationship, computes normalized HMAC lookup values, encrypts the applicant payload with the public JWK, creates the active application and audit metadata, and enqueues encrypted email jobs. PostgreSQL unique indexes arbitrate concurrent submissions.
4. The worker later sends confirmation and operator notification. A temporary mail failure does not roll back a successful reservation; monitor the outbox separately. Public error responses avoid disclosing whether a person is already registered.

## Admin authentication, lookup, and release

Admins sign in with persisted Credentials accounts whose passwords are Argon2id hashes. Protected pages and mutations re-check the active admin. An admin can list applications, perform exact-match lookup, and inspect guarded details. Lookup takes normalized email/phone values and compares their HMACs; it is not a plaintext person search.

Releasing a reservation changes the application from `ACTIVE` to `RELEASED` in a transaction, records the actor/time/reason and an audit event, and makes the precinct immediately available. The application is not deleted. If another registration races with release, database constraints remain authoritative. The worker may queue and send a release notification.

## Precinct import

An admin triggers the configured Brno ArcGIS import manually. The importer fetches a bounded snapshot, validates mapped fields and locality information, and upserts source records idempotently. Review the run summary and conflict report after each import. A source change or disappearance that conflicts with an active reservation is reported; the operator must resolve it deliberately rather than overwrite or remove the occupied precinct. A new deployment must review the source's availability and terms before importing.

## Export and offline decryption

An authorized admin can request applicant data for an explicit operational purpose. The online server exports encrypted applicant material and metadata; it does not hold the private decryption key. Build the self-contained offline artifact with `pnpm applicant-decryptor:build`, transfer it to a trusted offline administrator machine, and use the encrypted private JWK and passphrase there. The generated decrypted export is sensitive plaintext: restrict its recipients, storage, retention, and deletion. Do not upload it to issues, analytics, or logs. The private key is never pasted into the online app.

## Key rotation

Applicant encryption and lookup HMAC rotation are separate guarded operations. Both require a verified backup, an authenticated request, offline transformation, dry-run, transactional apply, and coordinated configuration change while web and worker are stopped. A stale or changed dataset fails closed. See the exact [applicant-key](encryption-key-rotation.md) and [lookup-HMAC](lookup-hash-rotation.md) runbooks. A database rollback after a committed rotation must restore matching old key configuration.

## Email outbox

The registration path never sends SMTP. Worker jobs are claimed concurrently, retried only for temporary failures, and marked sent or terminal according to the provider response. A crash at the SMTP/commit boundary can send a duplicate, so operators should use the stable outbox ID in message headers to correlate deliveries. Review backlog and sanitized error metadata. Requeue one corrected dead-letter job at a time using `pnpm outbox:requeue <outbox-id>`; there is no bulk replay. See [email outbox operations](email-outbox-operations.md).

## End of retention

The original applicant data-retention process removed encrypted applications, lookup hashes, related outbox rows, application audit payloads, temporary exports, and applicant-bearing backups after the possible second Senate round. Follow [applicant-data purge](applicant-data-purge.md) for the historical command and its limits. A different operator must set and document a lawful retention period for their own deployment.
