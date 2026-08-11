import "dotenv/config";

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getServerSession } from "next-auth";
import { headers } from "next/headers";
import { createAdminUserAction } from "@/server/admin/actions";
import { ADMIN_LOGIN_INVALID_MESSAGE } from "@/lib/admin/messages";
import { INITIAL_ADMIN_CREATE_FORM_STATE } from "@/lib/admin/forms";
import { bootstrapAdminUser } from "@/server/bootstrap/admin";
import { getPrismaClient } from "@/server/db/client";

const { testEnv } = vi.hoisted(() => ({
  testEnv: {
    NODE_ENV: "test",
    DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://ovk:ovk@127.0.0.1:5433/ovk_2026",
    AUTH_SECRET: "0123456789abcdef0123456789abcdef",
    AUTH_TRUST_HOST: "true",
    OVK_BASE_URL: "https://dev.example.org",
    APPLICANT_LOOKUP_HMAC_KEY: "integration-admin-actions-secret-with-enough-length",
    APPLICANT_ENCRYPTION_KEY_ID: "integration-admin-actions-k1",
    APPLICANT_ENCRYPTION_PUBLIC_JWK_B64URL: "eyJjcnYiOiJYMjU1MTkiLCJ4IjoiNGFWZXFGWkFXRi16b2d6YlFBWXk2U3ZqMmp1dXBCbEd6Mlo3WFR2bmxuSSIsImt0eSI6Ik9LUCJ9",
    RECAPTCHA_SITE_KEY: "integration-site-key",
    RECAPTCHA_PROJECT_ID: "integration-project",
    RECAPTCHA_API_KEY: "integration-api-key",
    RECAPTCHA_EXPECTED_ACTION: "public_registration_submit",
    RECAPTCHA_MIN_SCORE: 0.5,
    RECAPTCHA_TEST_OVERRIDE_ENABLED: true,
    RECAPTCHA_TEST_OVERRIDE_SECRET: "integration-recaptcha-secret",
    MAPY_API_KEY: "integration-mapy-key",
    GMAIL_SMTP_HOST: "smtp.gmail.com",
    GMAIL_SMTP_PORT: 587,
    GMAIL_SMTP_USERNAME: "sender@example.com",
    GMAIL_SMTP_APP_PASSWORD: "abcdefghijklmnop",
    GMAIL_EMAIL_FROM: "sender@example.com",
  } as const,
}));

vi.mock("@/server/config/env", () => ({
  getServerEnv: () => testEnv,
}));

vi.mock("next-auth", () => ({
  getServerSession: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));

const prisma = getPrismaClient();
const adminEmailPrefix = "phase5-admin-action";
const adminActions = [
  "admin_login_success",
  "admin_login_rejected",
  "admin_user_created",
  "admin_user_bootstrapped",
];

function buildEmail(suffix: string): string {
  return `${adminEmailPrefix}.${suffix}@example.com`;
}

function buildFormData(email: string): FormData {
  const formData = new FormData();
  formData.set("email", email);
  formData.set("password", "Created123!");
  formData.set("confirmPassword", "Created123!");
  return formData;
}

async function cleanup() {
  await prisma.auditLog.deleteMany({
    where: {
      action: {
        in: adminActions,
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
  vi.clearAllMocks();
  vi.mocked(headers).mockResolvedValue(new Headers());
  await cleanup();
});

afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

describe("admin create action permissions", () => {
  it("rejects unauthenticated admin creation attempts", async () => {
    const targetEmail = buildEmail("unauthenticated");
    vi.mocked(getServerSession).mockResolvedValue(null);

    const result = await createAdminUserAction(
      INITIAL_ADMIN_CREATE_FORM_STATE,
      buildFormData(targetEmail),
    );

    expect(result).toEqual({
      ...INITIAL_ADMIN_CREATE_FORM_STATE,
      status: "error",
      message: ADMIN_LOGIN_INVALID_MESSAGE,
      fieldErrors: {
        form: ADMIN_LOGIN_INVALID_MESSAGE,
      },
    });

    expect(
      await prisma.adminUser.findUnique({
        where: {
          email: targetEmail,
        },
      }),
    ).toBeNull();
  });

  it("rejects stale admin sessions after the admin is deactivated", async () => {
    const creatorEmail = buildEmail("stale-creator");
    const targetEmail = buildEmail("stale-target");
    const creator = await bootstrapAdminUser({
      prisma,
      email: creatorEmail,
      password: "Creator123!",
    });

    await prisma.adminUser.update({
      where: {
        id: creator.id,
      },
      data: {
        isActive: false,
      },
    });

    vi.mocked(getServerSession).mockResolvedValue({
      user: {
        id: creator.id,
        email: creator.email,
        role: "ADMIN",
      },
    });

    const result = await createAdminUserAction(
      INITIAL_ADMIN_CREATE_FORM_STATE,
      buildFormData(targetEmail),
    );

    expect(result).toEqual({
      ...INITIAL_ADMIN_CREATE_FORM_STATE,
      status: "error",
      message: ADMIN_LOGIN_INVALID_MESSAGE,
      fieldErrors: {
        form: ADMIN_LOGIN_INVALID_MESSAGE,
      },
    });

    expect(
      await prisma.adminUser.findUnique({
        where: {
          email: targetEmail,
        },
      }),
    ).toBeNull();
  });
});
