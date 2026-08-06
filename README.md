# OVK 2026

Self-hosted registration and admin app for okrskove volebni komise (OVK) 2026, built with Next.js App Router, TypeScript, PostgreSQL, Prisma, Auth.js Credentials, Docker Compose, and Traefik.

## Current v1 contract

- Public registration is built around an explicitly rendered reCAPTCHA Enterprise checkbox widget plus a backend `projects/*/assessments` REST verification call, and now has a transactional submit path
- Dev and prod use separate Enterprise site keys; dev uses the Google Console testing key and prod uses the production key
- Gmail SMTP uses `smtp.gmail.com:587` with required STARTTLS. The approved production operating assumption is at most 50 recipients/day; see the explicit capacity risk and monitoring gate in the outbox runbook.
- Mail sends from `sender@example.com`
- One active reservation per email, phone, and precinct at a time is the intended contract
- Released applications remain in history and do not block future registration
- Admins can create and list other admins in v1, but cannot deactivate/reactivate them yet
- App Router structure under `src/app` with separate public and protected admin areas
- Prisma 7 schema for elections, districts, precincts, applications, admins, imports, audit logs, and email outbox
- Auth.js Credentials setup with Argon2id password hashing and bootstrap script for the first admin
- HMAC lookup hashing and application-side applicant payload encryption helpers
- Production Docker Compose setup with on-server builds
- Vitest unit/integration baseline tests plus Playwright coverage for public smoke, public submit, and the Phase 5 admin-login flow already wired into the deterministic E2E suite list

## Source of truth

This repo uses one local git repository on the laptop. No hosted forge, registry, or CI service is part of the active workflow.

- The laptop owns git history and initiates sync/deploy
- Remote directories on `host.example.org` are disposable work copies, not cloned repositories
- Only the project-scoped SSH users `ovk-dev-user` and `ovk-prod-user` are supported for remote access
- Only the repo-root private keys `./ovk-dev-user_ed25519` and `./ovk-prod-user_ed25519` should be used for that access
- Source is copied to the server with `scp`
- Remote commands are run with `ssh`
- Developer laptops do not need local Node, pnpm, or Playwright for normal work

## Remote-first runtime model

- `host.example.org` is the canonical runtime machine
- `ovk-dev` maps to `ovk-dev-user@host.example.org`
- `ovk-prod` maps to `ovk-prod-user@host.example.org`
- Public dev host is `https://dev.example.org`
- Public prod host is `https://ovk.z-l.cz`
- Remote dev app runs natively on `http://dev.example.org:3001`
- Remote dev PostgreSQL runs in Docker on `127.0.0.1:5433`
- Production web runs in Docker on `127.0.0.1:3010`
- Shared Traefik lives outside this repo and is owned by the prod user

## Hardening placeholders for later steps

The scaffold keeps the v1 security and ops contract explicit, but these pieces are still wired in later steps:

- CSP and security headers will be added server-side once the real public form and admin workflows need them.
- Rate limiting is enforced at the shared Traefik layer for sensitive routes; the app does not own that throttling, and the remote dev app on `:3001` bypasses Traefik so Vitest and Playwright do not prove those limits.
- Availability reads will get explicit cache/revalidation behavior so precinct state does not stay stale after registration, release, or import changes.
- Public registration uses an explicitly rendered reCAPTCHA Enterprise checkbox widget and backend REST assessment verification; there is no alternative invisible or score-only variant in v1.
- Gmail app passwords are kept in `.local/gmail-email-delivery.md` on the workspace and are not committed.

Use [docs/remote-development.md](/home/developer/Documents/codex-projects/zaluzanky-ovk/docs/remote-development.md) for the full host bootstrap and daily workflow, and [docs/deploy.md](/home/developer/Documents/codex-projects/zaluzanky-ovk/docs/deploy.md) for the production contract.

## Daily development flow

1. Keep the project SSH keys in the repo root. The repo sync/deploy scripts use them directly; [docs/ssh-config.example](/home/developer/Documents/codex-projects/zaluzanky-ovk/docs/ssh-config.example) is only for optional manual `ssh ovk-dev` and `ssh ovk-prod` access.
2. Have root bootstrap `host.example.org` once using the checklist in [docs/remote-development.md](/home/developer/Documents/codex-projects/zaluzanky-ovk/docs/remote-development.md).
3. Edit code locally in this git repo.
4. Audit the remote baseline with `./scripts/remote-audit.sh ovk-dev`.
5. Sync the working tree to the dev host with `./scripts/sync-dev.sh`.
6. `ssh ovk-dev`
7. `cd /srv/ovk-dev/zaluzanky-ovk`
8. Run remote repo commands through `./scripts/pnpm ...` so Corepack-backed hosts work without a global `pnpm` shim.
9. Start the complete remote development stack with `./scripts/pnpm dev:stack`. It starts PostgreSQL, applies committed migrations, and maintains attachable `ovk-web` and `ovk-worker` tmux sessions.
10. Open `http://dev.example.org:3001`.

## Common remote commands

```bash
./scripts/pnpm lint
./scripts/pnpm typecheck
./scripts/pnpm test
./scripts/run-playwright-container.sh deterministic
./scripts/run-playwright-container.sh recaptcha-smoke
./scripts/pnpm worker
./scripts/pnpm dev:stack
./scripts/pnpm dev:stack status
./scripts/pnpm dev:stack attach web
./scripts/pnpm dev:stack attach worker
./scripts/pnpm secrets:generate
./scripts/pnpm bootstrap:db --fixtures
./scripts/pnpm bootstrap:admin --email admin@za-luzanky.cz --password 'replace-me-now'
```

The supported Playwright path on `host.example.org` is the container wrapper in `./scripts/run-playwright-container.sh`, run against an already-running remote dev server. The default Playwright base URL is `http://dev.example.org:3001`.
The deterministic E2E suite list now includes `playwright/admin-login.spec.ts` as the Phase 5 admin-login flow. It bootstraps a deterministic remote admin fixture and covers login success, login failure, admin creation, and stale-session rejection after an admin is deactivated.
The real Enterprise smoke is opt-in: enable `RECAPTCHA_SMOKE_E2E_ENABLED=true` only when the remote dev host uses a Google testing checkbox key that always returns `No CAPTCHA`. If that flag is absent or false, `./scripts/run-playwright-container.sh recaptcha-smoke` exits cleanly as a documented skip.
For the supported containerized smoke path and the recovery notes after a bad run, use the Playwright runbook in [docs/remote-development.md](/home/developer/Documents/codex-projects/zaluzanky-ovk/docs/remote-development.md).

## Production deploy

Deploy production from the laptop with:

```bash
./scripts/deploy-prod.sh
```

That copies the current working tree to `ovk-prod`, builds the Docker images on the server, runs the guarded CityQuarter expand/backfill/contract migration sequence, and restarts `web` and `worker`.

## Deliberate assumptions

- Applicant PII encryption is application-side only. The pasted assignment mentioned `pgcrypto` public-key encryption, but the repo policy is stricter and explicitly forbids sending plaintext applicant payloads into SQL encryption helpers. The scaffold follows the repo policy and keeps `pgcrypto` only as a database capability marker in the initial migration.
- Duplicate prevention is active-only: a released application stays in history, but the same email or phone cannot hold two active reservations at once.
- Public registration uses the Enterprise checkbox widget in the browser and the Enterprise `projects/*/assessments` REST call on the backend, not the legacy score-based flow.
- Admin scope in v1 is create-and-list only. Deactivate/reactivate flows are intentionally out of scope.
- Auth sessions use JWT strategy for the credentials flow. Admin identities are persisted in PostgreSQL; session persistence tables are intentionally omitted until there is a concrete reason to add them.
- Import execution, worker claiming, export generation, and proxy-side abuse controls are still being wired in later steps. The scaffold gives them real module boundaries instead of fake placeholders in route handlers.

## Repository layout

- `src/app` Next.js routes, layouts, and route handlers
- `src/components` reusable React components
- `src/server` auth, db, crypto, imports, mail, and domain services
- `src/lib` validation, normalization, and shared utilities
- `src/worker` worker entrypoints
- `prisma` schema and migrations
- `tests` unit and integration tests
- `playwright` browser tests
- `scripts` laptop-run sync and deploy helpers
- `docs` remote development, deploy, and architecture notes

## Next build-out steps

- implement admin release flow
- add proxy-side abuse controls and rate limiting for sensitive actions
- wire ArcGIS import execution, conflict reporting, and admin UI
- add CSV/XLSX exports and authorized decrypted detail view
