# Runtime secrets

Do not commit, copy into images, or log runtime credentials. `.env.production` and `.env.worker.production` contain non-secret settings only; the production Compose override mounts individual files from `OVK_SECRETS_DIR` under `/run/secrets`. The web receives database URL, Auth.js secret, lookup HMAC, reCAPTCHA backend API, and Mapy API keys. The worker receives only database URL and Gmail app password. PostgreSQL receives only its password.

The production image runs as UID/GID `999:999`. Secret files must be readable by that identity with mode `0600`; the enclosing directory stays mode `0700` and belongs to the deployment account. Confirm UID mapping on the actual host before starting. File-backed settings use `*_FILE` variables. The application refuses a missing, unreadable, empty, or conflicting file/direct value. Prisma CLI needs `DATABASE_URL` exported within the short-lived migration container as shown in [deployment](deploy.md).

The applicant private JWK and passphrase remain on a trusted offline machine and never enter any web, worker, database, or browser-test container. The public JWK and key ID are runtime configuration. Keep protected backups of the offline private material for as long as retained ciphertext may need decryption.

If exposure is confirmed, generate and deploy a replacement, verify the affected service, and revoke the old credential. Applicant-key and lookup-HMAC rotations require their guarded offline procedures, not a simple environment edit: [applicant-key rotation](encryption-key-rotation.md), [lookup-HMAC rotation](lookup-hash-rotation.md). Track owners, dates, scope, and verification in a private operator inventory, never in this repository.
