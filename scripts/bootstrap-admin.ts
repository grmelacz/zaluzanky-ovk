import { normalizeEmail } from "../src/lib/normalization/email";
import { hashPassword } from "../src/server/auth/password";
import { getPrismaClient } from "../src/server/db/client";

function readFlag(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);

  if (index === -1) {
    return undefined;
  }

  return process.argv[index + 1];
}

async function main() {
  const prisma = getPrismaClient();
  const email = normalizeEmail(readFlag("--email") ?? "");
  const password = readFlag("--password") ?? "";

  if (!email || !password) {
    throw new Error("Use --email and --password.");
  }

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
