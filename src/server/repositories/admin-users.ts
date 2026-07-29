import { normalizeEmail } from "@/lib/normalization/email";
import { getPrismaClient } from "@/server/db/client";

export async function findAdminUserByEmail(
  email: string,
  client = getPrismaClient(),
) {
  return client.adminUser.findUnique({
    where: {
      email: normalizeEmail(email),
    },
    select: {
      id: true,
      email: true,
      passwordHash: true,
      role: true,
      isActive: true,
    },
  });
}
