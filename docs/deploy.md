# Fresh self-hosted deployment

This is a reproducible deployment of the **historical 2026 application** on an ARM64 Linux host. It requires a new domain, secrets, Google reCAPTCHA Enterprise and Mapy.cz credentials, a Gmail account with an app password, Docker Engine with Compose, and external Traefik. It does not activate registration with the shipped September 2026 deadline. Review all election-specific copy and the privacy notice before changing that deadline or collecting applicant data.

## 1. Prepare the host and configuration

Install Docker Engine and Compose, provide DNS for the application domain, and keep the host clock synchronized. Use a non-root deployment account with Docker access. Keep source, secrets, and backups in separate directories. Traefik should own ports 80/443, TLS certificates, and route to `http://127.0.0.1:3010`; the app Compose file binds only that loopback address. Do not expose PostgreSQL or the web container directly to the internet. Apply rate limits to public submission, admin login, exact lookup, export, and import routes at the proxy. A separate Linux-host Traefik example is provided as [Compose](traefik.compose.example.yml), [static configuration](traefik.static.example.yml), and [dynamic routing](traefik.dynamic.example.yml). Copy all three to a protected ingress directory, rename them to `docker-compose.yml`, `traefik.yml`, and `dynamic.yml`, replace the domain and ACME email, create `acme.json` with mode `0600`, validate `docker compose config -q`, and start that stack separately. The example uses host networking so it can reach the application's loopback port; review its rate limits and certificate operations for your host.

Copy `.env.production.example` to `.env.production` and `.env.worker.production.example` to `.env.worker.production`. Set both `OVK_BASE_URL` and `NEXTAUTH_URL` to the exact HTTPS origin, then set the reCAPTCHA site key and project ID, the public applicant key ID/JWK, and the Gmail sender account. Put only non-secret values in these files. `.env.production` is also supplied to `docker compose --env-file` so the required `REGISTRATION_DEADLINE` build argument is available. For a public service, use an Enterprise site key authorized for that domain. `OVK_DEV_ORIGIN` is only for an alternate **development** origin.

Generate the applicant key on a trusted offline machine:

```sh
pnpm install --frozen-lockfile
pnpm applicant-keygen -- --output /secure/offline/applicant-private.jwe
```

The command prompts for a passphrase and prints the **public** JWK value and key ID for `.env.production`. Store the encrypted private artifact and its passphrase separately, outside the server and repository. It is required for authorized decryption and rotation, never for web/worker startup.

## 2. Create file-backed secrets

Set `OVK_SECRETS_DIR` to an absolute directory outside the source checkout, owned by the deployment account and mode `0700`. Create these files with mode `0600` and ownership readable by container UID/GID `999:999` (the production image's runtime user). The directory itself remains owned by the deployment account. Never print values in terminal output or shell history.

| File                        | Purpose                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------- |
| `postgres_password`         | Random PostgreSQL role password.                                                      |
| `database_url`              | `postgresql://ovk:<encoded-password>@postgres:5432/ovk_2026` using the same password. |
| `auth_secret`               | Independent random Auth.js secret, at least 32 characters.                            |
| `applicant_lookup_hmac_key` | Independent random lookup HMAC key, at least 32 characters.                           |
| `recaptcha_api_key`         | Google Cloud backend assessments API key.                                             |
| `mapy_api_key`              | Mapy.cz API key.                                                                      |
| `gmail_smtp_app_password`   | The Gmail sender account's 16-character app password.                                 |

`pnpm secrets:generate -- --output /secure/offline/initial-secrets.env` can generate the Auth and HMAC values outside the repository; split them into the corresponding protected files without echoing them. Generate the PostgreSQL password independently. Do not use the development database credentials in production. The web receives only its own listed secrets; the worker receives only database and SMTP secrets. The applicant private JWK is **never** mounted. See [runtime secrets](security-secrets.md).

## 3. Build, migrate, and start

Run from the source checkout, with `OVK_SECRETS_DIR` exported in the deployment shell. The examples use Bash and the committed Compose files:

```sh
export OVK_SECRETS_DIR=/absolute/path/outside/checkout/ovk-secrets
COMPOSE=(docker compose --env-file .env.production -p ovk -f docker-compose.yml -f docker-compose.prod.yml)
"${COMPOSE[@]}" config -q
"${COMPOSE[@]}" up -d postgres
"${COMPOSE[@]}" build web worker
"${COMPOSE[@]}" run --rm -T web sh -ceu 'export DATABASE_URL="$(cat "$DATABASE_URL_FILE")"; exec node_modules/.bin/prisma migrate deploy'
"${COMPOSE[@]}" up -d web worker
"${COMPOSE[@]}" ps
curl --fail --silent http://127.0.0.1:3010/api/health
```

The migration command exports the file-backed database URL only inside the short-lived container because Prisma CLI reads `DATABASE_URL` directly. Do not paste a URL containing a password into the shell command. For a **new empty database**, create the initial admin through stdin after migrations; the bootstrap also creates the 2026 election record. Import precincts through the guarded admin import before expecting registration choices:

```sh
read -r -s -p 'New admin password: ' admin_password; printf '\n'
printf '%s\n' "$admin_password" | "${COMPOSE[@]}" run --rm -T web node_modules/.bin/tsx scripts/bootstrap-admin.ts --email admin@example.org --password-stdin
unset admin_password
```

Choose your own admin address. The password does not appear in command arguments. Never use `--fixtures` on a database containing applicant data. Confirm HTTPS, host routing, security headers, a guarded admin login, and a closed registration state through Traefik. Enable a real submission only after the legal and operational review, with a test registration in an isolated environment first.

## 4. Operations and rollback

Run the web and worker separately. Take encrypted database backups and practice restoration; include matching public-key/HMAC configuration in a rollback set. Monitor app/worker health, outbox backlog, certificate expiry, disk space, and Gmail quota. Updates use the same build/migrate/start order after a verified backup. Some committed migrations are data-sensitive and are not automatically reversible; review their SQL and use a restore plan before upgrading a populated database. This release's historical data purge is described in [applicant-data purge](applicant-data-purge.md).

Stop services with `"${COMPOSE[@]}" stop web worker`, leaving PostgreSQL and its volume intact. Never run `docker compose down -v` against retained data. See [processes](processes.md) for import, release, export, outbox recovery, and key rotation.
