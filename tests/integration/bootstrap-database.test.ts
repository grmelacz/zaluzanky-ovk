import "dotenv/config";

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  bootstrapDatabase,
  type ElectionSeed,
} from "@/server/bootstrap/bootstrap";
import { getPrismaClient } from "@/server/db/client";

const prisma = getPrismaClient();
const releaseAdminEmail = "bootstrap-release-admin@example.com";
let releaseAdminId: string;

const electionSeed: ElectionSeed = {
  slug: "ovk-2026-test-bootstrap",
  name: "Testovací volby 2026",
  year: 2026,
  isDefault: false,
};

async function cleanupTestElection() {
  await prisma.election.deleteMany({
    where: {
      slug: electionSeed.slug,
    },
  });
  await prisma.adminUser.deleteMany({ where: { email: releaseAdminEmail } });
}

async function seedTestElection() {
  return bootstrapDatabase(prisma, {
    electionSeed,
    includeLocalFixtures: true,
  });
}

async function getTestPrecinct(sourceFeatureId: string) {
  const election = await prisma.election.findUnique({
    where: {
      slug: electionSeed.slug,
    },
    select: {
      id: true,
    },
  });

  if (!election) {
    throw new Error("Test election is missing.");
  }

  const precinct = await prisma.precinct.findUnique({
    where: {
      electionId_sourceDataset_sourceFeatureId: {
        electionId: election.id,
        sourceDataset: "local-bootstrap",
        sourceFeatureId,
      },
    },
    select: {
      id: true,
    },
  });

  if (!precinct) {
    throw new Error("Test precinct is missing.");
  }

  return {
    electionId: election.id,
    precinctId: precinct.id,
  };
}

async function createApplication(args: {
  electionId: string;
  precinctId: string;
  emailHash: string;
  phoneHash: string;
}) {
  return prisma.application.create({
    data: {
      electionId: args.electionId,
      precinctId: args.precinctId,
      status: "ACTIVE",
      encryptedPayload: Buffer.from("test-payload"),
      encryptionVersion: 1,
      encryptionKeyId: "test-k1",
      emailHash: args.emailHash,
      phoneHash: args.phoneHash,
    },
    select: {
      id: true,
    },
  });
}

beforeEach(async () => {
  await cleanupTestElection();
  const admin = await prisma.adminUser.create({
    data: {
      email: releaseAdminEmail,
      passwordHash: "not-used",
      role: "ADMIN",
      isActive: true,
    },
  });
  releaseAdminId = admin.id;
});

afterAll(async () => {
  await cleanupTestElection();
  await prisma.$disconnect();
});

describe("bootstrapDatabase", () => {
  it("is idempotent and seeds the optional local fixtures", async () => {
    const first = await seedTestElection();
    const second = await seedTestElection();

    expect(second.electionId).toBe(first.electionId);
    expect(second.pollingPlaceCount).toBe(11);
    expect(second.precinctCount).toBe(11);

    const pollingPlaceCount = await prisma.pollingPlace.count({
      where: {
        electionId: first.electionId,
      },
    });
    const precinctCount = await prisma.precinct.count({
      where: {
        electionId: first.electionId,
      },
    });

    expect(pollingPlaceCount).toBe(11);
    expect(precinctCount).toBe(11);
  });

  it("blocks duplicate active e-mail hashes but allows reuse after release", async () => {
    await seedTestElection();
    const firstPrecinct = await getTestPrecinct("test-precinct-1001");
    const secondPrecinct = await getTestPrecinct("test-precinct-1002");

    const first = await createApplication({
      electionId: firstPrecinct.electionId,
      precinctId: firstPrecinct.precinctId,
      emailHash: "email-hash-1",
      phoneHash: "phone-hash-1",
    });

    await expect(
      createApplication({
        electionId: firstPrecinct.electionId,
        precinctId: secondPrecinct.precinctId,
        emailHash: "email-hash-1",
        phoneHash: "phone-hash-2",
      }),
    ).rejects.toMatchObject({
      code: "P2002",
    });

    await prisma.application.update({
      where: {
        id: first.id,
      },
      data: {
        status: "RELEASED",
        releasedAt: new Date(),
        releasedByAdminId: releaseAdminId,
        releaseReason: "test release",
      },
    });

    await expect(
      createApplication({
        electionId: firstPrecinct.electionId,
        precinctId: secondPrecinct.precinctId,
        emailHash: "email-hash-1",
        phoneHash: "phone-hash-1",
      }),
    ).resolves.toBeDefined();
  });

  it("blocks duplicate active phone hashes", async () => {
    await seedTestElection();
    const firstPrecinct = await getTestPrecinct("test-precinct-1001");
    const secondPrecinct = await getTestPrecinct("test-precinct-1002");

    await createApplication({
      electionId: firstPrecinct.electionId,
      precinctId: firstPrecinct.precinctId,
      emailHash: "email-hash-1",
      phoneHash: "phone-hash-1",
    });

    await expect(
      createApplication({
        electionId: firstPrecinct.electionId,
        precinctId: secondPrecinct.precinctId,
        emailHash: "email-hash-2",
        phoneHash: "phone-hash-1",
      }),
    ).rejects.toMatchObject({
      code: "P2002",
    });
  });

  it("allows precinct reuse after release", async () => {
    await seedTestElection();
    const firstPrecinct = await getTestPrecinct("test-precinct-1001");

    const first = await createApplication({
      electionId: firstPrecinct.electionId,
      precinctId: firstPrecinct.precinctId,
      emailHash: "email-hash-3",
      phoneHash: "phone-hash-3",
    });

    await prisma.application.update({
      where: {
        id: first.id,
      },
      data: {
        status: "RELEASED",
        releasedAt: new Date(),
        releasedByAdminId: releaseAdminId,
        releaseReason: "test release",
      },
    });

    await expect(
      createApplication({
        electionId: firstPrecinct.electionId,
        precinctId: firstPrecinct.precinctId,
        emailHash: "email-hash-4",
        phoneHash: "phone-hash-4",
      }),
    ).resolves.toBeDefined();
  });
});
