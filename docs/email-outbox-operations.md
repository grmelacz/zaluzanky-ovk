# Email outbox operations

The worker uses **at-least-once** delivery. If Gmail accepts a message but the worker crashes before marking it `SENT`, the stale job can be retried and produce one duplicate. The outbox ID is retained in `Message-ID` and `X-OVK-Outbox-Id` for correlation. Sent jobs clear their encrypted payload.

Only metadata belongs in worker logs: event, job ID, template key, attempt, sanitized failure code, outcome, and batch counts. Do not log recipients, payloads, message bodies, credentials, or raw SMTP responses.

## Health and recovery

Check `docker compose ... ps worker`, the worker healthcheck, and sanitized recent logs. Healthy diagnostics mean the database is reachable, no stale claim exists, fewer than 25 jobs are due, and the oldest due job is at most 10 minutes old. A stale claim, 25 or more due jobs, or a due job older than 10 minutes is degraded; a database outage or due job older than 60 minutes is failed. Backlog status does not force a container restart loop.

An operator may requeue exactly one corrected `DEAD_LETTER` job with `pnpm outbox:requeue <outbox-id>` in the configured runtime environment. This resets attempts and claim/send/error metadata, keeps the encrypted payload, and writes a metadata-only audit event. It rejects any other state. Do not replay a job before correcting terminal authentication, sender, content, or recipient errors. Temporary connection, timeout, throttling, and SMTP 4xx errors are retried by the worker.

## Gmail capacity and smoke

The original campaign assumed at most 50 recipients/day. This is an operational assumption, not a quota enforced by code. Each registration can create a confirmation and operator notification; release can add another message. A different operator must check the actual Gmail account's limits and monitor daily send count and outbox backlog before opening registration.

After changing SMTP credentials, opt in to one controlled delivery to a non-production mailbox:

```sh
GMAIL_SMTP_SMOKE_ENABLED=true GMAIL_SMOKE_RECIPIENT=controlled@example.com pnpm email:smoke:gmail
```

Use the configured worker environment without printing the password. Confirm receipt and sender authentication, then revoke the old app password. The smoke is never a routine healthcheck. Keep the recipient and opt-in out of committed configuration.
