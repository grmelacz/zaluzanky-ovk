# Contributing

This repository is published as a historical, election-specific source release. Issues and pull requests are welcome for reproducibility, documentation, and security corrections, but there is no committed maintenance or response schedule. For security reports, follow [SECURITY.md](SECURITY.md).

Before proposing a change, run `pnpm lint`, `pnpm typecheck`, and `pnpm test:unit`. Changes to persistence, authentication, registration, imports, crypto, or the outbox should include the relevant PostgreSQL integration tests. Never submit real applicant data, secret values, or production configuration.
