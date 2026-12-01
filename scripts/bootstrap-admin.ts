import "dotenv/config";
import { readFileSync } from "node:fs";

import { bootstrapDatabase } from "../src/server/bootstrap/bootstrap";
import { bootstrapAdmin } from "../src/server/bootstrap/admin";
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
  const email = readFlag("--email") ?? "";
  const password = hasFlag("--password-stdin")
    ? readFileSync(0, "utf8").replace(/\r?\n$/u, "")
    : (readFlag("--password") ?? "");

  if (!email || !password) {
    throw new Error("Use --email and --password-stdin (or --password).");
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
  const admin = await bootstrapAdmin({
    prisma,
    email,
    password,
  });

  console.info(
    `Bootstrap ready: election=${bootstrapResult.electionId} pollingPlaces=${bootstrapResult.pollingPlaceCount} precincts=${bootstrapResult.precinctCount}`,
  );
  console.info(`Admin ready: id=${admin.id}`);
}

main()
  .catch((error) => {
    console.error("bootstrap_admin_failed");
    process.exitCode = 1;
  })
  .finally(async () => {
    await getPrismaClient().$disconnect();
  });
