import "dotenv/config";

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createLookupV2Hash } from "@/server/crypto/lookup-hash";
import {
  getAdminApplicationDetail,
  getAdminApplicationStats,
  listAdminApplications,
  releaseAdminApplication,
} from "@/server/admin/applications";
import { searchAdminApplications } from "@/server/admin/application-search";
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
  REGISTRATION_DEADLINE: new Date("2030-01-01T00:00:00.000Z"),
  APPLICANT_LOOKUP_HMAC_KEY: "phase6-admin-lookup-secret-with-enough-length",
  APPLICANT_LOOKUP_HASH_VERSION: 2,
  APPLICANT_ENCRYPTION_KEY_ID: "phase6-admin-k1",
  APPLICANT_ENCRYPTION_PUBLIC_JWK_B64URL:
    "eyJjcnYiOiJYMjU1MTkiLCJ4IjoiNGFWZXFGWkFXRi16b2d6YlFBWXk2U3ZqMmp1dXBCbEd6Mlo3WFR2bmxuSSIsImt0eSI6Ik9LUCJ9",
  RECAPTCHA_SITE_KEY: "test-site-key",
  RECAPTCHA_API_KEY: "test-api-key",
  RECAPTCHA_MIN_SCORE: 0.5,
  MAPY_API_KEY: "test-mapy-key",
  GMAIL_SMTP_HOST: "smtp.gmail.com",
  GMAIL_SMTP_PORT: 587,
  GMAIL_SMTP_USERNAME: "sender@example.com",
  GMAIL_SMTP_APP_PASSWORD: "abcdefghijklmnop",
  GMAIL_EMAIL_FROM: "sender@example.com",
} as const satisfies ServerEnv;

vi.mock("@/server/config/env", () => ({
  getServerEnv: () => ({
    DATABASE_URL:
      process.env.DATABASE_URL ??
      "postgresql://ovk:ovk@127.0.0.1:5433/ovk_2026",
  }),
  getDatabaseUrl: () =>
    process.env.DATABASE_URL ?? "postgresql://ovk:ovk@127.0.0.1:5433/ovk_2026",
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
  return prisma.application.create({
    data: {
      electionId: options.electionId ?? electionId,
      precinctId: options.precinctId ?? precinctId,
      status,
      encryptedPayload: "test-jwe-fixture",
      encryptionVersion: 2,
      encryptionKeyId: env.APPLICANT_ENCRYPTION_KEY_ID,
      emailHash: createLookupV2Hash(
        "email",
        options.email,
        env.APPLICANT_LOOKUP_HMAC_KEY,
      ),
      phoneHash: createLookupV2Hash(
        "phone",
        options.phone,
        env.APPLICANT_LOOKUP_HMAC_KEY,
      ),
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
        sourcePayload: { voc: "26001" },
      },
    }),
    prisma.precinct.create({
      data: {
        electionId,
        pollingPlaceId,
        precinctNumber: "2",
        sourceDataset: "test",
        sourceFeatureId: "2",
        sourcePayload: { voc: "29001" },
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
  it("searches only the current election without decrypting applicant payloads", async () => {
    const currentApplication = await createApplication({
      email: "search@example.com",
      phone: "+420777444444",
      status: "RELEASED",
    });
    const otherPollingPlace = await prisma.pollingPlace.create({
      data: {
        electionId: otherElectionId,
        name: "Other",
        address: "Other 1",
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
        precinctNumber: "99",
        sourceDataset: "test",
        sourceFeatureId: "other-search",
      },
    });
    await createApplication({
      email: "search@example.com",
      phone: "+420777555555",
      electionId: otherElectionId,
      precinctId: otherPrecinct.id,
    });

    const lookup = await searchAdminApplications(
      { lookupValue: " SEARCH@EXAMPLE.COM " },
      { prisma, env },
    );
    expect(lookup).toMatchObject({ ok: true, message: null });
    expect(lookup.ok && lookup.items.map((item) => item.id)).toEqual([
      currentApplication.id,
    ]);
    expect(JSON.stringify(lookup)).not.toContain("test-jwe-fixture");

    const phoneLookup = await searchAdminApplications(
      { lookupValue: "+420 777 444 444" },
      { prisma, env },
    );
    expect(phoneLookup.ok && phoneLookup.items.map((item) => item.id)).toEqual([
      currentApplication.id,
    ]);

    const idTakesPrecedence = await searchAdminApplications(
      {
        applicationId: currentApplication.id,
        lookupValue: "not-the-applicant@example.com",
      },
      { prisma, env },
    );
    expect(idTakesPrecedence.ok && idTakesPrecedence.items).toHaveLength(1);

    for (let index = 0; index < 51; index += 1) {
      await createApplication({
        email: "many-results@example.com",
        phone: `+420776${String(index).padStart(6, "0")}`,
        precinctId: index % 2 === 0 ? precinctId : otherPrecinctId,
        status: "RELEASED",
      });
    }
    const limitedLookup = await searchAdminApplications(
      { lookupValue: "MANY-RESULTS@example.com" },
      { prisma, env },
    );
    expect(limitedLookup.ok && limitedLookup.items).toHaveLength(50);
    expect(
      limitedLookup.ok && limitedLookup.items[0]?.createdAt.getTime(),
    ).toBeGreaterThanOrEqual(
      limitedLookup.ok ? limitedLookup.items.at(-1)!.createdAt.getTime() : 0,
    );
  });

  it("lists metadata only and pages by opaque cursor", async () => {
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

    expect(
      (
        await listAdminApplications(
          { lookupValue: "shared@example.com" },
          { prisma, env },
        )
      ).lookupError,
    ).toBe("Neplatný filtr aplikací.");
    const municipalPartFiltered = await listAdminApplications(
      { municipalPartCode: "26" },
      { prisma, env },
    );
    expect(municipalPartFiltered.items).toHaveLength(1);
    expect(municipalPartFiltered.items[0]?.pollingPlace.municipalPart).toEqual({
      code: "26",
      name: "Brno-Vinohrady",
    });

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

  it("returns no applicant PII and records a metadata-only detail audit", async () => {
    const application = await createApplication({
      email: "detail@example.com",
      phone: "+420777444444",
    });
    const detail = await getAdminApplicationDetail(application.id, {
      prisma,
      env,
      actorAdminId,
    });
    expect(detail).toMatchObject({ id: application.id, status: "ACTIVE" });
    expect(JSON.stringify(detail)).not.toContain("detail@example.com");
    const audit = await prisma.auditLog.findFirst({
      where: {
        action: "admin_application_detail_viewed",
        entityId: application.id,
      },
    });
    expect(audit?.payloadJson).toEqual({ electionId });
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
    });
    const releasePayload = emailOutboxPayloadSchema.parse(
      releaseOutboxRows[0]!.payloadJson,
    );
    expect(releasePayload).toEqual({
      schemaVersion: 4,
      kind: ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY,
      applicationId: application.id,
      to: "phase6-app-admin@example.com",
      location: {
        municipalPartName: "Brno-Vinohrady",
        precinctNumber: "1",
        pollingPlaceName: "ZŠ",
        pollingPlaceAddress: "Park 1",
      },
    });
    expect(JSON.stringify(releasePayload)).not.toContain(
      "Vyřešeno po domluvě.",
    );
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
    await expect(
      prisma.application.findUnique({ where: { id: application.id } }),
    ).resolves.toMatchObject({
      status: "ACTIVE",
      releasedAt: null,
      releasedByAdminId: null,
      releaseReason: null,
    });
    await expect(
      prisma.auditLog.count({
        where: {
          action: "admin_application_released",
          entityId: application.id,
        },
      }),
    ).resolves.toBe(0);
    await expect(
      prisma.emailOutbox.count({ where: { applicationId: application.id } }),
    ).resolves.toBe(0);
  });
});
