import "dotenv/config";

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  applyLookupRotationResult,
  createLookupRotationOperation,
  RotationOperationError,
  validateLookupRotationResult,
} from "@/server/admin/rotation-operation";
import { encryptApplicantPayload } from "@/server/crypto/applicant-jwe";
import {
  generateApplicantKeyMaterial,
  publicJwkEnvironmentValue,
} from "@/server/crypto/applicant-keygen";
import { getPrismaClient } from "@/server/db/client";

const prisma = getPrismaClient();
const slug = "phase98-lookup-rotation";
let electionId: string;
let precinctId: string;
let pollingPlaceId: string;
let actorAdminId: string;
let key: Awaited<ReturnType<typeof generateApplicantKeyMaterial>>;

async function cleanup() {
  await prisma.election.deleteMany({ where: { slug } });
  await prisma.adminUser.deleteMany({
    where: { email: "phase98-lookup-admin@example.test" },
  });
}

async function createApplication(status: "ACTIVE" | "RELEASED") {
  const suffix = status === "ACTIVE" ? "Active" : "Released";
  const payload = {
    schemaVersion: 2 as const,
    firstName: "Ada",
    lastName: suffix,
    dateOfBirth: "1815-12-10",
    residenceAddress: "Synthetic 1",
    phoneE164: status === "ACTIVE" ? "+420777000011" : "+420777000012",
    email:
      status === "ACTIVE"
        ? "lookup-active@example.test"
        : "lookup-released@example.test",
    precinctId,
    pollingPlaceId,
    gdprConsent: true as const,
  };
  return prisma.application.create({
    data: {
      electionId,
      precinctId,
      status,
      encryptedPayload: await encryptApplicantPayload(payload, {
        keyId: key.keyId,
        publicJwkB64url: publicJwkEnvironmentValue(key.publicJwk),
      }),
      encryptionVersion: 2,
      encryptionKeyId: key.keyId,
      emailHash: `old-email-${suffix}`,
      phoneHash: `old-phone-${suffix}`,
      lookupHashVersion: 1,
      ...(status === "RELEASED"
        ? {
            releasedAt: new Date("2026-08-15T00:00:00.000Z"),
            releasedByAdminId: actorAdminId,
            releaseReason: "Synthetic",
          }
        : {}),
    },
  });
}

beforeEach(async () => {
  await cleanup();
  key = await generateApplicantKeyMaterial();
  const election = await prisma.election.create({
    data: { slug, name: "Phase 9.8 lookup", year: 2999 },
  });
  electionId = election.id;
  const admin = await prisma.adminUser.create({
    data: {
      email: "phase98-lookup-admin@example.test",
      passwordHash: "not-used",
      role: "ADMIN",
      isActive: true,
    },
  });
  actorAdminId = admin.id;
  const quarter = await prisma.cityQuarter.create({
    data: { electionId, name: "Synthetic", normalizedKey: "synthetic" },
  });
  const place = await prisma.pollingPlace.create({
    data: {
      electionId,
      cityQuarterId: quarter.id,
      name: "Synthetic",
      address: "Synthetic 1",
    },
  });
  pollingPlaceId = place.id;
  precinctId = (
    await prisma.precinct.create({
      data: {
        electionId,
        pollingPlaceId,
        precinctNumber: "1",
        sourceDataset: "test",
        sourceFeatureId: "1",
      },
    })
  ).id;
});

afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

describe("lookup HMAC rotation operation", () => {
  it("exports both retained states, dry-runs without mutation, and applies all hashes atomically", async () => {
    const active = await createApplication("ACTIVE");
    const released = await createApplication("RELEASED");
    const operation = await createLookupRotationOperation({
      prisma,
      actorAdminId,
      electionId,
      targetLookupHashVersion: 2,
    });
    expect(
      operation.request.records.map((record) => record.applicationId),
    ).toEqual([active.id, released.id].sort());
    const result = {
      ...operation.request,
      records: operation.request.records.map((record, index) => ({
        applicationId: record.applicationId,
        emailHash: `${index}`.padStart(64, "a"),
        phoneHash: `${index}`.padStart(64, "b"),
      })),
    };
    await expect(
      validateLookupRotationResult({ prisma, result }),
    ).resolves.toEqual({
      operationId: operation.request.operationId,
      recordCount: 2,
    });
    expect(
      (await prisma.application.findUniqueOrThrow({ where: { id: active.id } }))
        .lookupHashVersion,
    ).toBe(1);
    await expect(
      applyLookupRotationResult({ prisma, actorAdminId, result }),
    ).resolves.toEqual({
      operationId: operation.request.operationId,
      recordCount: 2,
    });
    const applications = await prisma.application.findMany({
      where: { electionId },
      orderBy: { id: "asc" },
    });
    expect(
      applications.map((application) => application.lookupHashVersion),
    ).toEqual([2, 2]);
    await expect(
      applyLookupRotationResult({ prisma, actorAdminId, result }),
    ).rejects.toMatchObject({
      code: "replayed",
    } satisfies Partial<RotationOperationError>);
  });

  it("rejects a changed lookup row and leaves the operation pending", async () => {
    const application = await createApplication("ACTIVE");
    const operation = await createLookupRotationOperation({
      prisma,
      actorAdminId,
      electionId,
      targetLookupHashVersion: 2,
    });
    const result = {
      ...operation.request,
      records: operation.request.records.map((record) => ({
        applicationId: record.applicationId,
        emailHash: "a".repeat(64),
        phoneHash: "b".repeat(64),
      })),
    };
    await prisma.application.update({
      where: { id: application.id },
      data: { emailHash: "c".repeat(64) },
    });
    await expect(
      applyLookupRotationResult({ prisma, actorAdminId, result }),
    ).rejects.toMatchObject({
      code: "snapshot_changed",
    } satisfies Partial<RotationOperationError>);
    expect(
      (
        await prisma.rotationOperation.findUniqueOrThrow({
          where: { id: operation.request.operationId },
        })
      ).status,
    ).toBe("PENDING");
  });
});
