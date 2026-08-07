import "dotenv/config";

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createLookupV2Hash } from "@/server/crypto/lookup-hash";
import { createLookupDigest } from "@/lib/crypto/lookup-digest";
import { sealApplicantPayload } from "@/server/crypto/applicant-payload";
import { openJsonPayload } from "@/server/crypto/envelope";
import {
  getAdminApplicationDetail,
  getAdminApplicationStats,
  listAdminApplications,
  releaseAdminApplication,
} from "@/server/admin/applications";
import { buildAdminApplicationsExport, createCsvExportStream } from "@/server/admin/exports";
import { getPrismaClient } from "@/server/db/client";
import type { ServerEnv } from "@/server/config/env";
import {
  ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY,
  emailOutboxPayloadSchema,
} from "@/server/email/outbox-payload";

const prisma = getPrismaClient();
const electionSlug = "phase6-admin-applications";
const otherElectionSlug = "phase6-admin-applications-other";
const env = {
  NODE_ENV: "test",
  DATABASE_URL:
    process.env.DATABASE_URL ?? "postgresql://ovk:ovk@127.0.0.1:5433/ovk_2026",
  AUTH_SECRET: "0123456789abcdef0123456789abcdef",
  OVK_BASE_URL: "https://dev.example.org",
  APPLICANT_LOOKUP_HMAC_KEY: "phase6-admin-lookup-secret-with-enough-length",
  APPLICANT_ENCRYPTION_KEY_HEX:
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  APPLICANT_ENCRYPTION_KEY_ID: "phase6-admin-k1",
  RECAPTCHA_SITE_KEY: "test-site-key",
  RECAPTCHA_API_KEY: "test-api-key",
  RECAPTCHA_EXPECTED_ACTION: "public_registration_submit",
  RECAPTCHA_MIN_SCORE: 0.5,
  RECAPTCHA_TEST_OVERRIDE_ENABLED: true,
  RECAPTCHA_TEST_OVERRIDE_SECRET: "test-override-secret",
  MAPY_API_KEY: "test-mapy-key",
  GMAIL_SMTP_HOST: "smtp.gmail.com",
  GMAIL_SMTP_PORT: 587,
  GMAIL_SMTP_USERNAME: "sender@example.com",
  GMAIL_SMTP_APP_PASSWORD: "abcdefghijklmnop",
  GMAIL_EMAIL_FROM: "sender@example.com",
  GMAIL_EMAIL_ADMIN_RECIPIENT: "admin@example.com",
} as const satisfies ServerEnv;

vi.mock("@/server/config/env", () => ({
  getServerEnv: () => ({
    DATABASE_URL:
      process.env.DATABASE_URL ??
      "postgresql://ovk:ovk@127.0.0.1:5433/ovk_2026",
  }),
}));

let electionId: string;
let otherElectionId: string;
let pollingPlaceId: string;
let precinctId: string;
let otherPrecinctId: string;
let actorAdminId: string;

async function cleanup() {
  await prisma.election.deleteMany({
    where: { slug: { in: [electionSlug, otherElectionSlug] } },
  });
  await prisma.adminUser.deleteMany({
    where: { email: "phase6-app-admin@example.com" },
  });
}

async function createApplication(options: {
  email: string;
  phone: string;
  precinctId?: string;
  electionId?: string;
  status?: "ACTIVE" | "RELEASED";
}) {
  const status = options.status ?? "ACTIVE";
  const payload = sealApplicantPayload(
    {
      firstName: "Eva",
      lastName: "Nováková",
      dateOfBirth: "2000-01-02",
      residenceAddress: "Park 1",
      phoneCountryCode: "+420",
      phoneNationalNumber: "777888999",
      phoneE164: options.phone,
      email: options.email,
      pollingPlaceId,
      precinctId: options.precinctId ?? precinctId,
      gdprConsent: true,
    },
    {
      keyHex: env.APPLICANT_ENCRYPTION_KEY_HEX,
      keyId: env.APPLICANT_ENCRYPTION_KEY_ID,
      version: 1,
    },
  );
  return prisma.application.create({
    data: {
      electionId: options.electionId ?? electionId,
      precinctId: options.precinctId ?? precinctId,
      status,
      encryptedPayload: payload.ciphertext,
      encryptionVersion: payload.version,
      encryptionKeyId: payload.keyId,
      emailHash: createLookupV2Hash("email", options.email, env.APPLICANT_LOOKUP_HMAC_KEY),
      phoneHash: createLookupV2Hash("phone", options.phone, env.APPLICANT_LOOKUP_HMAC_KEY),
      lookupHashVersion: 2,
      ...(status === "RELEASED"
        ? {
            releasedAt: new Date("2026-07-30T12:00:00Z"),
            releasedByAdminId: actorAdminId,
            releaseReason: "Testovací uvolnění",
          }
        : {}),
    },
  });
}

beforeEach(async () => {
  await cleanup();
  await prisma.election.updateMany({ data: { isDefault: false } });
  const election = await prisma.election.create({
    data: {
      slug: electionSlug,
      name: "Phase 6 admin",
      year: 2999,
      isDefault: true,
    },
  });
  const otherElection = await prisma.election.create({
    data: {
      slug: otherElectionSlug,
      name: "Other election",
      year: 2998,
      isDefault: false,
    },
  });
  electionId = election.id;
  otherElectionId = otherElection.id;
  const cityQuarterId = (
    await prisma.cityQuarter.create({
      data: { electionId, name: "Test", normalizedKey: "test" },
    })
  ).id;
  const pollingPlace = await prisma.pollingPlace.create({
    data: { electionId, name: "ZŠ", address: "Park 1", cityQuarterId },
  });
  pollingPlaceId = pollingPlace.id;
  const [precinct, otherPrecinct] = await Promise.all([
    prisma.precinct.create({
      data: {
        electionId,
        pollingPlaceId,
        precinctNumber: "1",
        sourceDataset: "test",
        sourceFeatureId: "1",
      },
    }),
    prisma.precinct.create({
      data: {
        electionId,
        pollingPlaceId,
        precinctNumber: "2",
        sourceDataset: "test",
        sourceFeatureId: "2",
      },
    }),
  ]);
  precinctId = precinct.id;
  otherPrecinctId = otherPrecinct.id;
  const actor = await prisma.adminUser.create({
    data: {
      email: "phase6-app-admin@example.com",
      passwordHash: "not-used",
      role: "ADMIN",
      isActive: true,
    },
  });
  actorAdminId = actor.id;
});

afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

describe("admin applications workflow", () => {
  it("lists metadata only, finds historical exact matches, isolates elections, and pages by opaque cursor", async () => {
    await createApplication({
      email: "shared@example.com",
      phone: "+420777111111",
      status: "RELEASED",
    });
    await createApplication({
      email: "shared@example.com",
      phone: "+420777222222",
      precinctId: otherPrecinctId,
    });
    const otherPollingPlace = await prisma.pollingPlace.create({
      data: {
        electionId: otherElectionId,
        name: "Other",
        address: "Other",
        cityQuarterId: (
          await prisma.cityQuarter.create({
            data: {
              electionId: otherElectionId,
              name: "Other",
              normalizedKey: "other",
            },
          })
        ).id,
      },
    });
    const otherPrecinct = await prisma.precinct.create({
      data: {
        electionId: otherElectionId,
        pollingPlaceId: otherPollingPlace.id,
        precinctNumber: "1",
        sourceDataset: "test",
        sourceFeatureId: "other",
      },
    });
    await createApplication({
      email: "shared@example.com",
      phone: "+420777333333",
      precinctId: otherPrecinct.id,
      electionId: otherElectionId,
    });

    const lookup = await listAdminApplications(
      { lookupKind: "email", lookupDigest: await createLookupDigest("email", "shared@example.com") },
      { prisma, env },
    );
    expect(lookup.items).toHaveLength(2);
    expect(lookup.items.map((item) => item.status).sort()).toEqual([
      "ACTIVE",
      "RELEASED",
    ]);
    expect(JSON.stringify(lookup.items)).not.toContain("shared@example.com");

    await prisma.application.deleteMany({ where: { electionId } });
    for (let index = 0; index < 26; index += 1) {
      await createApplication({
        email: `page-${index}@example.com`,
        phone: `+420777${String(index).padStart(6, "0")}`,
        precinctId: index % 2 === 0 ? precinctId : otherPrecinctId,
        status: "RELEASED",
      });
    }
    const firstPage = await listAdminApplications({}, { prisma, env });
    expect(firstPage.items).toHaveLength(25);
    expect(firstPage.nextCursor).toEqual(expect.any(String));
    const secondPage = await listAdminApplications(
      { cursor: firstPage.nextCursor },
      { prisma, env },
    );
    expect(secondPage.items).toHaveLength(1);
  });

  it("decrypts only the requested current-election detail and records a metadata-only audit", async () => {
    const application = await createApplication({
      email: "detail@example.com",
      phone: "+420777444444",
    });
    const detail = await getAdminApplicationDetail(application.id, {
      prisma,
      env,
      actorAdminId,
    });
    expect(detail?.applicant.email).toBe("detail@example.com");
    const audit = await prisma.auditLog.findFirst({
      where: {
        action: "admin_application_detail_viewed",
        entityId: application.id,
      },
    });
    expect(audit?.payloadJson).toEqual({ electionId });

    await prisma.application.update({
      where: { id: application.id },
      data: { encryptionKeyId: "unknown-key" },
    });
    expect(
      await getAdminApplicationDetail(application.id, {
        prisma,
        env,
        actorAdminId,
      }),
    ).toBeNull();
  });

  it("releases exactly once with audit history and immediately frees the precinct", async () => {
    const application = await createApplication({
      email: "release@example.com",
      phone: "+420777555555",
    });
    const results = await Promise.all([
      releaseAdminApplication(
        {
          applicationId: application.id,
          releaseReason: "Vyřešeno po domluvě.",
        },
        { prisma, actorAdminId, env },
      ),
      releaseAdminApplication(
        { applicationId: application.id, releaseReason: "Druhý pokus." },
        { prisma, actorAdminId, env },
      ),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    const releaseOutboxRows = await prisma.emailOutbox.findMany({
      where: { applicationId: application.id },
    });
    expect(releaseOutboxRows).toHaveLength(1);
    expect(releaseOutboxRows[0]).toMatchObject({
      templateKey: ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY,
      status: "PENDING",
      encryptionKeyId: env.APPLICANT_ENCRYPTION_KEY_ID,
    });
    const releasePayload = emailOutboxPayloadSchema.parse(
      openJsonPayload<unknown>(
        {
          ciphertext: releaseOutboxRows[0]!.payloadCiphertext,
          version: releaseOutboxRows[0]!.encryptionVersion,
          keyId: releaseOutboxRows[0]!.encryptionKeyId,
        },
        {
          keyHex: env.APPLICANT_ENCRYPTION_KEY_HEX,
          keyId: env.APPLICANT_ENCRYPTION_KEY_ID,
          version: 1,
        },
      ),
    );
    expect(releasePayload).toEqual({
      kind: ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY,
      applicationId: application.id,
      electionId,
      precinctId,
      releasedAt: expect.any(String),
      releasedByAdminId: actorAdminId,
    });
    expect(JSON.stringify(releasePayload)).not.toContain("Vyřešeno po domluvě.");
    expect(JSON.stringify(releasePayload)).not.toContain("release@example.com");
    expect(
      await prisma.auditLog.count({
        where: {
          action: "admin_application_released",
          entityId: application.id,
        },
      }),
    ).toBe(1);
    const released = await prisma.application.findUnique({
      where: { id: application.id },
    });
    expect(released).toMatchObject({
      status: "RELEASED",
      releasedByAdminId: actorAdminId,
    });

    await expect(
      createApplication({
        email: "replacement@example.com",
        phone: "+420777666666",
      }),
    ).resolves.toMatchObject({ status: "ACTIVE" });
    const stats = await getAdminApplicationStats(prisma);
    expect(stats.occupiedPrecincts).toBe(1);
    expect(stats.freePrecincts).toBe(1);

    expect(
      await releaseAdminApplication(
        { applicationId: application.id, releaseReason: "Neplatí." },
        { prisma, actorAdminId: "cmnotarealadmin000000000000" },
      ),
    ).toMatchObject({ ok: false, reason: "unauthorized" });
  });

  it("rolls back the lifecycle and audit record if release notification enqueueing fails", async () => {
    const application = await createApplication({
      email: "release-rollback@example.com",
      phone: "+420777123456",
      precinctId: otherPrecinctId,
    });
    await prisma.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION phase8_fail_release_outbox_insert()
      RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'phase8 forced outbox failure';
      END;
      $$ LANGUAGE plpgsql;
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TRIGGER phase8_fail_release_outbox_insert
      BEFORE INSERT ON "EmailOutbox"
      FOR EACH ROW EXECUTE FUNCTION phase8_fail_release_outbox_insert();
    `);
    try {
      await expect(
        releaseAdminApplication(
          {
            applicationId: application.id,
            releaseReason: "Tento důvod nesmí být mimo Application.",
          },
          { prisma, actorAdminId, env },
        ),
      ).rejects.toThrow("phase8 forced outbox failure");
    } finally {
      await prisma.$executeRawUnsafe(
        'DROP TRIGGER IF EXISTS phase8_fail_release_outbox_insert ON "EmailOutbox";',
      );
      await prisma.$executeRawUnsafe(
        "DROP FUNCTION IF EXISTS phase8_fail_release_outbox_insert();",
      );
    }
    await expect(prisma.application.findUnique({ where: { id: application.id } })).resolves.toMatchObject({
      status: "ACTIVE",
      releasedAt: null,
      releasedByAdminId: null,
      releaseReason: null,
    });
    await expect(
      prisma.auditLog.count({
        where: { action: "admin_application_released", entityId: application.id },
      }),
    ).resolves.toBe(0);
    await expect(
      prisma.emailOutbox.count({ where: { applicationId: application.id } }),
    ).resolves.toBe(0);
  });

  it("exports complete decrypted records from only the default election and omits persistence secrets", async () => {
    const active = await createApplication({
      email: "export-active@example.com",
      phone: "+420777121212",
    });
    const released = await createApplication({
      email: "export-released@example.com",
      phone: "+420777131313",
      precinctId: otherPrecinctId,
      status: "RELEASED",
    });
    const result = await buildAdminApplicationsExport({ format: "csv" }, { prisma, env });
    expect(result.records).toHaveLength(1);
    const csv = await new Response(createCsvExportStream(result.records, result.env)).text();
    expect(csv).toContain("export-active@example.com");
    expect(csv).toContain(active.id);
    expect(JSON.stringify(result.records)).not.toContain("emailHash");
    expect(JSON.stringify(result.records)).toContain("encryptedPayload");

    const all = await buildAdminApplicationsExport({ format: "xlsx", status: "ALL" }, { prisma, env });
    expect(all.records).toHaveLength(2);
    expect(all.records.map((record) => record.id)).toContain(released.id);

    const cityQuarterId = (await prisma.pollingPlace.findUniqueOrThrow({
      where: { id: pollingPlaceId },
      select: { cityQuarterId: true },
    })).cityQuarterId;
    const filtered = await buildAdminApplicationsExport(
      {
        format: "csv",
        status: "ACTIVE",
        cityQuarterId,
        pollingPlaceId,
        lookupKind: "email",
        lookupDigest: await createLookupDigest("email", "export-active@example.com"),
      },
      { prisma, env },
    );
    expect(filtered.records).toHaveLength(1);
    expect(filtered.records[0]?.id).toBe(active.id);
    await expect(
      buildAdminApplicationsExport(
        { format: "csv", cityQuarterId: "not-a-current-election-quarter" },
        { prisma, env },
      ),
    ).rejects.toThrow("Neplatný filtr exportu.");
  });
});
