import "dotenv/config";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { runBrnoPrecinctImport, type BrnoImportResult } from "@/server/imports/brno-precinct-import";
import { getPrismaClient } from "@/server/db/client";
import type { BrnoSourcePrecinct } from "@/server/imports/arcgis/brno-precincts";

const prisma = getPrismaClient();
const electionSlug = "phase7-import";
const adminEmail = "phase7-import-admin@example.com";
let electionId: string;
let adminId: string;
const snapshot = (address = "Křenová 1"): BrnoSourcePrecinct[] => [
  { sourceFeatureId: "100", precinctNumber: "3005", pollingPlaceName: "ZŠ", pollingPlaceAddress: address, sourceUpdatedAt: new Date("2026-07-01T00:00:00Z"), sourcePayload: { objectid: "100", vok: "7", voc: "3005", nazev: "ZŠ", adr: address, datum_aktualizace: "2026-07-01T00:00:00.000Z" } },
  { sourceFeatureId: "101", precinctNumber: "3006", pollingPlaceName: "ZŠ", pollingPlaceAddress: address, sourceUpdatedAt: new Date("2026-07-01T00:00:00Z"), sourcePayload: { objectid: "101", vok: "8", voc: "3006", nazev: "ZŠ", adr: address, datum_aktualizace: "2026-07-01T00:00:00.000Z" } },
];

async function cleanup() { await prisma.election.deleteMany({ where: { slug: electionSlug } }); await prisma.adminUser.deleteMany({ where: { email: adminEmail } }); }
async function run(rows: BrnoSourcePrecinct[]) { return runBrnoPrecinctImport({ actorAdminId: adminId, prisma, fetchSnapshot: async () => rows }); }

beforeEach(async () => {
  await cleanup(); await prisma.election.updateMany({ data: { isDefault: false } });
  const election = await prisma.election.create({ data: { slug: electionSlug, name: "Phase 7", year: 2999, isDefault: true } }); electionId = election.id;
  adminId = (await prisma.adminUser.create({ data: { email: adminEmail, passwordHash: "unused", role: "ADMIN", isActive: true } })).id;
});
afterAll(async () => { await cleanup(); await prisma.$disconnect(); });

describe("Brno precinct import", () => {
  it("creates data, is idempotent, and writes bounded success audit metadata", async () => {
    const first = await run(snapshot()); expect(first).toMatchObject({ ok: true, status: "SUCCEEDED" });
    const second = await run(snapshot()); expect(second).toMatchObject({ ok: true, status: "SUCCEEDED", summary: { unchangedPrecincts: 2, createdPrecincts: 0 } });
    const pollingPlaces = await prisma.pollingPlace.findMany({ where: { electionId }, include: { precincts: { orderBy: { precinctNumber: "asc" } } } });
    expect(pollingPlaces).toHaveLength(1);
    expect(pollingPlaces[0]).toMatchObject({ name: "ZŠ", address: "Křenová 1" });
    expect(pollingPlaces[0]?.precincts.map((row) => row.precinctNumber)).toEqual(["3005", "3006"]);
    expect(await prisma.auditLog.count({ where: { action: "admin_import_succeeded" } })).toBe(2);
  });

  it("reports an active protected-field change without partial writes", async () => {
    await run(snapshot());
    const precinct = await prisma.precinct.findFirstOrThrow({ where: { electionId, sourceFeatureId: "100" } });
    await prisma.application.create({ data: { electionId, precinctId: precinct.id, encryptedPayload: Buffer.from("x"), encryptionVersion: 1, encryptionKeyId: "test", emailHash: "phase7-email", phoneHash: "phase7-phone" } });
    const result = await run(snapshot("Křenová 99"));
    expect(result).toMatchObject({ ok: false, status: "CONFLICT" });
    const unchanged = await prisma.precinct.findUniqueOrThrow({ where: { id: precinct.id }, include: { pollingPlace: true } });
    expect(unchanged.pollingPlace.address).toBe("Křenová 1");
    const report = await prisma.importRun.findUniqueOrThrow({ where: { id: (result as Extract<BrnoImportResult, { ok: false }>).runId! } });
    expect(report.conflictReportJson).toMatchObject({ version: 1, conflicts: [{ kind: "ACTIVE_PRECINCT_CHANGED", changedFields: ["pollingPlaceAddress"] }] });
  });

  it("recovers stale in-flight runs and rejects concurrent in-flight runs", async () => {
    await prisma.importRun.create({ data: { electionId, sourceKey: "brno-arcgis-g_volebni_mistnosti_b", status: "RUNNING", startedAt: new Date(Date.now() - 16 * 60 * 1000) } });
    expect(await run(snapshot())).toMatchObject({ ok: true });
    await prisma.importRun.create({ data: { electionId, sourceKey: "brno-arcgis-g_volebni_mistnosti_b", status: "RUNNING", startedAt: new Date() } });
    await expect(run(snapshot())).resolves.toMatchObject({ ok: false, code: "import_in_progress" });
  });
});
