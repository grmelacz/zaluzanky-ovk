import { getServerEnv } from "@/server/config/env";
import type { Prisma } from "@/generated/prisma/client";
import { getPrismaClient } from "@/server/db/client";
import { PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY } from "@/server/email/outbox-payload";
import { processOneEmailOutbox } from "@/server/email/outbox";
import { getEmailTransporter } from "@/server/email/transporter";
import {
  createGmailSmokePayload,
  getControlledSmokeRecipient,
} from "@/server/email/smoke";

async function main() {
  const recipient = getControlledSmokeRecipient({
    GMAIL_SMTP_SMOKE_ENABLED: process.env.GMAIL_SMTP_SMOKE_ENABLED,
    GMAIL_SMOKE_RECIPIENT: process.env.GMAIL_SMOKE_RECIPIENT,
  });
  const env = getServerEnv();
  const prisma = getPrismaClient();
  const transporter = getEmailTransporter();

  const dueRows = await prisma.emailOutbox.count({
    where: { status: "PENDING", availableAt: { lte: new Date() } },
  });
  if (dueRows > 0) {
    console.error(
      JSON.stringify({
        event: "gmail_smtp_smoke",
        outcome: "pending_outbox_not_empty",
      }),
    );
    process.exitCode = 1;
    return;
  }

  try {
    await (
      transporter as unknown as { verify: () => Promise<boolean> }
    ).verify();
  } catch {
    console.error(
      JSON.stringify({ event: "gmail_smtp_smoke", outcome: "verify_failed" }),
    );
    process.exitCode = 1;
    return;
  }

  const outbox = await prisma.emailOutbox.create({
    data: {
      templateKey: PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
      payloadJson: createGmailSmokePayload(
        recipient,
      ) as unknown as Prisma.InputJsonValue,
      availableAt: new Date(),
    },
  });
  const outcome = await processOneEmailOutbox({
    prisma,
    env,
    transporter,
    workerId: "gmail-smtp-smoke",
  });
  console.info(
    JSON.stringify({ event: "gmail_smtp_smoke", outcome, outboxId: outbox.id }),
  );
  if (outcome !== "sent") process.exitCode = 1;
}

void main()
  .catch(() => {
    console.error(
      JSON.stringify({ event: "gmail_smtp_smoke", outcome: "failed" }),
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await getPrismaClient().$disconnect();
  });
