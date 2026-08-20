import "dotenv/config";

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { authenticateAdminLogin } from "@/server/auth/admin-login";
import { bootstrapAdminUser } from "@/server/bootstrap/admin";
import { createAdminUser } from "@/server/admin/users";
import { getPrismaClient } from "@/server/db/client";
import { type ServerEnv } from "@/server/config/env";
import { createLookupHash } from "@/lib/crypto/lookups";
import { normalizeEmail } from "@/lib/normalization/email";

const prisma = getPrismaClient();

const testEnv = {
  NODE_ENV: "test",
  OVK_BASE_URL: "https://dev.example.org",
  AUTH_SECRET: "0123456789abcdef0123456789abcdef",
  APPLICANT_LOOKUP_HMAC_KEY:
    "integration-admin-lookup-secret-with-enough-length",
} as const satisfies Pick<
  ServerEnv,
  "NODE_ENV" | "OVK_BASE_URL" | "AUTH_SECRET" | "APPLICANT_LOOKUP_HMAC_KEY"
>;

const adminEmailPrefix = "phase5-admin";
const adminActions = [
  "admin_login_success",
  "admin_login_rejected",
  "admin_user_created",
  "admin_user_bootstrapped",
] as const;

const validAdminCaptcha = async () => ({
  ok: true as const,
  hostname: "dev.example.org",
  action: "admin_login_submit",
  score: 0.9,
  challengeTimestamp: new Date(),
});

function buildEmail(suffix: string): string {
  return `${adminEmailPrefix}.${suffix}@example.com`;
}

async function cleanup() {
  await prisma.auditLog.deleteMany({
    where: {
      action: {
        in: [...adminActions],
      },
    },
  });

  await prisma.adminUser.deleteMany({
    where: {
      email: {
        startsWith: `${adminEmailPrefix}.`,
      },
    },
  });
}

beforeEach(async () => {
  await cleanup();
});

afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

describe("admin auth and management", () => {
  it("bootstraps the first admin with null creator metadata and a bootstrap audit log", async () => {
    const email = buildEmail("bootstrap");
    const admin = await bootstrapAdminUser({
      prisma,
      env: testEnv as ServerEnv,
      email,
      password: "Bootstrap123!",
    });

    expect(admin.email).toBe(email.toLowerCase());
    expect(admin.createdByAdminId).toBeNull();
    expect(admin.createdByAdminEmail).toBeNull();

    const auditLog = await prisma.auditLog.findFirst({
      where: {
        action: "admin_user_bootstrapped",
        entityId: admin.id,
      },
      select: {
        payloadJson: true,
      },
    });

    expect(auditLog?.payloadJson).toMatchObject({
      emailHash: createLookupHash(
        normalizeEmail(email),
        testEnv.APPLICANT_LOOKUP_HMAC_KEY,
      ),
      createdByAdminId: null,
    });
  });

  it("authenticates an active admin and records a successful login audit entry", async () => {
    const email = buildEmail("success");
    await bootstrapAdminUser({
      prisma,
      env: testEnv as ServerEnv,
      email,
      password: "Login123!",
    });

    const result = await authenticateAdminLogin(
      {
        email,
        password: "Login123!",
        recaptchaToken: "test-token",
      },
      {
        prisma,
        env: testEnv as ServerEnv,
        requestHeaders: new Headers({
          "x-forwarded-for": "203.0.113.10, 10.0.0.5",
        }),
        recaptchaVerifier: validAdminCaptcha,
      },
    );

    expect(result).toEqual({
      ok: true,
      admin: {
        id: expect.any(String),
        email,
        role: "ADMIN",
        isActive: true,
      },
    });

    const auditLog = await prisma.auditLog.findFirst({
      where: {
        action: "admin_login_success",
      },
      select: {
        payloadJson: true,
      },
    });

    expect(auditLog?.payloadJson).toMatchObject({
      emailHash: createLookupHash(
        normalizeEmail(email),
        testEnv.APPLICANT_LOOKUP_HMAC_KEY,
      ),
      clientIpHash: createLookupHash(
        "203.0.113.10",
        testEnv.APPLICANT_LOOKUP_HMAC_KEY,
      ),
    });
  });

  it("rejects inactive admins with the generic invalid-credentials contract", async () => {
    const email = buildEmail("inactive");
    const admin = await bootstrapAdminUser({
      prisma,
      env: testEnv as ServerEnv,
      email,
      password: "Inactive123!",
    });

    await prisma.adminUser.update({
      where: {
        id: admin.id,
      },
      data: {
        isActive: false,
      },
    });

    const result = await authenticateAdminLogin(
      {
        email,
        password: "Inactive123!",
        recaptchaToken: "test-token",
      },
      {
        prisma,
        env: testEnv as ServerEnv,
        requestHeaders: new Headers({
          "x-forwarded-for": "203.0.113.11",
        }),
        recaptchaVerifier: validAdminCaptcha,
      },
    );

    expect(result).toEqual({
      ok: false,
      reason: "invalid_credentials",
    });

    const auditLog = await prisma.auditLog.findFirst({
      where: {
        action: "admin_login_rejected",
      },
      orderBy: {
        createdAt: "desc",
      },
      select: {
        payloadJson: true,
      },
    });

    expect(auditLog?.payloadJson).toMatchObject({
      emailHash: createLookupHash(
        normalizeEmail(email),
        testEnv.APPLICANT_LOOKUP_HMAC_KEY,
      ),
      reason: "invalid_credentials",
    });
  });

  it("rejects CAPTCHA before accepting credentials and records only the allowlisted audit fields", async () => {
    const email = buildEmail("captcha-rejected");
    await bootstrapAdminUser({
      prisma,
      env: testEnv as ServerEnv,
      email,
      password: "Captcha123!",
    });

    const result = await authenticateAdminLogin(
      {
        email,
        password: "Captcha123!",
        recaptchaToken: "replayed-or-invalid-token",
      },
      {
        prisma,
        env: testEnv as ServerEnv,
        recaptchaVerifier: async () => ({
          ok: false,
          code: "invalid_token",
          reason: "invalid_token",
          errorCodes: ["DUPE"],
          hostname: null,
          action: null,
          score: null,
        }),
      },
    );

    expect(result).toEqual({ ok: false, reason: "invalid_credentials" });
    const auditLog = await prisma.auditLog.findFirst({
      where: { action: "admin_login_rejected" },
      orderBy: { createdAt: "desc" },
      select: { payloadJson: true },
    });
    expect(auditLog?.payloadJson).toEqual({
      emailHash: createLookupHash(
        normalizeEmail(email),
        testEnv.APPLICANT_LOOKUP_HMAC_KEY,
      ),
      clientIpHash: null,
      reason: "recaptcha_failed",
    });
    expect(JSON.stringify(auditLog?.payloadJson)).not.toContain(
      "replayed-or-invalid-token",
    );
    expect(JSON.stringify(auditLog?.payloadJson)).not.toContain("DUPE");
  });

  it("keeps repeated invalid admin login attempts on the same generic contract", async () => {
    const email = buildEmail("ratelimit-login");
    await bootstrapAdminUser({
      prisma,
      env: testEnv as ServerEnv,
      email,
      password: "RateLimit123!",
    });

    const headers = new Headers({
      "x-forwarded-for": "203.0.113.12, 10.0.0.5",
    });

    const first = await authenticateAdminLogin(
      {
        email,
        password: "wrongpass",
        recaptchaToken: "test-token",
      },
      {
        prisma,
        env: testEnv as ServerEnv,
        requestHeaders: headers,
        recaptchaVerifier: validAdminCaptcha,
      },
    );

    const second = await authenticateAdminLogin(
      {
        email,
        password: "wrongfinal",
        recaptchaToken: "test-token",
      },
      {
        prisma,
        env: testEnv as ServerEnv,
        requestHeaders: headers,
        recaptchaVerifier: validAdminCaptcha,
      },
    );

    expect(first).toEqual({
      ok: false,
      reason: "invalid_credentials",
    });
    expect(second).toEqual({
      ok: false,
      reason: "invalid_credentials",
    });
  });

  it("creates new admins with creator metadata and rejects duplicates deterministically", async () => {
    const creator = await bootstrapAdminUser({
      prisma,
      env: testEnv as ServerEnv,
      email: buildEmail("creator"),
      password: "Creator123!",
    });

    const targetEmail = buildEmail("created");
    const result = await createAdminUser(
      {
        email: targetEmail,
        password: "Created123!",
        confirmPassword: "Created123!",
      },
      {
        prisma,
        env: testEnv as ServerEnv,
        actorAdminId: creator.id,
        requestHeaders: new Headers({
          "x-forwarded-for": "203.0.113.13",
        }),
      },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error("Expected admin creation to succeed.");
    }

    expect(result.admin.createdByAdminId).toBe(creator.id);
    expect(result.admin.createdByAdminEmail).toBe(creator.email);

    const duplicate = await createAdminUser(
      {
        email: targetEmail,
        password: "Created123!",
        confirmPassword: "Created123!",
      },
      {
        prisma,
        env: testEnv as ServerEnv,
        actorAdminId: creator.id,
        requestHeaders: new Headers({
          "x-forwarded-for": "203.0.113.13",
        }),
      },
    );

    expect(duplicate).toMatchObject({
      ok: false,
      reason: "duplicate_email",
      message: "Admina se nepodařilo vytvořit.",
    });
  });
});
