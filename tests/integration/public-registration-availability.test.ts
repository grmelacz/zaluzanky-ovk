import "dotenv/config";

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  getPublicRegistrationReadModel,
  listAvailablePollingPlaces,
  listAvailablePrecincts,
} from "@/server/public-registration/availability";
import { getPrismaClient } from "@/server/db/client";

const prisma = getPrismaClient();

const electionSlug = "public-registration-read-model-test";

async function cleanup() {
  await prisma.election.deleteMany({
    where: {
      slug: electionSlug,
    },
  });
  await prisma.adminUser.deleteMany({
    where: { email: "public-availability-release-admin@example.com" },
  });
}

async function seedPrecinct(args: {
  electionId: string;
  pollingPlaceId: string;
  precinctNumber: string;
  sourceFeatureId: string;
}) {
  return prisma.precinct.create({
    data: {
      electionId: args.electionId,
      pollingPlaceId: args.pollingPlaceId,
      precinctNumber: args.precinctNumber,
      sourceDataset: "integration-test",
      sourceFeatureId: args.sourceFeatureId,
    },
    select: {
      id: true,
      precinctNumber: true,
    },
  });
}

async function seedActiveApplication(args: {
  electionId: string;
  precinctId: string;
  emailHash: string;
  phoneHash: string;
  status?: "ACTIVE" | "RELEASED";
  releasedByAdminId?: string;
}) {
  return prisma.application.create({
    data: {
      electionId: args.electionId,
      precinctId: args.precinctId,
      status: args.status ?? "ACTIVE",
      encryptedPayload: "test-jwe",
      encryptionVersion: 2,
      encryptionKeyId: "test-k1",
      emailHash: args.emailHash,
      phoneHash: args.phoneHash,
      ...(args.status === "RELEASED"
        ? {
            releasedAt: new Date("2026-08-24T00:00:00.000Z"),
            releaseReason: "Integration test release",
            releasedByAdminId: args.releasedByAdminId,
          }
        : {}),
    },
    select: {
      id: true,
    },
  });
}

beforeEach(async () => {
  await cleanup();
});

afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

describe("public registration availability", () => {
  it("keeps occupied branches visible while exposing only active occupancy", async () => {
    const election = await prisma.election.create({
      data: {
        slug: electionSlug,
        name: "Veřejná registrace test",
        year: 2030,
        isDefault: true,
      },
      select: {
        id: true,
      },
    });

    const availablePollingPlace = await prisma.pollingPlace.create({
      data: {
        electionId: election.id,
        name: "Testovací škola",
        cityQuarterId: (
          await prisma.cityQuarter.create({
            data: {
              electionId: election.id,
              name: "Test",
              normalizedKey: "test",
            },
          })
        ).id,
        address: "U Testu 1, Brno",
      },
      select: {
        id: true,
      },
    });

    const occupiedPollingPlace = await prisma.pollingPlace.create({
      data: {
        electionId: election.id,
        name: "Testovací gymnázium",
        cityQuarterId: (
          await prisma.cityQuarter.create({
            data: {
              electionId: election.id,
              name: "Test 2",
              normalizedKey: "test-2",
            },
          })
        ).id,
        address: "U Testu 3, Brno",
      },
      select: {
        id: true,
      },
    });

    const precinct1001 = await seedPrecinct({
      electionId: election.id,
      pollingPlaceId: availablePollingPlace.id,
      precinctNumber: "1001",
      sourceFeatureId: "available-1001",
    });
    const precinct1002 = await seedPrecinct({
      electionId: election.id,
      pollingPlaceId: availablePollingPlace.id,
      precinctNumber: "1002",
      sourceFeatureId: "available-1002",
    });
    const precinct2001 = await seedPrecinct({
      electionId: election.id,
      pollingPlaceId: occupiedPollingPlace.id,
      precinctNumber: "2001",
      sourceFeatureId: "occupied-2001",
    });

    await seedActiveApplication({
      electionId: election.id,
      precinctId: precinct1001.id,
      emailHash: "email-1001",
      phoneHash: "phone-1001",
    });
    await seedActiveApplication({
      electionId: election.id,
      precinctId: precinct2001.id,
      emailHash: "email-2001",
      phoneHash: "phone-2001",
    });
    await seedActiveApplication({
      electionId: election.id,
      precinctId: precinct1002.id,
      emailHash: "email-released",
      phoneHash: "phone-released",
      status: "RELEASED",
      releasedByAdminId: (
        await prisma.adminUser.create({
          data: {
            email: "public-availability-release-admin@example.com",
            passwordHash: "not-used",
            role: "ADMIN",
            isActive: true,
          },
          select: { id: true },
        })
      ).id,
    });

    const pollingPlaces = await listAvailablePollingPlaces(prisma, election.id);
    expect(pollingPlaces).toHaveLength(2);
    expect(
      pollingPlaces.find((place) => place.id === availablePollingPlace.id)
        ?.availablePrecinctCount,
    ).toBe(1);
    expect(
      pollingPlaces
        .find((place) => place.id === availablePollingPlace.id)
        ?.precincts.find((precinct) => precinct.id === precinct1002.id),
    ).toMatchObject({ available: true, label: "1002" });
    expect(
      pollingPlaces.find((place) => place.id === occupiedPollingPlace.id)
        ?.precincts,
    ).toMatchObject([
      {
        precinctNumber: "2001",
        available: false,
        label: "2001 (nelze vybrat, již obsazen)",
      },
    ]);

    const precincts = await listAvailablePrecincts(
      prisma,
      election.id,
      availablePollingPlace.id,
    );
    expect(precincts).toHaveLength(1);
    expect(precincts[0]?.id).toBe(precinct1002.id);
    expect(precincts[0]?.precinctNumber).toBe("1002");

    const readModel = await getPublicRegistrationReadModel(prisma);
    expect(readModel.election?.id).toBe(election.id);
    expect(readModel.selectedPollingPlaceId).toBe(availablePollingPlace.id);
    expect(readModel.selectedPrecinctId).toBe(precinct1002.id);
    expect(readModel.selectedPrecinct?.precinctNumber).toBe("1002");
  });

  it("keeps the read model browsable when every precinct is occupied", async () => {
    const election = await prisma.election.create({
      data: {
        slug: electionSlug,
        name: "Plne obsazene volby",
        year: 2031,
        isDefault: true,
      },
      select: {
        id: true,
      },
    });

    const pollingPlace = await prisma.pollingPlace.create({
      data: {
        electionId: election.id,
        name: "Obsazena skola",
        cityQuarterId: (
          await prisma.cityQuarter.create({
            data: {
              electionId: election.id,
              name: "Obsazeno",
              normalizedKey: "obsazeno",
            },
          })
        ).id,
        address: "U Testu 30, Brno",
      },
      select: {
        id: true,
      },
    });

    const precinct = await seedPrecinct({
      electionId: election.id,
      pollingPlaceId: pollingPlace.id,
      precinctNumber: "3001",
      sourceFeatureId: "full-3001",
    });

    await seedActiveApplication({
      electionId: election.id,
      precinctId: precinct.id,
      emailHash: "email-full-3001",
      phoneHash: "phone-full-3001",
    });

    const pollingPlaces = await listAvailablePollingPlaces(prisma, election.id);
    expect(pollingPlaces).toHaveLength(1);
    expect(pollingPlaces[0]?.availablePrecinctCount).toBe(0);

    const precincts = await listAvailablePrecincts(
      prisma,
      election.id,
      pollingPlace.id,
    );
    expect(precincts).toEqual([]);

    const readModel = await getPublicRegistrationReadModel(prisma);
    expect(readModel.election?.id).toBe(election.id);
    expect(readModel.pollingPlaces).toHaveLength(1);
    expect(readModel.selectedPollingPlaceId).toBe(pollingPlace.id);
    expect(readModel.selectedPrecinctId).toBeNull();
    expect(readModel.selectedPrecinct).toBeNull();
  });
});
