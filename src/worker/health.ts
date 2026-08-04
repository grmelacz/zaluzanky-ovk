import type { PrismaClient } from "@/generated/prisma/client";
import { getEmailDeliveryEnv, getServerEnv } from "@/server/config/env";
import { getPrismaClient } from "@/server/db/client";

type WorkerHealthPrisma = Pick<
  PrismaClient,
  "$disconnect" | "$queryRawUnsafe"
>;

export function validateWorkerRuntimeConfiguration(): void {
  getEmailDeliveryEnv(getServerEnv());
}

export async function checkWorkerDatabaseHealth(
  prisma: WorkerHealthPrisma = getPrismaClient(),
  validateRuntime: () => void = validateWorkerRuntimeConfiguration,
): Promise<boolean> {
  try {
    validateRuntime();
    await prisma.$queryRawUnsafe("SELECT 1");
    return true;
  } catch {
    return false;
  } finally {
    await prisma.$disconnect();
  }
}
