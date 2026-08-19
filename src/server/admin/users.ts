import type { PrismaClient } from "@/generated/prisma/client";
import { createLookupHash } from "@/lib/crypto/lookups";
import {
  ADMIN_USER_CREATE_GENERIC_MESSAGE,
  ADMIN_USER_CREATE_SUCCESS_MESSAGE,
} from "@/lib/admin/messages";
import { normalizeEmail } from "@/lib/normalization/email";
import { getServerEnv, type ServerEnv } from "@/server/config/env";
import { hashPassword } from "@/server/auth/password";
import { getTrustedClientIp } from "@/server/public-registration/request-ip";
import { adminCreateSchema } from "@/lib/validation/admin-user";
import { getPrismaClient } from "@/server/db/client";

type AdminClient = PrismaClient;

export interface AdminUserListItem {
  id: string;
  email: string;
  role: "ADMIN";
  isActive: boolean;
  createdAt: Date;
  createdByAdminId: string | null;
  createdByAdminEmail: string | null;
}

export interface AdminUserCreateSuccess {
  ok: true;
  message: string;
  admin: AdminUserListItem;
}

export interface AdminUserCreateFailure {
  ok: false;
  reason: "validation_error" | "duplicate_email";
  message: string;
  fieldErrors: Partial<
    Record<"email" | "password" | "confirmPassword" | "form", string>
  >;
}

export type AdminUserCreateResult =
  AdminUserCreateSuccess | AdminUserCreateFailure;

export interface CreateAdminUserOptions {
  prisma?: AdminClient;
  env?: ServerEnv;
  actorAdminId: string;
  requestHeaders?:
    Headers | Record<string, string | string[] | undefined | null>;
}

export interface BootstrapAdminUserOptions {
  prisma?: AdminClient;
  env?: ServerEnv;
  email: string;
  password: string;
}

export async function listAdminUsers(
  prisma: AdminClient = getPrismaClient(),
): Promise<AdminUserListItem[]> {
  const admins = await prisma.adminUser.findMany({
    orderBy: [
      {
        createdAt: "asc",
      },
      {
        email: "asc",
      },
    ],
    select: {
      id: true,
      email: true,
      role: true,
      isActive: true,
      createdAt: true,
      createdByAdminId: true,
      createdByAdmin: {
        select: {
          email: true,
        },
      },
    },
  });

  return admins.map((admin) => ({
    id: admin.id,
    email: admin.email,
    role: "ADMIN",
    isActive: admin.isActive,
    createdAt: admin.createdAt,
    createdByAdminId: admin.createdByAdminId,
    createdByAdminEmail: admin.createdByAdmin?.email ?? null,
  }));
}

export async function createAdminUser(
  input: unknown,
  options: CreateAdminUserOptions,
): Promise<AdminUserCreateResult> {
  const parsed = adminCreateSchema.safeParse(input);

  if (!parsed.success) {
    return {
      ok: false,
      reason: "validation_error",
      message: "Zkontroluj označená pole.",
      fieldErrors: flattenAdminCreateIssues(parsed.error.issues),
    };
  }

  const env = options.env ?? getServerEnv();
  const prisma = options.prisma ?? getPrismaClient();
  const normalizedEmail = normalizeEmail(parsed.data.email);
  const clientIp = getTrustedClientIp(options.requestHeaders ?? new Headers());

  const existing = await prisma.adminUser.findUnique({
    where: {
      email: normalizedEmail,
    },
    select: {
      id: true,
    },
  });

  if (existing) {
    return {
      ok: false,
      reason: "duplicate_email",
      message: ADMIN_USER_CREATE_GENERIC_MESSAGE,
      fieldErrors: {
        form: ADMIN_USER_CREATE_GENERIC_MESSAGE,
      },
    };
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const emailHash = createLookupHash(
    normalizedEmail,
    env.APPLICANT_LOOKUP_HMAC_KEY,
  );
  const clientIpHash = clientIp
    ? createLookupHash(clientIp, env.APPLICANT_LOOKUP_HMAC_KEY)
    : null;

  try {
    const admin = await prisma.$transaction(async (tx) => {
      const created = await tx.adminUser.create({
        data: {
          email: normalizedEmail,
          passwordHash,
          role: "ADMIN",
          isActive: true,
          createdByAdminId: options.actorAdminId,
        },
        select: {
          id: true,
          email: true,
          role: true,
          isActive: true,
          createdAt: true,
          createdByAdminId: true,
          createdByAdmin: {
            select: {
              email: true,
            },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          actorType: "ADMIN",
          actorAdminId: options.actorAdminId,
          entityType: "AdminUser",
          entityId: created.id,
          action: "admin_user_created",
          payloadJson: {
            emailHash,
            clientIpHash,
            createdByAdminId: options.actorAdminId,
          },
        },
      });

      return created;
    });
    return {
      ok: true,
      message: ADMIN_USER_CREATE_SUCCESS_MESSAGE,
      admin: {
        id: admin.id,
        email: admin.email,
        role: "ADMIN",
        isActive: admin.isActive,
        createdAt: admin.createdAt,
        createdByAdminId: admin.createdByAdminId,
        createdByAdminEmail: admin.createdByAdmin?.email ?? null,
      },
    };
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return {
        ok: false,
        reason: "duplicate_email",
        message: ADMIN_USER_CREATE_GENERIC_MESSAGE,
        fieldErrors: {
          form: ADMIN_USER_CREATE_GENERIC_MESSAGE,
        },
      };
    }

    throw error;
  }
}

export async function bootstrapAdminUser(
  options: BootstrapAdminUserOptions,
): Promise<AdminUserListItem> {
  const env = options.env ?? getServerEnv();
  const prisma = options.prisma ?? getPrismaClient();
  const normalizedEmail = normalizeEmail(options.email);
  const passwordHash = await hashPassword(options.password);
  const existing = await prisma.adminUser.findUnique({
    where: {
      email: normalizedEmail,
    },
    select: {
      id: true,
      createdByAdminId: true,
    },
  });
  const emailHash = createLookupHash(
    normalizedEmail,
    env.APPLICANT_LOOKUP_HMAC_KEY,
  );

  const admin = await prisma.adminUser.upsert({
    where: {
      email: normalizedEmail,
    },
    update: {
      passwordHash,
      isActive: true,
    },
    create: {
      email: normalizedEmail,
      passwordHash,
      role: "ADMIN",
      isActive: true,
      createdByAdminId: null,
    },
    select: {
      id: true,
      email: true,
      role: true,
      isActive: true,
      createdAt: true,
      createdByAdminId: true,
      createdByAdmin: {
        select: {
          email: true,
        },
      },
    },
  });

  if (!existing) {
    await prisma.auditLog.create({
      data: {
        actorType: "SYSTEM",
        actorAdminId: null,
        entityType: "AdminUser",
        entityId: admin.id,
        action: "admin_user_bootstrapped",
        payloadJson: {
          emailHash,
          createdByAdminId: null,
        },
      },
    });
  }

  return {
    id: admin.id,
    email: admin.email,
    role: "ADMIN",
    isActive: admin.isActive,
    createdAt: admin.createdAt,
    createdByAdminId: admin.createdByAdminId,
    createdByAdminEmail: admin.createdByAdmin?.email ?? null,
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}

function flattenAdminCreateIssues(
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>,
): Partial<Record<"email" | "password" | "confirmPassword" | "form", string>> {
  const fieldErrors: Partial<
    Record<"email" | "password" | "confirmPassword" | "form", string>
  > = {};

  for (const issue of issues) {
    const field = issue.path[0];

    if (
      field === "email" ||
      field === "password" ||
      field === "confirmPassword"
    ) {
      fieldErrors[field] ??= issue.message;
      continue;
    }

    fieldErrors.form ??= issue.message;
  }

  return fieldErrors;
}
