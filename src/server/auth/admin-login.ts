import type { PrismaClient } from "@/generated/prisma/client";
import { createLookupHash } from "@/lib/crypto/lookups";
import { normalizeEmail } from "@/lib/normalization/email";
import { getServerEnv, type ServerEnv } from "@/server/config/env";
import { verifyPassword } from "@/server/auth/password";
import { getTrustedClientIp } from "@/server/public-registration/request-ip";
import {
  adminLoginSchema,
  type AdminLoginInput,
} from "@/lib/validation/admin-auth";
import { findAdminUserByEmail } from "@/server/repositories/admin-users";
import { getPrismaClient } from "@/server/db/client";
import { createRecaptchaEnterpriseVerifier } from "@/server/recaptcha/verification";

export interface AdminLoginAttemptSuccess {
  ok: true;
  admin: {
    id: string;
    email: string;
    role: "ADMIN";
    isActive: boolean;
  };
}

export interface AdminLoginAttemptFailure {
  ok: false;
  reason: "validation_error" | "invalid_credentials";
}

export type AdminLoginAttemptResult =
  AdminLoginAttemptSuccess | AdminLoginAttemptFailure;

export interface AuthenticateAdminLoginOptions {
  prisma?: PrismaClient;
  env?: ServerEnv;
  requestHeaders?:
    Headers | Record<string, string | string[] | undefined | null>;
  recaptchaVerifier?: ReturnType<typeof createRecaptchaEnterpriseVerifier>;
}

export async function authenticateAdminLogin(
  input: unknown,
  options: AuthenticateAdminLoginOptions = {},
): Promise<AdminLoginAttemptResult> {
  const parsed = adminLoginSchema.safeParse(input);

  if (!parsed.success) {
    return {
      ok: false,
      reason: "validation_error",
    };
  }

  const env = options.env ?? getServerEnv();
  const prisma = options.prisma ?? getPrismaClient();
  const normalizedEmail = normalizeEmail(parsed.data.email);
  const clientIp = getTrustedClientIp(options.requestHeaders ?? new Headers());

  const captcha = await (
    options.recaptchaVerifier ??
    createRecaptchaEnterpriseVerifier({
      env,
      expectedAction: "admin_login_submit",
      requireAction: true,
      maxChallengeAgeMs: 2 * 60 * 1000,
    })
  )({ responseToken: parsed.data.recaptchaToken, remoteIp: clientIp });
  if (!captcha.ok) {
    await recordAdminLoginRejected(
      prisma,
      env,
      parsed.data,
      clientIp,
      "recaptcha_failed",
    );
    return { ok: false, reason: "invalid_credentials" };
  }

  const admin = await findAdminUserByEmail(parsed.data.email, prisma);

  if (!admin || !admin.isActive) {
    await recordAdminLoginRejected(
      prisma,
      env,
      parsed.data,
      clientIp,
      "invalid_credentials",
    );

    return {
      ok: false,
      reason: "invalid_credentials",
    };
  }

  if (!(await verifyPassword(admin.passwordHash, parsed.data.password))) {
    await recordAdminLoginRejected(
      prisma,
      env,
      parsed.data,
      clientIp,
      "invalid_credentials",
      admin.id,
    );

    return {
      ok: false,
      reason: "invalid_credentials",
    };
  }

  await recordAdminLoginSuccess(
    prisma,
    env,
    admin.id,
    normalizedEmail,
    clientIp,
  );

  return {
    ok: true,
    admin: {
      id: admin.id,
      email: admin.email,
      role: "ADMIN",
      isActive: admin.isActive,
    },
  };
}

async function recordAdminLoginSuccess(
  prisma: PrismaClient | undefined,
  env: ServerEnv,
  adminId: string,
  normalizedEmail: string,
  clientIp: string | null,
): Promise<void> {
  if (!prisma) {
    return;
  }

  const emailHash = createLookupHash(
    normalizedEmail,
    env.APPLICANT_LOOKUP_HMAC_KEY,
  );
  const clientIpHash = clientIp
    ? createLookupHash(clientIp, env.APPLICANT_LOOKUP_HMAC_KEY)
    : null;

  await prisma.auditLog.create({
    data: {
      actorType: "ADMIN",
      actorAdminId: adminId,
      entityType: "AdminUser",
      entityId: adminId,
      action: "admin_login_success",
      payloadJson: {
        emailHash,
        clientIpHash,
      },
    },
  });
}

async function recordAdminLoginRejected(
  prisma: PrismaClient | undefined,
  env: ServerEnv,
  input: AdminLoginInput,
  clientIp: string | null,
  reason: "invalid_credentials" | "recaptcha_failed",
  adminId?: string,
): Promise<void> {
  if (!prisma) {
    return;
  }

  const normalizedEmail = normalizeEmail(input.email);
  const emailHash = createLookupHash(
    normalizedEmail,
    env.APPLICANT_LOOKUP_HMAC_KEY,
  );
  const clientIpHash = clientIp
    ? createLookupHash(clientIp, env.APPLICANT_LOOKUP_HMAC_KEY)
    : null;

  await prisma.auditLog.create({
    data: {
      actorType: "SYSTEM",
      actorAdminId: adminId ?? null,
      entityType: "AdminUser",
      entityId: adminId ?? emailHash,
      action: "admin_login_rejected",
      payloadJson: {
        emailHash,
        clientIpHash,
        reason,
      },
    },
  });
}
