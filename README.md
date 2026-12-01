# OVK 2026 — Za Lužánky

Source release of the self-hosted registration and administration system used for Za Lužánky's 2026 Brno polling-station commission (okrsková volební komise, OVK) campaign.

> **Historical application.** The registration deadline in this release was 7 September 2026 and has passed. Election dates, compensation figures, the privacy notice, Brno district mapping, and email copy are specific to the 2026 Czech municipal and Senate elections. A fresh installation starts with registration closed. Review and change those facts and the legal notice before using a modified version for another campaign. This repository is not a hosted service or an actively supported election platform.

## What it does

Applicants choose a Brno municipal part, polling place, and available precinct; enter their contact and identity details; and submit a registration after server-side validation and reCAPTCHA Enterprise verification. A successful registration atomically reserves the precinct and queues confirmation and operator emails.

Authenticated administrators can view applications, perform exact lookup, export applicant bundles for offline decryption, release a reservation while retaining its history, manage admin users, import current precinct data from the configured Brno ArcGIS layer, and perform guarded key-rotation operations. A separate worker sends queued mail. The app provides a public statistics view and Czech information pages.

| Area           | Core rule                                                                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Reservation    | At most one active application per precinct, email, and phone, enforced by PostgreSQL indexes. Released applications remain in history.                                  |
| Applicant data | PII is encrypted in the application before persistence. Normalized email and phone HMACs support exact lookup and duplicate prevention without plaintext lookup columns. |
| Mail           | Registration writes an encrypted outbox job; the request does not call SMTP. The worker claims, retries, and records delivery outcomes.                                  |
| Administration | Auth.js Credentials with database-backed admins, Argon2id passwords, guarded routes/actions, and audit records.                                                          |
| Import         | Manual, idempotent Brno ArcGIS import with a conflict report instead of destructive changes to occupied precincts.                                                       |
| Decryption     | The online app has only a public applicant encryption key. The private key stays offline for authorized exports and rotations.                                           |

See [architecture and data flow](docs/architecture.md) and [operational processes](docs/processes.md) for the details and limits of these controls.

## Stack and layout

Next.js App Router, React, TypeScript, Node.js 24, pnpm 11, PostgreSQL 17, Prisma 7, Auth.js Credentials, Docker Compose, Traefik, Vitest, and Playwright. The production image is built for ARM64 Linux; the web and worker are separate processes.

- `src/app`: public pages, admin pages, and HTTP boundaries
- `src/server`: registration, auth, crypto, imports, repositories, and email logic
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

The app listens on `127.0.0.1:3001`. `.env.example` contains placeholders: generate your own Auth and HMAC secrets, applicant public/private key pair, reCAPTCHA Enterprise credentials, and Mapy.cz API key before expecting registration to work. `pnpm applicant-keygen -- --output /path/outside/repo/applicant-private.jwe` writes the encrypted private key outside the checkout and prints only the public JWK configuration. `pnpm secrets:generate -- --output /path/outside/repo/initial-secrets.env` creates Auth and HMAC secrets outside the checkout. Keep the private applicant key offline. `--fixtures` is for a disposable development database only.

The 2026 registration deadline is already past. For a test registration, set a future `REGISTRATION_DEADLINE` in the disposable environment and use a reCAPTCHA test key authorized for its origin. Do not change the historical election facts in a real deployment without reviewing the entire public copy and privacy basis.

For production installation, file-backed secrets, migrations, reverse-proxy routing, and verification, follow [deployment](docs/deploy.md). The sample production environment files are [.env.production.example](.env.production.example) and [.env.worker.production.example](.env.worker.production.example).

## Configuration and security

The web process needs PostgreSQL access, an Auth.js secret, the HMAC lookup key, the applicant **public** JWK and key ID, a canonical base URL, a deadline, reCAPTCHA Enterprise site/project/API keys, and a Mapy.cz key. The worker needs PostgreSQL access and a Gmail SMTP account/app password. The private applicant JWK and passphrase never belong in web or worker configuration. The production Compose files use separate secret files for the sensitive values; see [runtime secrets](docs/security-secrets.md).

This release has a specific threat model and operational assumptions. Proxy rate limits and TLS are configured outside the app; no public endpoint should be exposed without the documented reverse proxy. An operator must supply backups, monitoring, email capacity checks, and a privacy notice valid for the operator and use case. The 2026 data-retention procedure is described in [applicant-data purge](docs/applicant-data-purge.md). Read [SECURITY.md](SECURITY.md) before reporting a vulnerability.

## Tests

```sh
pnpm lint
pnpm typecheck
pnpm test:unit
pnpm test:integration
pnpm build
pnpm test:e2e
pnpm test:e2e:archive
```

Integration tests require `psql`, `createdb`, and a dedicated `TEST_DATABASE_URL` whose database name ends in `_test`; the runner resets that database. The full Playwright suite needs an isolated app with a temporarily future registration deadline and `PLAYWRIGHT_BASE_URL` if it is not on `http://127.0.0.1:3001`. The archive smoke checks the shipped closed state and admin boundary without changing data. The real reCAPTCHA smoke is opt-in and requires valid test credentials. Never run fixture or browser tests against production data.

## License and participation

Code: **AGPL-3.0-only**, copyright © 2026 Jan Grmela. See [LICENSE](LICENSE). The Za Lužánky logo and associated marks are **excluded** from the code license; see [NOTICE.md](NOTICE.md). Third-party data and service terms remain their own. [Contributing](CONTRIBUTING.md) explains the historical maintenance status and test expectations.
