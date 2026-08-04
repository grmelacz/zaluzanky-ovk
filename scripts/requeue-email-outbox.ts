import "dotenv/config";
import { getPrismaClient } from "@/server/db/client";
import { requeueDeadLetterOutbox } from "@/server/email/operations";
import { parseDeadLetterRequeueId } from "@/server/email/requeue-command";

const outboxId = parseDeadLetterRequeueId(process.argv.slice(2));
if (!outboxId) {
  console.error("Usage: pnpm tsx scripts/requeue-email-outbox.ts <outbox-id>");
  process.exitCode = 2;
} else {
  const prisma = getPrismaClient();
  try {
    const requeued = await requeueDeadLetterOutbox(outboxId, prisma);
    if (!requeued) {
      console.error("Outbox row was not found or is not DEAD_LETTER.");
      process.exitCode = 1;
    } else console.info("Outbox row requeued.");
  } finally {
    await prisma.$disconnect();
  }
}
