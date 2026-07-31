import "dotenv/config";

import { bootstrapDatabase } from "../src/server/bootstrap/bootstrap";
import { getPrismaClient } from "../src/server/db/client";

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

async function main() {
  const prisma = getPrismaClient();
  const result = await bootstrapDatabase(prisma, {
    includeLocalFixtures: hasFlag("--fixtures"),
  });

  console.info(
    `Bootstrap ready: election=${result.electionId} pollingPlaces=${result.pollingPlaceCount} precincts=${result.precinctCount}`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await getPrismaClient().$disconnect();
  });
