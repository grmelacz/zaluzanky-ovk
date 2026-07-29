import "dotenv/config";

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  getPublicRegistrationReadModel,
  listAvailableDistricts,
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
}

async function seedPrecinct(args: {
  electionId: string;
  districtId: string;
  precinctNumber: string;
  pollingPlaceName: string | null;
  pollingPlaceAddress: string;
  sourceFeatureId: string;
}) {
  return prisma.precinct.create({
    data: {
      electionId: args.electionId,
      districtId: args.districtId,
      precinctNumber: args.precinctNumber,
      pollingPlaceName: args.pollingPlaceName,
      pollingPlaceAddress: args.pollingPlaceAddress,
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
}) {
  return prisma.application.create({
    data: {
      electionId: args.electionId,
      precinctId: args.precinctId,
      status: "ACTIVE",
      encryptedPayload: Buffer.from("payload"),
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
  await cleanup();
});

afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

describe("public registration availability", () => {
  it("filters districts and precincts by active applications only", async () => {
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

    const availableDistrict = await prisma.district.create({
      data: {
        electionId: election.id,
        slug: "brno-stred",
        name: "Brno-střed",
      },
      select: {
        id: true,
      },
    });

    const occupiedDistrict = await prisma.district.create({
      data: {
        electionId: election.id,
        slug: "brno-sever",
        name: "Brno-sever",
      },
      select: {
        id: true,
      },
    });

    const precinct1001 = await seedPrecinct({
      electionId: election.id,
      districtId: availableDistrict.id,
      precinctNumber: "1001",
      pollingPlaceName: "Testovací škola",
      pollingPlaceAddress: "U Testu 1, Brno",
      sourceFeatureId: "available-1001",
    });
    const precinct1002 = await seedPrecinct({
      electionId: election.id,
      districtId: availableDistrict.id,
      precinctNumber: "1002",
      pollingPlaceName: null,
      pollingPlaceAddress: "U Testu 2, Brno",
      sourceFeatureId: "available-1002",
    });
    const precinct2001 = await seedPrecinct({
      electionId: election.id,
      districtId: occupiedDistrict.id,
      precinctNumber: "2001",
      pollingPlaceName: "Testovací gymnázium",
      pollingPlaceAddress: "U Testu 3, Brno",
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

    const districts = await listAvailableDistricts(prisma, election.id);
    expect(districts).toHaveLength(1);
    expect(districts[0]?.id).toBe(availableDistrict.id);
    expect(districts[0]?.availablePrecinctCount).toBe(1);

    const precincts = await listAvailablePrecincts(prisma, election.id, availableDistrict.id);
    expect(precincts).toHaveLength(1);
    expect(precincts[0]?.id).toBe(precinct1002.id);
    expect(precincts[0]?.pollingPlaceAddress).toBe("U Testu 2, Brno");

    const readModel = await getPublicRegistrationReadModel(prisma);
    expect(readModel.election?.id).toBe(election.id);
    expect(readModel.selectedDistrictId).toBe(availableDistrict.id);
    expect(readModel.selectedPrecinctId).toBe(precinct1002.id);
    expect(readModel.selectedPrecinct?.precinctNumber).toBe("1002");
  });

  it("returns an empty read model when every precinct is occupied", async () => {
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

    const district = await prisma.district.create({
      data: {
        electionId: election.id,
        slug: "plny-obvod",
        name: "Plny obvod",
      },
      select: {
        id: true,
      },
    });

    const precinct = await seedPrecinct({
      electionId: election.id,
      districtId: district.id,
      precinctNumber: "3001",
      pollingPlaceName: "Obsazena skola",
      pollingPlaceAddress: "U Testu 30, Brno",
      sourceFeatureId: "full-3001",
    });

    await seedActiveApplication({
      electionId: election.id,
      precinctId: precinct.id,
      emailHash: "email-full-3001",
      phoneHash: "phone-full-3001",
    });

    const districts = await listAvailableDistricts(prisma, election.id);
    expect(districts).toEqual([]);

    const precincts = await listAvailablePrecincts(prisma, election.id, district.id);
    expect(precincts).toEqual([]);

    const readModel = await getPublicRegistrationReadModel(prisma);
    expect(readModel.election?.id).toBe(election.id);
    expect(readModel.districts).toEqual([]);
    expect(readModel.selectedDistrictId).toBeNull();
    expect(readModel.selectedPrecinctId).toBeNull();
    expect(readModel.selectedPrecinct).toBeNull();
  });
});
