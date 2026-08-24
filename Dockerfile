FROM node:24-bookworm-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/* \
  && corepack enable

FROM base AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml prisma.config.ts ./
COPY prisma ./prisma
RUN corepack prepare pnpm@11.11.0 --activate
RUN pnpm install --frozen-lockfile

FROM base AS builder
WORKDIR /app
ARG REGISTRATION_DEADLINE
ENV NODE_ENV=production \
    DATABASE_URL=postgresql://build:build@localhost:5432/build \
    AUTH_SECRET=build-only-auth-secret-with-at-least-32-characters \
    OVK_BASE_URL=https://build.invalid \
    APPLICANT_LOOKUP_HMAC_KEY=build-only-lookup-hmac-key-with-at-least-32-characters \
    APPLICANT_ENCRYPTION_KEY_ID=build-only \
    APPLICANT_ENCRYPTION_PUBLIC_JWK_B64URL=eyJjcnYiOiJYMjU1MTkiLCJ4IjoiNGFWZXFGWkFXRi16b2d6YlFBWXk2U3ZqMmp1dXBCbEd6Mlo3WFR2bmxuSSIsImt0eSI6Ik9LUCJ9 \
    RECAPTCHA_SITE_KEY=build-only-site-key \
    RECAPTCHA_API_KEY=build-only-api-key \
    MAPY_API_KEY=build-only-mapy-key \
    REGISTRATION_DEADLINE=${REGISTRATION_DEADLINE}
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN corepack prepare pnpm@11.11.0 --activate
RUN pnpm prisma:generate
RUN pnpm build
RUN pnpm build:worker

FROM node:24-bookworm-slim AS runner
ENV NODE_ENV=production
WORKDIR /app

RUN groupadd --system nodejs && useradd --system --gid nodejs nextjs

COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/prisma.config.ts ./prisma.config.ts
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/src ./src
COPY --from=builder /app/tsconfig.json ./tsconfig.json
COPY --from=builder /app/dist/worker.mjs ./worker.mjs
RUN rm -f .env .env.*

USER nextjs

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then((res) => { if (!res.ok) process.exit(1); }).catch(() => process.exit(1))"

CMD ["node", "server.js"]
