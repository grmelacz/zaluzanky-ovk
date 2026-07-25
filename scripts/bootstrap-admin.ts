import "dotenv/config";

import { normalizeEmail } from "../src/lib/normalization/email";
import { hashPassword } from "../src/server/auth/password";
import { bootstrapDatabase } from "../src/server/bootstrap/bootstrap";
import { getPrismaClient } from "../src/server/db/client";
import { ADMIN_PASSWORD_MIN_LENGTH } from "../src/lib/validation/admin-auth";

function readFlag(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);

  if (index === -1) {
    return undefined;
  }

  return process.argv[index + 1];
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

async function main() {
  const email = normalizeEmail(readFlag("--email") ?? "");
  const password = readFlag("--password") ?? "";

  if (!email || !password) {
    throw new Error("Use --email and --password.");
  }

  if (password.length < ADMIN_PASSWORD_MIN_LENGTH) {
    throw new Error(
      `Use --password with at least ${ADMIN_PASSWORD_MIN_LENGTH} characters.`,
    );
  }

  const prisma = getPrismaClient();
  const bootstrapResult = await bootstrapDatabase(prisma, {
    includeLocalFixtures: hasFlag("--fixtures"),
  });
  const passwordHash = await hashPassword(password);
  const admin = await prisma.adminUser.upsert({
    where: {
      email,
    },
    update: {
      passwordHash,
      isActive: true,
    },
    create: {
      email,
      passwordHash,
      role: "ADMIN",
      isActive: true,
    },
    select: {
      id: true,
      email: true,
    },
  });

  console.info(
    `Bootstrap ready: election=${bootstrapResult.electionId} districts=${bootstrapResult.districtCount} precincts=${bootstrapResult.precinctCount}`,
  );
  console.info(`Admin ready: ${admin.email} (${admin.id})`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await getPrismaClient().$disconnect();
  });
