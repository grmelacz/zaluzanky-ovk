import "dotenv/config";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  runBrnoPrecinctImport,
  type BrnoImportResult,
} from "@/server/imports/brno-precinct-import";
import { getPrismaClient } from "@/server/db/client";
import type { BrnoSourcePrecinct } from "@/server/imports/arcgis/brno-precincts";

const prisma = getPrismaClient();
const electionSlug = "phase7-import";
const adminEmail = "phase7-import-admin@example.com";
let electionId: string;
let adminId: string;
const snapshot = (address = "Křenová 1"): BrnoSourcePrecinct[] => [
  {
    sourceFeatureId: "100",
    precinctNumber: "3005",
    pollingPlaceName: "ZŠ",
    pollingPlaceAddress: address,
    cityQuarterName: "Trnitá",
    cityQuarterNormalizedKey: "trnitá",
    sourceUpdatedAt: new Date("2026-07-01T00:00:00Z"),
    sourcePayload: {
      objectid: "100",
      vok: "7",
      voc: "3005",
      nazev: "ZŠ",
      adr: address,
      datum_aktualizace: "2026-07-01T00:00:00.000Z",
    },
  },
  {
    sourceFeatureId: "101",
    precinctNumber: "3006",
    pollingPlaceName: "ZŠ",
    pollingPlaceAddress: address,
    cityQuarterName: "Trnitá",
    cityQuarterNormalizedKey: "trnitá",
    sourceUpdatedAt: new Date("2026-07-01T00:00:00Z"),
    sourcePayload: {
      objectid: "101",
      vok: "8",
      voc: "3006",
      nazev: "ZŠ",
      adr: address,
      datum_aktualizace: "2026-07-01T00:00:00.000Z",
    },
  },
];

async function cleanup() {
  await prisma.election.deleteMany({
    where: { slug: { in: [electionSlug, "phase7-import-other"] } },
  });
  await prisma.adminUser.deleteMany({ where: { email: adminEmail } });
}
async function run(rows: BrnoSourcePrecinct[]) {
  return runBrnoPrecinctImport({
    actorAdminId: adminId,
    prisma,
    fetchSnapshot: async () => rows,
  });
}

beforeEach(async () => {
  await cleanup();
  await prisma.election.updateMany({ data: { isDefault: false } });
  const election = await prisma.election.create({
    data: { slug: electionSlug, name: "Phase 7", year: 2999, isDefault: true },
  });
  electionId = election.id;
  adminId = (
    await prisma.adminUser.create({
      data: {
        email: adminEmail,
        passwordHash: "unused",
        role: "ADMIN",
        isActive: true,
      },
    })
  ).id;
});
afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

describe("Brno precinct import", () => {
  it("creates data, is idempotent, and writes bounded success audit metadata", async () => {
    const first = await run(snapshot());
    expect(first).toMatchObject({ ok: true, status: "SUCCEEDED" });
    const second = await run(snapshot());
    expect(second).toMatchObject({
      ok: true,
      status: "SUCCEEDED",
      summary: { unchangedPrecincts: 2, createdPrecincts: 0 },
    });
    const pollingPlaces = await prisma.pollingPlace.findMany({
      where: { electionId },
      include: { precincts: { orderBy: { precinctNumber: "asc" } } },
    });
    expect(pollingPlaces).toHaveLength(1);
    expect(pollingPlaces[0]).toMatchObject({
      name: "ZŠ",
      address: "Křenová 1",
    });
    expect(
      pollingPlaces[0]?.precincts.map((row) => row.precinctNumber),
    ).toEqual(["3005", "3006"]);
    expect(
      await prisma.auditLog.count({
        where: { action: "admin_import_succeeded" },
      }),
    ).toBe(2);
  });

  it("reports an active protected-field change without partial writes", async () => {
    await run(snapshot());
    const precinct = await prisma.precinct.findFirstOrThrow({
      where: { electionId, sourceFeatureId: "100" },
    });
    await prisma.application.create({
      data: {
        electionId,
        precinctId: precinct.id,
        encryptedPayload: "test-jwe",
        encryptionVersion: 2,
        encryptionKeyId: "test",
        emailHash: "phase7-email",
        phoneHash: "phase7-phone",
      },
    });
    const result = await run(snapshot("Křenová 99"));
    expect(result).toMatchObject({ ok: false, status: "CONFLICT" });
    const unchanged = await prisma.precinct.findUniqueOrThrow({
      where: { id: precinct.id },
      include: { pollingPlace: true },
    });
    expect(unchanged.pollingPlace.address).toBe("Křenová 1");
    const report = await prisma.importRun.findUniqueOrThrow({
      where: {
        id: (result as Extract<BrnoImportResult, { ok: false }>).runId!,
      },
    });
    expect(report.conflictReportJson).toMatchObject({
      version: 1,
      conflicts: [
        {
          kind: "ACTIVE_PRECINCT_CHANGED",
          changedFields: ["pollingPlaceAddress", "cityQuarterName"],
        },
      ],
    });
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { entityId: report.id, action: "admin_import_conflicted" },
      select: { payloadJson: true },
    });
    expect(JSON.stringify(audit.payloadJson)).not.toContain("Křenová");
  });

  it("updates non-active data, records missing non-active features, and never deletes history", async () => {
    await run(snapshot());
    const changed = await run(snapshot("Křenová 99"));
    expect(changed).toMatchObject({
      ok: true,
      summary: { updatedPrecincts: 2 },
    });
    const imported = await prisma.precinct.findMany({
      where: { electionId, sourceDataset: "brno-arcgis-g_volebni_mistnosti_b" },
      include: { pollingPlace: true },
      orderBy: { sourceFeatureId: "asc" },
    });
    expect(imported).toHaveLength(2);
    expect(imported.map((row) => row.pollingPlace.address)).toEqual([
      "Křenová 99",
      "Křenová 99",
    ]);

    const missing = await run([snapshot("Křenová 99")[0]!]);
    expect(missing).toMatchObject({
      ok: true,
      summary: { missingSourceFeatures: 1 },
    });
    expect(await prisma.precinct.count({ where: { electionId } })).toBe(2);
  });

  it("reports active source disappearance and every protected active change", async () => {
    await run(snapshot());
    const precinct = await prisma.precinct.findFirstOrThrow({
      where: { electionId, sourceFeatureId: "100" },
    });
    await prisma.application.create({
      data: {
        electionId,
        precinctId: precinct.id,
        encryptedPayload: "test-jwe",
        encryptionVersion: 2,
        encryptionKeyId: "test",
        emailHash: "phase7-email-2",
        phoneHash: "phase7-phone-2",
      },
    });

    const missing = await run([snapshot()[1]!]);
    expect(missing).toMatchObject({ ok: false, status: "CONFLICT" });
    const renamed = snapshot().map((row) =>
      row.sourceFeatureId === "100"
        ? { ...row, pollingPlaceName: "Nová škola", precinctNumber: "3999" }
        : row,
    );
    const changed = await run(renamed);
    expect(changed).toMatchObject({ ok: false, status: "CONFLICT" });
    const report = await prisma.importRun.findUniqueOrThrow({
      where: {
        id: (changed as Extract<BrnoImportResult, { ok: false }>).runId!,
      },
    });
    expect(report.conflictReportJson).toMatchObject({
      conflicts: [
        {
          kind: "ACTIVE_PRECINCT_CHANGED",
          changedFields: [
            "precinctNumber",
            "pollingPlaceName",
            "cityQuarterName",
          ],
        },
      ],
    });
    expect(
      await prisma.precinct.findUniqueOrThrow({ where: { id: precinct.id } }),
    ).toMatchObject({ precinctNumber: "3005" });
  });

  it("reports an identity collision without writing a partial snapshot", async () => {
    const pollingPlace = await prisma.pollingPlace.create({
      data: {
        electionId,
        name: "Jiné místo",
        address: "Jiná 1",
        cityQuarterId: (
          await prisma.cityQuarter.create({
            data: { electionId, name: "Jiná", normalizedKey: "jina" },
          })
        ).id,
      },
    });
    await prisma.precinct.create({
      data: {
        electionId,
        pollingPlaceId: pollingPlace.id,
        precinctNumber: "3005",
        sourceDataset: "manual-fixture",
        sourceFeatureId: "manual-3005",
      },
    });
    const result = await run(snapshot());
    expect(result).toMatchObject({ ok: false, status: "CONFLICT" });
    expect(
      await prisma.precinct.count({
        where: {
          electionId,
          sourceDataset: "brno-arcgis-g_volebni_mistnosti_b",
        },
      }),
    ).toBe(0);
    const report = await prisma.importRun.findUniqueOrThrow({
      where: {
        id: (result as Extract<BrnoImportResult, { ok: false }>).runId!,
      },
    });
    expect(report.conflictReportJson).toMatchObject({
      conflicts: [
        { kind: "PRECINCT_IDENTITY_COLLISION", precinctNumber: "3005" },
      ],
    });
  });

  it("ignores precinct identities in another election", async () => {
    const otherElection = await prisma.election.create({
      data: {
        slug: "phase7-import-other",
        name: "Other election",
        year: 3000,
        isDefault: false,
      },
    });
    const otherPollingPlace = await prisma.pollingPlace.create({
      data: {
        electionId: otherElection.id,
        name: "Jiné místo",
        address: "Jiná 1",
        cityQuarterId: (
          await prisma.cityQuarter.create({
            data: {
              electionId: otherElection.id,
              name: "Jiná",
              normalizedKey: "jina",
            },
          })
        ).id,
      },
    });
    await prisma.precinct.create({
      data: {
        electionId: otherElection.id,
        pollingPlaceId: otherPollingPlace.id,
        precinctNumber: "3005",
        sourceDataset: "manual-fixture",
        sourceFeatureId: "other-election-3005",
      },
    });

    expect(await run(snapshot())).toMatchObject({
      ok: true,
      status: "SUCCEEDED",
    });
    await prisma.election.delete({ where: { id: otherElection.id } });
  });

  it("retries a serializable snapshot transaction before succeeding", async () => {
    let serializationFailures = 0;
    const retryingPrisma = new Proxy(prisma, {
      get(target, property, receiver) {
        if (property === "$transaction") {
          return async (...args: Parameters<typeof prisma.$transaction>) => {
            const options = args[1];
            if (
              options &&
              "isolationLevel" in options &&
              options.isolationLevel === "Serializable" &&
              serializationFailures === 0
            ) {
              serializationFailures += 1;
              throw Object.assign(new Error("serialization failure"), {
                code: "P2034",
              });
            }
            return target.$transaction(...args);
          };
        }
        return Reflect.get(target, property, receiver);
      },
    });

    const result = await runBrnoPrecinctImport({
      actorAdminId: adminId,
      prisma: retryingPrisma,
      fetchSnapshot: async () => snapshot(),
    });
    expect(serializationFailures).toBe(1);
    expect(result).toMatchObject({ ok: true, status: "SUCCEEDED" });
  });

  it("recovers stale in-flight runs and rejects concurrent in-flight runs", async () => {
    await prisma.importRun.create({
      data: {
        electionId,
        sourceKey: "brno-arcgis-g_volebni_mistnosti_b",
        status: "RUNNING",
        startedAt: new Date(Date.now() - 16 * 60 * 1000),
      },
    });
    expect(await run(snapshot())).toMatchObject({ ok: true });
    await prisma.importRun.create({
      data: {
        electionId,
        sourceKey: "brno-arcgis-g_volebni_mistnosti_b",
        status: "RUNNING",
        startedAt: new Date(),
      },
    });
    await expect(run(snapshot())).resolves.toMatchObject({
      ok: false,
      code: "import_in_progress",
    });
  });
});
