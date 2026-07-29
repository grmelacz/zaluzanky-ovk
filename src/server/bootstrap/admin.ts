import type { PrismaClient } from "@/generated/prisma/client";
import { bootstrapAdminUser } from "@/server/admin/users";
import { getPrismaClient } from "@/server/db/client";

export interface BootstrapAdminOptions {
  prisma?: PrismaClient;
  email: string;
  password: string;
}

export async function bootstrapAdmin(options: BootstrapAdminOptions) {
  const prisma = options.prisma ?? getPrismaClient();

  return bootstrapAdminUser({
    prisma,
    email: options.email,
    password: options.password,
  });
}

export { bootstrapAdminUser };
