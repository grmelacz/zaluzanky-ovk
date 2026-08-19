import "dotenv/config";

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  applyApplicantRotationResult,
  createApplicantRotationOperation,
  RotationOperationError,
  validateApplicantRotationResult,
} from "@/server/admin/rotation-operation";
import { encryptApplicantPayload } from "@/server/crypto/applicant-jwe";
import {
  generateApplicantKeyMaterial,
  publicJwkEnvironmentValue,
} from "@/server/crypto/applicant-keygen";
import { getPrismaClient } from "@/server/db/client";

const prisma = getPrismaClient();
const slug = "phase98-applicant-rotation";
let electionId: string;
let precinctId: string;
let pollingPlaceId: string;
let actorAdminId: string;
let oldKey: Awaited<ReturnType<typeof generateApplicantKeyMaterial>>;
let newKey: Awaited<ReturnType<typeof generateApplicantKeyMaterial>>;

async function cleanup() {
  await prisma.election.deleteMany({ where: { slug } });
  await prisma.adminUser.deleteMany({
    where: { email: "phase98-rotation-admin@example.test" },
  });
}

async function createApplication(status: "ACTIVE" | "RELEASED") {
  const payload = {
    schemaVersion: 2 as const,
    firstName: "Ada",
    lastName: status === "ACTIVE" ? "Active" : "Released",
    dateOfBirth: "1815-12-10",
    residenceAddress: "Synthetic 1",
    phoneE164: status === "ACTIVE" ? "+420777000001" : "+420777000002",
    email:
      status === "ACTIVE" ? "active@example.test" : "released@example.test",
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
        keyId: oldKey.keyId,
        publicJwkB64url: publicJwkEnvironmentValue(oldKey.publicJwk),
      }),
      encryptionVersion: 2,
      encryptionKeyId: oldKey.keyId,
      emailHash: `email-${status}`,
      phoneHash: `phone-${status}`,
      lookupHashVersion: 1,
      ...(status === "RELEASED"
        ? {
            releasedAt: new Date("2026-08-14T00:00:00.000Z"),
            releasedByAdminId: actorAdminId,
            releaseReason: "Synthetic",
          }
        : {}),
    },
  });
}

async function createResult(
  operation: Awaited<ReturnType<typeof createApplicantRotationOperation>>,
) {
  return {
    ...operation.request,
    records: await Promise.all(
      operation.request.records.map(async (record) => ({
        applicationId: record.applicationId,
        jwe: await encryptApplicantPayload(
          {
            schemaVersion: 2,
            firstName: "Ada",
            lastName: record.applicationId === "" ? "Unused" : "Rotated",
            dateOfBirth: "1815-12-10",
            residenceAddress: "Synthetic 1",
            phoneE164: "+420777000009",
            email: "rotated@example.test",
            precinctId: record.precinctId,
            pollingPlaceId: record.pollingPlaceId,
            gdprConsent: true,
          },
          {
            keyId: newKey.keyId,
            publicJwkB64url: publicJwkEnvironmentValue(newKey.publicJwk),
          },
        ),
      })),
    ),
  };
}

beforeEach(async () => {
  await cleanup();
  oldKey = await generateApplicantKeyMaterial();
  newKey = await generateApplicantKeyMaterial();
  const election = await prisma.election.create({
    data: { slug, name: "Phase 9.8", year: 2999 },
  });
  electionId = election.id;
  const admin = await prisma.adminUser.create({
    data: {
      email: "phase98-rotation-admin@example.test",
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

describe("applicant JWE rotation operation", () => {
  it("exports all retained rows, dry-runs without mutation, then atomically consumes a valid result", async () => {
    const active = await createApplication("ACTIVE");
    const released = await createApplication("RELEASED");
    const operation = await createApplicantRotationOperation({
      prisma,
      actorAdminId,
      electionId,
      targetPublicJwkB64url: publicJwkEnvironmentValue(newKey.publicJwk),
    });
    expect(
      operation.request.records.map((record) => record.applicationId),
    ).toEqual([active.id, released.id].sort());
    const result = await createResult(operation);
    await expect(
      validateApplicantRotationResult({ prisma, result }),
    ).resolves.toEqual({
      operationId: operation.request.operationId,
      recordCount: 2,
    });
    expect(
      (await prisma.application.findUniqueOrThrow({ where: { id: active.id } }))
        .encryptionKeyId,
    ).toBe(oldKey.keyId);
    await expect(
      applyApplicantRotationResult({ prisma, actorAdminId, result }),
    ).resolves.toEqual({
      operationId: operation.request.operationId,
      recordCount: 2,
    });
    const applications = await prisma.application.findMany({
      where: { electionId },
      orderBy: { id: "asc" },
    });
    expect(
      applications.map((application) => application.encryptionKeyId),
    ).toEqual([newKey.keyId, newKey.keyId]);
    expect(
      await prisma.rotationOperation.findUniqueOrThrow({
        where: { id: operation.request.operationId },
      }),
    ).toMatchObject({ status: "APPLIED", appliedByAdminId: actorAdminId });
    await expect(
      applyApplicantRotationResult({ prisma, actorAdminId, result }),
    ).rejects.toMatchObject({
      code: "replayed",
    } satisfies Partial<RotationOperationError>);
  });

  it("rejects a changed retained row without a partial update", async () => {
    const application = await createApplication("ACTIVE");
    const operation = await createApplicantRotationOperation({
      prisma,
      actorAdminId,
      electionId,
      targetPublicJwkB64url: publicJwkEnvironmentValue(newKey.publicJwk),
    });
    const result = await createResult(operation);
    await prisma.application.update({
      where: { id: application.id },
      data: {
        status: "RELEASED",
        releasedAt: new Date(),
        releasedByAdminId: actorAdminId,
        releaseReason: "Changed after export",
      },
    });
    await expect(
      applyApplicantRotationResult({ prisma, actorAdminId, result }),
    ).rejects.toMatchObject({
      code: "snapshot_changed",
    } satisfies Partial<RotationOperationError>);
    expect(
      (
        await prisma.application.findUniqueOrThrow({
          where: { id: application.id },
        })
      ).encryptionKeyId,
    ).toBe(oldKey.keyId);
    expect(
      (
        await prisma.rotationOperation.findUniqueOrThrow({
          where: { id: operation.request.operationId },
        })
      ).status,
    ).toBe("PENDING");
  });
});
