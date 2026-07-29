import { normalizeEmail } from "@/lib/normalization/email";
import { getPrismaClient } from "@/server/db/client";

const adminAuthSelect = {
  id: true,
  email: true,
  passwordHash: true,
  role: true,
  isActive: true,
} as const;

export async function findAdminUserByEmail(
  email: string,
  client = getPrismaClient(),
) {
  return client.adminUser.findUnique({
    where: {
      email: normalizeEmail(email),
    },
    select: adminAuthSelect,
  });
}

export async function findAdminUserById(
  id: string,
  client = getPrismaClient(),
) {
  return client.adminUser.findUnique({
    where: {
      id,
    },
    select: adminAuthSelect,
  });
}

export async function findActiveAdminUserById(
  id: string,
  client = getPrismaClient(),
) {
  return client.adminUser.findFirst({
    where: {
      id,
      isActive: true,
    },
    select: adminAuthSelect,
  });
}
