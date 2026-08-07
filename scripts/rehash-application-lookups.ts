import "dotenv/config";
import { getPrismaClient } from "@/server/db/client";
import { getServerEnv } from "@/server/config/env";
import { rehashApplicationLookups } from "@/server/crypto/lookup-rehash";

async function main() {
  const prisma = getPrismaClient();
  try {
    const result = await rehashApplicationLookups(
      prisma,
      getServerEnv(),
      process.env.OVK_LOOKUP_REHASH_APPLY === "true",
    );
    console.info(JSON.stringify({ event: "application_lookup_rehash", ...result }));
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch(() => {
  console.error(JSON.stringify({ event: "application_lookup_rehash", outcome: "failed" }));
  process.exitCode = 1;
});
