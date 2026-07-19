# OVK 2026

Self-hosted registration and admin app for okrskove volebni komise (OVK) 2026, built with Next.js App Router, TypeScript, PostgreSQL, Prisma, Auth.js Credentials, Docker Compose, and Traefik.

## What is scaffolded

- App Router structure under `src/app` with separate public and protected admin areas
- Prisma 7 schema for elections, districts, precincts, applications, admins, imports, audit logs, and email outbox
- Auth.js Credentials setup with Argon2id password hashing and bootstrap script for the first admin
- HMAC lookup hashing and application-side applicant payload encryption helpers
- Dockerfile, Compose, Traefik-ready labels, and GitHub Actions workflow skeletons
- Vitest unit/integration tests and a Playwright smoke test

## Deliberate assumptions

- Applicant PII encryption is scaffolded application-side. The pasted assignment mentioned `pgcrypto` public-key encryption, but the repo policy is stricter and explicitly forbids sending plaintext applicant payloads into SQL encryption helpers. The scaffold follows the repo policy and keeps `pgcrypto` only as a database capability marker in the initial migration.
- Auth sessions use JWT strategy for the credentials flow. Admin identities are persisted in PostgreSQL; session persistence tables are intentionally omitted until there is a concrete reason to add them.
- Public registration, import execution, worker claiming, export generation, rate limiting, and reCAPTCHA verification are not fully implemented yet. The scaffold gives them real module boundaries instead of fake placeholders in route handlers.

## Quick start

1. Copy `.env.example` to `.env` and fill in real values.
2. Install a repo-local Node runtime with `./scripts/install-local-runtime.sh`.
3. Install dependencies with `./scripts/pnpm install`.
4. Generate Prisma Client with `./scripts/pnpm prisma:generate`.
5. Start PostgreSQL locally or via `docker compose up -d postgres`.
6. Apply the schema with `./scripts/pnpm prisma:migrate:dev`.
7. Create the first admin with `./scripts/pnpm bootstrap:admin --email admin@za-luzanky.cz --password 'replace-me-now'`.
8. Run the app with `./scripts/pnpm dev`.

## Useful commands

```bash
./scripts/pnpm lint
./scripts/pnpm typecheck
./scripts/pnpm test
./scripts/pnpm test:e2e
./scripts/pnpm worker
./scripts/pnpm secrets:generate
```

## Local-only tooling

This repo is set up so you do not need a machine-wide Node install.

- `./scripts/install-local-runtime.sh` downloads the official Node.js `v24.18.0` LTS tarball into `.local/runtime`
- `./scripts/pnpm` runs pnpm through the repo-local Node + Corepack runtime
- pnpm content-addressable storage is pinned to `.pnpm-store`
- Corepack cache and pnpm home are also kept under `.local`, not in a global package manager install

If you already have a compatible `node` on your machine, you can still use it, but the intended path for this repo is the local wrapper scripts.

Note: the first `prisma generate` may need network access to Prisma's engine download host. Keeping it out of `postinstall` prevents `pnpm install` from failing just because that fetch is blocked or flaky.

## Repository layout

- `src/app` Next.js routes, layouts, and route handlers
- `src/components` reusable React components
- `src/server` auth, db, crypto, imports, mail, and domain services
- `src/lib` validation, normalization, and shared utilities
- `src/worker` worker entrypoints
- `prisma` schema and migrations
- `tests` unit and integration tests
- `playwright` browser smoke tests
- `scripts` operational bootstrap helpers

## Next build-out steps

- implement transactional public registration flow and admin release flow
- add actual reCAPTCHA verification and abuse controls
- wire ArcGIS import execution, conflict reporting, and admin UI
- add CSV/XLSX exports and authorized decrypted detail view
