# OVK 2026 — Za Lužánky

OVK is a self-hosted registration and administration application used by Za Lužánky for polling-station commissions (okrskové volební komise) in Brno's 2026 municipal elections. Its registration, reservation, administration, import, and email flows can be adapted for later municipal elections.

> **For a later election:** Setting a new `REGISTRATION_DEADLINE` controls when registration closes. The supplied application also contains 2026 election dates, an age check tied to 9 October 2026, a 2026 election seed, Brno district and Senate mapping, compensation and email copy, and a 2026 privacy notice. Review and update these before accepting applications for another election. The sample deadline of 2050 is only a setup example, not an election date or a suitable live closing date.

## What it does

Applicants choose a Brno municipal part, polling place, and available precinct; enter their contact and identity details; and submit a registration after server-side validation and reCAPTCHA Enterprise verification. A successful registration atomically reserves the precinct and queues confirmation and operator emails. The public site also shows precinct statistics and election information.

Authenticated administrators can view applications, perform exact lookup, export applicant bundles for offline decryption, release reservations while retaining history, manage admin users, import precinct data from the configured Brno ArcGIS layer, and perform guarded key rotations. A separate worker delivers queued email.

## Components and data flow

The application is one Next.js App Router web process, one PostgreSQL database, and a separate email worker. A shared Traefik proxy terminates HTTPS and forwards requests to the web process on a loopback-only port; the worker has no public listener. Prisma handles normal database access, and committed migrations install the constraints that protect reservations.

1. The public page reads the current election and computes precinct availability from active applications. A route validates the submitted data and reCAPTCHA assessment, then passes it to the registration service.
2. The service normalizes email and phone, computes HMAC lookup values, encrypts applicant details with a public X25519 key, and transactionally creates the application and encrypted email outbox jobs. PostgreSQL partial unique indexes enforce one active application per precinct, email, and phone even when requests race.
3. Admin pages and actions use Auth.js Credentials, database-backed accounts, Argon2id passwords, guarded mutations, and metadata-only audit records. Releasing a reservation changes its lifecycle state to `RELEASED` and frees the precinct without deleting history.
4. An administrator triggers the Brno ArcGIS import manually. The importer validates the mapped source, upserts records idempotently, and reports conflicts with occupied precincts instead of overwriting them.
5. The worker claims due outbox jobs, retries temporary delivery failures, and records final outcomes. Authorized exports remain encrypted until an operator uses the separate decryptor on a trusted offline machine.

The important boundaries are deliberate: applicant PII is encrypted before database storage; exact lookup uses normalized HMACs rather than plaintext columns; the online app never holds the private applicant key; and registration does not send SMTP inside the request. Audit records preserve lifecycle changes. Operators must still provide TLS, rate limits, backups, monitoring, secret management, and a valid privacy notice. See [architecture and data flow](docs/architecture.md), [operational processes](docs/processes.md), and [runtime secrets](docs/security-secrets.md) for implementation and operational detail.

## Stack and layout

Next.js App Router, React, TypeScript, Node.js 24, pnpm 11, PostgreSQL 17, Prisma 7, Auth.js Credentials, Docker Compose, Traefik, Vitest, and Playwright. The production image is built for ARM64 Linux; web and worker run separately.

- `src/app`: public and admin pages, plus HTTP boundaries
- `src/server`: registration, authentication, crypto, imports, repositories, and email logic
- `src/worker`: outbox worker and healthcheck
- `prisma`: schema and committed migrations
- `tests` / `playwright`: unit, integration, and browser checks
- `tools/applicant-decryptor`: offline decryption artifact source

## Quick start for development

Use Node.js `>=24.18 <25`, pnpm 11, PostgreSQL 17, and a disposable database. Docker Compose can start a **development-only** database with fixed local credentials:

```sh
docker compose -f docker-compose.dev.yml up -d postgres
corepack enable
pnpm install --frozen-lockfile
cp .env.example .env
pnpm prisma:generate
pnpm prisma:migrate:deploy
pnpm bootstrap:db --fixtures
pnpm dev
```

The app listens on `127.0.0.1:3001`. Copying `.env.example` supplies the illustrative 2050 deadline, so you need not set `REGISTRATION_DEADLINE` separately for this quick start. The variable remains required when you do not use a sample environment file. Other values in `.env.example` are placeholders: generate your own Auth and HMAC secrets, applicant public/private key pair, reCAPTCHA Enterprise credentials, and Mapy.cz API key before expecting a complete registration to work. `pnpm applicant-keygen -- --output /path/outside/repo/applicant-private.jwe` writes the encrypted private key outside the checkout and prints only the public JWK configuration. `pnpm secrets:generate -- --output /path/outside/repo/initial-secrets.env` creates Auth and HMAC secrets outside the checkout. Keep the private applicant key offline. `--fixtures` is for a disposable development database only.

For production installation, file-backed secrets, migrations, reverse-proxy routing, and verification, follow [deployment](docs/deploy.md). The sample production environment files are [.env.production.example](.env.production.example) and [.env.worker.production.example](.env.worker.production.example). Replace the 2050 example with the actual closing date and review all election-specific content and legal terms before collecting personal data.

## Configuration and security

The web process needs PostgreSQL access, an Auth.js secret, the HMAC lookup key, the applicant **public** JWK and key ID, a canonical base URL, a deadline, reCAPTCHA Enterprise site/project/API keys, and a Mapy.cz key. The worker needs PostgreSQL access and a Gmail SMTP account/app password. The private applicant JWK and passphrase never belong in web or worker configuration. Production Compose mounts separate secret files instead of baking credentials into the image.

The proxy must enforce TLS and appropriate rate limits; no public endpoint should be exposed without the documented reverse proxy. Monitor the worker backlog and protect decrypted exports as sensitive plaintext. An operator must supply backups, email capacity checks, and a privacy notice valid for the deployment. The [applicant-data purge](docs/applicant-data-purge.md) guide describes the 2026 retention procedure and what to review for later use. Read [SECURITY.md](SECURITY.md) before reporting a vulnerability.

## Tests

```sh
pnpm lint
pnpm typecheck
pnpm test:unit
pnpm test:integration
pnpm build
pnpm test:e2e
pnpm test:e2e:smoke
```

Integration tests require `psql`, `createdb`, and a dedicated `TEST_DATABASE_URL` whose database name ends in `_test`; the runner resets that database. The full Playwright suite needs an isolated app with an open registration deadline and `PLAYWRIGHT_BASE_URL` if it is not on `http://127.0.0.1:3001`. The fresh-install smoke checks health, the open form, and the admin boundary without submitting data. Other tests cover the closed state with an explicit past deadline. The real reCAPTCHA smoke is opt-in and requires valid test credentials. Never run fixture or browser tests against production data.

## License, development, and participation

Code: **AGPL-3.0-only**, copyright © 2026 Jan Grmela. See [LICENSE](LICENSE). The Za Lužánky logo and associated marks are **excluded** from the code license; see [NOTICE.md](NOTICE.md). Third-party data and service terms remain their own. Developed using Codex, primarily with GPT Luna and GPT Sol models. See [Contributing](CONTRIBUTING.md) for contribution and test guidance.
