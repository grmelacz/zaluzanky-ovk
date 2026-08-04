import "dotenv/config";

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY,
  sealEmailOutboxPayload,
  PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
} from "@/server/email/outbox-payload";
import {
  claimNextEmailOutbox,
  processAvailableEmailOutbox,
  processOneEmailOutbox,
} from "@/server/email/outbox";
import { requeueDeadLetterOutbox } from "@/server/email/operations";
import { getPrismaClient } from "@/server/db/client";
import type { ServerEnv } from "@/server/config/env";

const prisma = getPrismaClient();
const env = {
  NODE_ENV: "test",
  DATABASE_URL:
    process.env.DATABASE_URL ?? "postgresql://ovk:ovk@127.0.0.1:5433/ovk_2026",
  AUTH_SECRET: "0123456789abcdef0123456789abcdef",
  OVK_BASE_URL: "https://dev.example.org",
  APPLICANT_LOOKUP_HMAC_KEY: "phase6-outbox-lookup-secret-with-enough-length",
  APPLICANT_ENCRYPTION_KEY_HEX:
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  APPLICANT_ENCRYPTION_KEY_ID: "phase6-outbox-k1",
  RECAPTCHA_SITE_KEY: "test-site-key",
  RECAPTCHA_API_KEY: "test-api-key",
  RECAPTCHA_EXPECTED_ACTION: "public_registration_submit",
  RECAPTCHA_MIN_SCORE: 0.5,
  RECAPTCHA_TEST_OVERRIDE_ENABLED: true,
  RECAPTCHA_TEST_OVERRIDE_SECRET: "test-override-secret",
  MAPY_API_KEY: "test-mapy-key",
  OCI_EMAIL_REGION: "eu-stockholm-1",
  OCI_EMAIL_SMTP_HOST: "smtp.example.test",
  OCI_EMAIL_SMTP_PORT: 587,
  OCI_EMAIL_SMTP_USERNAME: "smtp-user",
  OCI_EMAIL_SMTP_PASSWORD: "smtp-password",
  OCI_EMAIL_FROM: "ovk-dev@z-l.cz",
  OCI_EMAIL_ADMIN_RECIPIENT: "admin@example.com",
} as const satisfies ServerEnv;

vi.mock("@/server/config/env", () => ({
  getServerEnv: () => ({
    DATABASE_URL:
      process.env.DATABASE_URL ??
      "postgresql://ovk:ovk@127.0.0.1:5433/ovk_2026",
  }),
  getEmailDeliveryEnv: <T>(value: T) => value,
}));

function confirmationPayload() {
  return {
    kind: PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
    applicationId: "cmc0ffeed0000000000000001",
    election: {
      id: "cmc0ffeed0000000000000002",
      name: "Volby",
      year: 2026,
      slug: "volby",
    },
    applicant: {
      firstName: "Eva",
      lastName: "Nováková",
      email: "eva@example.com",
    },
    precinct: {
      id: "cmc0ffeed0000000000000003",
      precinctNumber: "1",
      pollingPlace: {
        id: "cmc0ffeed0000000000000004",
        name: "ZŠ",
        address: "Park 1",
      },
    },
  } as const;
}

async function enqueue(now = new Date("2026-07-30T12:00:00Z")) {
  const envelope = sealEmailOutboxPayload(confirmationPayload(), {
    keyHex: env.APPLICANT_ENCRYPTION_KEY_HEX,
    keyId: env.APPLICANT_ENCRYPTION_KEY_ID,
    version: 1,
  });
  return prisma.emailOutbox.create({
    data: {
      templateKey: PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
      payloadCiphertext: envelope.ciphertext,
      encryptionVersion: envelope.version,
      encryptionKeyId: envelope.keyId,
      availableAt: now,
    },
  });
}

beforeEach(async () => {
  await prisma.auditLog.deleteMany({ where: { entityType: "EmailOutbox" } });
  await prisma.emailOutbox.deleteMany({ where: { applicationId: null } });
});

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { entityType: "EmailOutbox" } });
  await prisma.emailOutbox.deleteMany({ where: { applicationId: null } });
  await prisma.$disconnect();
});

describe("email outbox worker", () => {
  it("claims rows with SKIP LOCKED semantics so concurrent workers receive different rows", async () => {
    const now = new Date("2026-07-30T12:00:00Z");
    await enqueue(now);
    await enqueue(now);
    const [first, second] = await Promise.all([
      claimNextEmailOutbox("worker-a", prisma, now),
      claimNextEmailOutbox("worker-b", prisma, now),
    ]);
    expect(first?.id).toBeTruthy();
    expect(second?.id).toBeTruthy();
    expect(first?.id).not.toBe(second?.id);
  });

  it("sends, retries a transient SMTP failure with backoff, and dead-letters malformed payloads", async () => {
    const now = new Date("2026-07-30T12:00:00Z");
    const sent = await enqueue(now);
    const transport = { sendMail: vi.fn().mockResolvedValue(undefined) };
    const log = vi.fn();
    expect(
      await processOneEmailOutbox({
        prisma,
        env,
        transporter: transport,
        workerId: "sender",
        now,
        log,
      }),
    ).toBe("sent");
    expect(
      (await prisma.emailOutbox.findUnique({ where: { id: sent.id } }))?.status,
    ).toBe("SENT");
    expect(transport.sendMail).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith({
      event: "email_outbox_delivery",
      workerId: "sender",
      outboxId: sent.id,
      templateKey: PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
      attempt: 1,
      outcome: "sent",
    });

    const retry = await enqueue(now);
    const transientTransport = {
      sendMail: vi.fn().mockRejectedValue({ code: "ETIMEDOUT" }),
    };
    expect(
      await processOneEmailOutbox({
        prisma,
        env,
        transporter: transientTransport,
        workerId: "retry",
        now,
      }),
    ).toBe("retried");
    const retried = await prisma.emailOutbox.findUnique({
      where: { id: retry.id },
    });
    expect(retried).toMatchObject({
      status: "PENDING",
      attempts: 1,
      lastError: "ETIMEDOUT",
    });
    expect(retried?.availableAt).toEqual(new Date(now.getTime() + 60_000));
    expect(
      await processOneEmailOutbox({
        prisma,
        env,
        transporter: transport,
        workerId: "retry",
        now: retried!.availableAt,
      }),
    ).toBe("sent");

    const malformed = await prisma.emailOutbox.create({
      data: {
        templateKey: PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
        payloadCiphertext: Buffer.from("not-an-envelope"),
        encryptionVersion: 1,
        encryptionKeyId: env.APPLICANT_ENCRYPTION_KEY_ID,
        availableAt: now,
      },
    });
    const callsBeforeMalformedPayload = transport.sendMail.mock.calls.length;
    expect(
      await processOneEmailOutbox({
        prisma,
        env,
        transporter: transport,
        workerId: "malformed",
        now,
      }),
    ).toBe("dead_letter");
    expect(transport.sendMail).toHaveBeenCalledTimes(callsBeforeMalformedPayload);
    expect(
      (await prisma.emailOutbox.findUnique({ where: { id: malformed.id } }))
        ?.status,
    ).toBe("DEAD_LETTER");
  });

  it("recovers stale claims and stops retrying after the bounded attempt limit", async () => {
    const now = new Date("2026-07-30T12:00:00Z");
    const stale = await enqueue(now);
    await prisma.emailOutbox.update({
      where: { id: stale.id },
      data: {
        status: "PROCESSING",
        claimedAt: new Date(now.getTime() - 11 * 60_000),
        claimedBy: "dead-worker",
      },
    });
    const transport = { sendMail: vi.fn().mockResolvedValue(undefined) };
    const result = await processAvailableEmailOutbox({
      prisma,
      env,
      transporter: transport,
      workerId: "recovery",
      now,
    });
    expect(result).toMatchObject({ recovered: 1, sent: 1 });

    const exhausted = await enqueue(now);
    await prisma.emailOutbox.update({
      where: { id: exhausted.id },
      data: { attempts: 4 },
    });
    const failingTransport = {
      sendMail: vi.fn().mockRejectedValue({ code: "ETIMEDOUT" }),
    };
    expect(
      await processOneEmailOutbox({
        prisma,
        env,
        transporter: failingTransport,
        workerId: "exhausted",
        now,
      }),
    ).toBe("dead_letter");
    expect(
      await prisma.emailOutbox.findUnique({ where: { id: exhausted.id } }),
    ).toMatchObject({ status: "DEAD_LETTER", attempts: 5 });
  });

  it.each([
    ["throttling", { message: "SMTP throttled" }, "retried", "UNKNOWN"],
    ["SMTP 429", { responseCode: 429 }, "retried", "SMTP_429"],
    ["authentication", { code: "EAUTH" }, "dead_letter", "EAUTH"],
    ["invalid sender", { code: "EENVELOPE" }, "dead_letter", "EENVELOPE"],
    ["recipient rejection", { responseCode: 550 }, "dead_letter", "SMTP_550"],
  ])(
    "processes %s through a fake transporter without exposing recipient data",
    async (_name, error, outcome, failureCode) => {
      const now = new Date("2026-07-30T12:00:00Z");
      const row = await enqueue(now);
      const transport = { sendMail: vi.fn().mockRejectedValue(error) };

      await expect(
        processOneEmailOutbox({
          prisma,
          env,
          transporter: transport,
          workerId: "failure-classification",
          now,
        }),
      ).resolves.toBe(outcome);
      await expect(prisma.emailOutbox.findUnique({ where: { id: row.id } })).resolves.toMatchObject({
        status: outcome === "retried" ? "PENDING" : "DEAD_LETTER",
        lastError: failureCode,
      });
    },
  );

  it("never reclaims sent or dead-letter rows and rejects payload/template mismatches before SMTP", async () => {
    const now = new Date("2026-07-30T12:00:00Z");
    const sent = await enqueue(now);
    const deadLetter = await enqueue(now);
    await prisma.emailOutbox.updateMany({
      where: { id: { in: [sent.id, deadLetter.id] } },
      data: { status: "SENT", sentAt: now },
    });
    await prisma.emailOutbox.update({
      where: { id: deadLetter.id },
      data: { status: "DEAD_LETTER", sentAt: null },
    });
    expect(await claimNextEmailOutbox("not-a-reclaimer", prisma, now)).toBeNull();

    const envelope = sealEmailOutboxPayload(confirmationPayload(), {
      keyHex: env.APPLICANT_ENCRYPTION_KEY_HEX,
      keyId: env.APPLICANT_ENCRYPTION_KEY_ID,
      version: 1,
    });
    const mismatched = await prisma.emailOutbox.create({
      data: {
        templateKey: ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY,
        payloadCiphertext: envelope.ciphertext,
        encryptionVersion: envelope.version,
        encryptionKeyId: envelope.keyId,
        availableAt: now,
      },
    });
    const transport = { sendMail: vi.fn().mockResolvedValue(undefined) };
    await expect(
      processOneEmailOutbox({
        prisma,
        env,
        transporter: transport,
        workerId: "mismatch",
        now,
      }),
    ).resolves.toBe("dead_letter");
    expect(transport.sendMail).not.toHaveBeenCalled();
    await expect(prisma.emailOutbox.findUnique({ where: { id: mismatched.id } })).resolves.toMatchObject({
      status: "DEAD_LETTER",
      lastError: "MALFORMED_PAYLOAD",
    });
  });

  it("requeues exactly one dead letter and records only metadata audit history", async () => {
    const now = new Date("2026-07-30T12:00:00Z");
    const row = await enqueue(now);
    await prisma.emailOutbox.update({
      where: { id: row.id },
      data: {
        status: "DEAD_LETTER",
        attempts: 5,
        claimedAt: now,
        claimedBy: "failed-worker",
        sentAt: now,
        lastError: "SMTP_550",
      },
    });
    expect(await requeueDeadLetterOutbox(row.id, prisma, now)).toBe(true);
    await expect(prisma.emailOutbox.findUnique({ where: { id: row.id } })).resolves.toMatchObject({
      status: "PENDING",
      availableAt: now,
      attempts: 0,
      claimedAt: null,
      claimedBy: null,
      sentAt: null,
      lastError: null,
    });
    await expect(
      prisma.auditLog.findFirst({
        where: { entityType: "EmailOutbox", entityId: row.id },
      }),
    ).resolves.toMatchObject({
      actorType: "SYSTEM",
      action: "email_outbox_dead_letter_requeued",
      payloadJson: {
        priorStatus: "DEAD_LETTER",
        priorAttempts: 5,
        priorFailureCode: "SMTP_550",
      },
    });
    expect(await requeueDeadLetterOutbox(row.id, prisma, now)).toBe(false);
    expect(await requeueDeadLetterOutbox("cmmissing0000000000000000", prisma, now)).toBe(false);
    expect(
      await prisma.auditLog.count({ where: { entityType: "EmailOutbox" } }),
    ).toBe(1);
  });
});
