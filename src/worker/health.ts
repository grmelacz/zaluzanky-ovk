import type { PrismaClient } from "@/generated/prisma/client";
import { getPrismaClient } from "@/server/db/client";

type WorkerHealthPrisma = Pick<
  PrismaClient,
  "$disconnect" | "$queryRawUnsafe"
>;

export async function checkWorkerDatabaseHealth(
  prisma: WorkerHealthPrisma = getPrismaClient(),
): Promise<boolean> {
  try {
    await prisma.$queryRawUnsafe("SELECT 1");
    return true;
  } catch {
    return false;
  } finally {
    await prisma.$disconnect();
  }
}
