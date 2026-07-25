import type { Prisma, PrismaClient } from "../../generated/prisma/client";

type BootstrapDbClient = Pick<PrismaClient, "election" | "district" | "precinct">;

export interface ElectionSeed {
  slug: string;
  name: string;
  year: number;
  isDefault: boolean;
}

export interface PrecinctSeed {
  precinctNumber: string;
  pollingPlaceName: string | null;
  pollingPlaceAddress: string;
  sourceFeatureId: string;
  sourceDataset: string;
  sourceUpdatedAt?: Date | null;
  sourcePayload?: Prisma.InputJsonValue;
}

export interface DistrictSeed {
  slug: string;
  name: string;
  externalId?: string | null;
  precincts: readonly PrecinctSeed[];
}

export interface BootstrapDatabaseOptions {
  electionSeed?: ElectionSeed;
  includeLocalFixtures?: boolean;
}

export interface BootstrapDatabaseResult {
  electionId: string;
  districtCount: number;
  precinctCount: number;
}

export const DEFAULT_ELECTION_SEED: ElectionSeed = {
  slug: "ovk-2026",
  name: "Komunální volby 2026",
  year: 2026,
  isDefault: true,
};

export const LOCAL_BOOTSTRAP_FIXTURES: readonly DistrictSeed[] = [
  {
    slug: "testovaci-okrsek",
    name: "Testovací okrsek",
    externalId: "local-testovaci-okrsek",
    precincts: [
      {
        precinctNumber: "1001",
        pollingPlaceName: "Testovací škola",
        pollingPlaceAddress: "U Testu 1, Brno",
        sourceDataset: "local-bootstrap",
        sourceFeatureId: "test-precinct-1001",
      },
      {
        precinctNumber: "1002",
        pollingPlaceName: "Testovací gymnázium",
        pollingPlaceAddress: "U Testu 2, Brno",
        sourceDataset: "local-bootstrap",
        sourceFeatureId: "test-precinct-1002",
      },
    ],
  },
];

export async function ensureElection(client: BootstrapDbClient, seed: ElectionSeed) {
  return client.election.upsert({
    where: {
      slug: seed.slug,
    },
    update: {
      name: seed.name,
      year: seed.year,
      isDefault: seed.isDefault,
    },
    create: {
      slug: seed.slug,
      name: seed.name,
      year: seed.year,
      isDefault: seed.isDefault,
    },
    select: {
      id: true,
      slug: true,
      name: true,
      year: true,
      isDefault: true,
    },
  });
}

export async function seedBootstrapFixtures(
  client: BootstrapDbClient,
  electionId: string,
  districtSeeds: readonly DistrictSeed[] = LOCAL_BOOTSTRAP_FIXTURES,
) {
  let districtCount = 0;
  let precinctCount = 0;

  for (const districtSeed of districtSeeds) {
    const district = await client.district.upsert({
      where: {
        electionId_slug: {
          electionId,
          slug: districtSeed.slug,
        },
      },
      update: {
        name: districtSeed.name,
        externalId: districtSeed.externalId ?? null,
      },
      create: {
        electionId,
        slug: districtSeed.slug,
        name: districtSeed.name,
        externalId: districtSeed.externalId ?? null,
      },
      select: {
        id: true,
      },
    });

    districtCount += 1;

    for (const precinctSeed of districtSeed.precincts) {
      const sourcePayload = precinctSeed.sourcePayload;

      const updateData = {
        districtId: district.id,
        precinctNumber: precinctSeed.precinctNumber,
        pollingPlaceName: precinctSeed.pollingPlaceName,
        pollingPlaceAddress: precinctSeed.pollingPlaceAddress,
        sourceUpdatedAt: precinctSeed.sourceUpdatedAt ?? null,
        ...(sourcePayload === undefined ? {} : { sourcePayload }),
      };

      const createData = {
        electionId,
        districtId: district.id,
        precinctNumber: precinctSeed.precinctNumber,
        pollingPlaceName: precinctSeed.pollingPlaceName,
        pollingPlaceAddress: precinctSeed.pollingPlaceAddress,
        sourceDataset: precinctSeed.sourceDataset,
        sourceFeatureId: precinctSeed.sourceFeatureId,
        sourceUpdatedAt: precinctSeed.sourceUpdatedAt ?? null,
        ...(sourcePayload === undefined ? {} : { sourcePayload }),
      };

      await client.precinct.upsert({
        where: {
          electionId_sourceDataset_sourceFeatureId: {
            electionId,
            sourceDataset: precinctSeed.sourceDataset,
            sourceFeatureId: precinctSeed.sourceFeatureId,
          },
        },
        update: updateData,
        create: createData,
      });

      precinctCount += 1;
    }
  }

  return {
    districtCount,
    precinctCount,
  };
}

export async function bootstrapDatabase(
  client: BootstrapDbClient,
  options: BootstrapDatabaseOptions = {},
): Promise<BootstrapDatabaseResult> {
  const election = await ensureElection(client, options.electionSeed ?? DEFAULT_ELECTION_SEED);
  const fixtureCounts = options.includeLocalFixtures
    ? await seedBootstrapFixtures(client, election.id)
    : {
        districtCount: 0,
        precinctCount: 0,
      };

  return {
    electionId: election.id,
    districtCount: fixtureCounts.districtCount,
    precinctCount: fixtureCounts.precinctCount,
  };
}
