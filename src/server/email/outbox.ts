import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { openJsonPayload } from "@/server/crypto/envelope";
import { getPrismaClient } from "@/server/db/client";
import {
  getEmailDeliveryEnv,
  getServerEnv,
  type ServerEnv,
} from "@/server/config/env";
import {
  emailOutboxPayloadSchema,
  type EmailOutboxPayload,
} from "@/server/email/outbox-payload";
import {
  EmailTemplateError,
  renderOutboxEmail,
} from "@/server/email/templates";
import { getEmailTransporter } from "@/server/email/transporter";

const MAX_ATTEMPTS = 5;
const STALE_CLAIM_AFTER_MS = 10 * 60 * 1000;
export interface EmailTransport {
  sendMail(message: {
    to: string;
    from: string;
    subject: string;
    text: string;
    html: string;
    messageId: string;
    headers: Record<string, string>;
  }): Promise<unknown>;
  close?: () => void | Promise<void>;
}

export type EmailOutboxLog = (event: {
  event: "email_outbox_delivery";
  workerId: string;
  outboxId: string;
  templateKey: string;
  attempt: number;
  outcome: "sent" | "retried" | "dead_letter";
  failureCode?: string;
}) => void;
export interface ClaimedEmailOutbox {
  id: string;
  templateKey: string;
  payloadCiphertext: Uint8Array<ArrayBuffer>;
  encryptionVersion: number;
  encryptionKeyId: string;
  attempts: number;
  claimedBy: string;
}
export type DeliveryFailureKind = "retryable" | "terminal";
export interface DeliveryFailure {
  kind: DeliveryFailureKind;
  code: string;
}
export type ProcessEmailOutboxOutcome =
  "sent" | "retried" | "dead_letter" | "idle";

export async function recoverStaleEmailOutboxClaims(
  prisma: PrismaClient = getPrismaClient(),
  now = new Date(),
): Promise<number> {
  const result = await prisma.emailOutbox.updateMany({
    where: {
      status: "PROCESSING",
      claimedAt: { lt: new Date(now.getTime() - STALE_CLAIM_AFTER_MS) },
    },
    data: {
      status: "PENDING",
      claimedAt: null,
      claimedBy: null,
      availableAt: now,
    },
  });
  return result.count;
}
export async function claimNextEmailOutbox(
  workerId: string,
  prisma: PrismaClient = getPrismaClient(),
  now = new Date(),
): Promise<ClaimedEmailOutbox | null> {
  const rows = await prisma.$queryRaw<
    Array<{
      id: string;
      templateKey: string;
      payloadCiphertext: Buffer | null;
      encryptionVersion: number;
      encryptionKeyId: string;
      attempts: number;
      claimedBy: string;
    }>
  >`
 WITH candidate AS (SELECT "id" FROM "EmailOutbox" WHERE "status" = 'PENDING' AND "availableAt" <= ${now} ORDER BY "availableAt" ASC, "id" ASC FOR UPDATE SKIP LOCKED LIMIT 1)
 UPDATE "EmailOutbox" AS outbox SET "status" = 'PROCESSING', "claimedAt" = ${now}, "claimedBy" = ${workerId}, "attempts" = outbox."attempts" + 1, "updatedAt" = ${now} FROM candidate WHERE outbox."id" = candidate."id"
 RETURNING outbox."id", outbox."templateKey", outbox."payloadCiphertext", outbox."encryptionVersion", outbox."encryptionKeyId", outbox."attempts", outbox."claimedBy"`;
  const row = rows[0];
  return row
    ? {
        ...row,
        payloadCiphertext:
          row.payloadCiphertext! as unknown as Uint8Array<ArrayBuffer>,
      }
    : null;
}
export function classifyEmailDeliveryFailure(error: unknown): DeliveryFailure {
  if (error instanceof EmailTemplateError || error instanceof SyntaxError)
    return { kind: "terminal", code: "MALFORMED_PAYLOAD" };
  const candidate = error as {
    code?: unknown;
    responseCode?: unknown;
    message?: unknown;
  };
  const code =
    typeof candidate?.code === "string"
      ? candidate.code.toUpperCase()
      : "UNKNOWN";
  const responseCode =
    typeof candidate?.responseCode === "number" ? candidate.responseCode : null;
  const message =
    typeof candidate?.message === "string"
      ? candidate.message.toLowerCase()
      : "";
  if (
    (responseCode !== null && responseCode >= 400 && responseCode < 500) ||
    ["ETIMEDOUT", "ESOCKET", "ECONNECTION", "ECONNRESET", "EAI_AGAIN"].includes(
      code,
    ) ||
    message.includes("timeout") ||
    message.includes("throttl")
  )
    return {
      kind: "retryable",
      code: responseCode ? `SMTP_${responseCode}` : code,
    };
  if (
    ["EAUTH", "EENVELOPE", "EMESSAGE"].includes(code) ||
    (responseCode !== null && responseCode >= 500)
  )
    return {
      kind: "terminal",
      code: responseCode ? `SMTP_${responseCode}` : code,
    };
  return { kind: "retryable", code };
}
export function nextEmailOutboxRetryAt(
  attempts: number,
  now = new Date(),
): Date {
  return new Date(
    now.getTime() +
      Math.min(60_000 * 2 ** Math.max(0, attempts - 1), 60 * 60 * 1000),
  );
}
export async function processOneEmailOutbox(
  options: {
    workerId?: string;
    prisma?: PrismaClient;
    env?: ServerEnv;
    transporter?: EmailTransport;
    now?: Date;
    log?: EmailOutboxLog;
  } = {},
): Promise<ProcessEmailOutboxOutcome> {
  const prisma = options.prisma ?? getPrismaClient();
  const env = getEmailDeliveryEnv(options.env ?? getServerEnv());
  const now = options.now ?? new Date();
  const workerId = options.workerId ?? randomUUID();
  const claimed = await claimNextEmailOutbox(workerId, prisma, now);
  if (!claimed) return "idle";
  try {
    if (!claimed.payloadCiphertext)
      throw new EmailTemplateError("Missing outbox payload.");
    const payload = decryptOutboxPayload(claimed, env);
    const message = renderOutboxEmail(claimed.id, payload, env);
    await (options.transporter ?? getEmailTransporter()).sendMail(message);
    const markedSent = await prisma.$executeRaw`
      UPDATE "EmailOutbox"
      SET "status" = 'SENT'::"EmailOutboxStatus",
          "sentAt" = ${now},
          "lastError" = NULL,
          "payloadCiphertext" = NULL,
          "updatedAt" = ${now}
      WHERE "id" = ${claimed.id}
        AND "status" = 'PROCESSING'::"EmailOutboxStatus"
        AND "claimedBy" = ${workerId}
    `;
    if (markedSent !== 1)
      throw new Error("Outbox claim was lost before delivery completion.");
    options.log?.({
      event: "email_outbox_delivery",
      workerId,
      outboxId: claimed.id,
      templateKey: claimed.templateKey,
      attempt: claimed.attempts,
      outcome: "sent",
    });
    return "sent";
  } catch (error) {
    const failure = classifyEmailDeliveryFailure(error);
    const deadLetter =
      failure.kind === "terminal" || claimed.attempts >= MAX_ATTEMPTS;
    await prisma.emailOutbox.updateMany({
      where: { id: claimed.id, status: "PROCESSING", claimedBy: workerId },
      data: deadLetter
        ? {
            status: "DEAD_LETTER",
            claimedAt: null,
            claimedBy: null,
            lastError: failure.code,
          }
        : {
            status: "PENDING",
            claimedAt: null,
            claimedBy: null,
            availableAt: nextEmailOutboxRetryAt(claimed.attempts, now),
            lastError: failure.code,
          },
    });
    const outcome = deadLetter ? "dead_letter" : "retried";
    options.log?.({
      event: "email_outbox_delivery",
      workerId,
      outboxId: claimed.id,
      templateKey: claimed.templateKey,
      attempt: claimed.attempts,
      outcome,
      failureCode: failure.code,
    });
    return outcome;
  }
}
export async function processAvailableEmailOutbox(
  options: {
    workerId?: string;
    prisma?: PrismaClient;
    env?: ServerEnv;
    transporter?: EmailTransport;
    now?: Date;
    maxMessages?: number;
    log?: EmailOutboxLog;
  } = {},
): Promise<{
  recovered: number;
  sent: number;
  retried: number;
  deadLettered: number;
}> {
  const prisma = options.prisma ?? getPrismaClient();
  const now = options.now ?? new Date();
  const workerId = options.workerId ?? randomUUID();
  const recovered = await recoverStaleEmailOutboxClaims(prisma, now);
  const result = { recovered, sent: 0, retried: 0, deadLettered: 0 };
  for (let count = 0; count < (options.maxMessages ?? 25); count += 1) {
    const outcome = await processOneEmailOutbox({
      ...options,
      prisma,
      now,
      workerId,
    });
    if (outcome === "idle") break;
    if (outcome === "sent") result.sent += 1;
    if (outcome === "retried") result.retried += 1;
    if (outcome === "dead_letter") result.deadLettered += 1;
  }
  return result;
}
function decryptOutboxPayload(
  claimed: ClaimedEmailOutbox,
  env: ServerEnv,
): EmailOutboxPayload {
  try {
    const payload = emailOutboxPayloadSchema.parse(
      openJsonPayload<unknown>(
        {
          ciphertext: claimed.payloadCiphertext!,
          version: claimed.encryptionVersion,
          keyId: claimed.encryptionKeyId,
        },
        {
          keyHex: env.APPLICANT_ENCRYPTION_KEY_HEX,
          keyId: env.APPLICANT_ENCRYPTION_KEY_ID,
          version: 1,
        },
      ),
    );
    if (payload.kind !== claimed.templateKey)
      throw new EmailTemplateError(
        "Outbox template key does not match payload.",
      );
    return payload;
  } catch {
    throw new EmailTemplateError("Malformed outbox payload.");
  }
}
export const emailOutboxPolicy = { MAX_ATTEMPTS, STALE_CLAIM_AFTER_MS };
