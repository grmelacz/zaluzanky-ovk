import type { Prisma, PrismaClient } from "../../generated/prisma/client";

type BootstrapDbClient = Pick<
  PrismaClient,
  "election" | "cityQuarter" | "pollingPlace" | "precinct"
>;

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
  pollingPlaceCount: number;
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
  {
    slug: "zabovresky",
    name: "Žabovřesky",
    externalId: "local-zabovresky",
    precincts: [
      {
        precinctNumber: "1101",
        pollingPlaceName: "Žabovřeská radnice",
        pollingPlaceAddress: "Horova 28, Brno",
        sourceDataset: "local-bootstrap",
        sourceFeatureId: "test-precinct-1101",
      },
      {
        precinctNumber: "1102",
        pollingPlaceName: "ZŠ Jana Babáka",
        pollingPlaceAddress: "Jana Babáka 1, Brno",
        sourceDataset: "local-bootstrap",
        sourceFeatureId: "test-precinct-1102",
      },
      {
        precinctNumber: "1103",
        pollingPlaceName: "Kulturní dům Rubín",
        pollingPlaceAddress: "Makovského náměstí 3, Brno",
        sourceDataset: "local-bootstrap",
        sourceFeatureId: "test-precinct-1103",
      },
    ],
  },
  {
    slug: "kralovo-pole",
    name: "Královo Pole",
    externalId: "local-kralovo-pole",
    precincts: [
      {
        precinctNumber: "1201",
        pollingPlaceName: "Semilasso",
        pollingPlaceAddress: "Palackého třída 126, Brno",
        sourceDataset: "local-bootstrap",
        sourceFeatureId: "test-precinct-1201",
      },
      {
        precinctNumber: "1202",
        pollingPlaceName: "ZŠ Slovanské náměstí",
        pollingPlaceAddress: "Slovanské náměstí 2, Brno",
        sourceDataset: "local-bootstrap",
        sourceFeatureId: "test-precinct-1202",
      },
      {
        precinctNumber: "1203",
        pollingPlaceName: "Sportovní hala Vodova",
        pollingPlaceAddress: "Vodova 108, Brno",
        sourceDataset: "local-bootstrap",
        sourceFeatureId: "test-precinct-1203",
      },
    ],
  },
  {
    slug: "kohoutovice",
    name: "Kohoutovice",
    externalId: "local-kohoutovice",
    precincts: [
      {
        precinctNumber: "1301",
        pollingPlaceName: "ZŠ Pavlovská",
        pollingPlaceAddress: "Pavlovská 16, Brno",
        sourceDataset: "local-bootstrap",
        sourceFeatureId: "test-precinct-1301",
      },
      {
        precinctNumber: "1302",
        pollingPlaceName: "Středisko volného času",
        pollingPlaceAddress: "Voříškova 7, Brno",
        sourceDataset: "local-bootstrap",
        sourceFeatureId: "test-precinct-1302",
      },
      {
        precinctNumber: "1303",
        pollingPlaceName: "ZŠ Chalabalova",
        pollingPlaceAddress: "Chalabalova 2, Brno",
        sourceDataset: "local-bootstrap",
        sourceFeatureId: "test-precinct-1303",
      },
    ],
  },
];

export async function ensureElection(
  client: BootstrapDbClient,
  seed: ElectionSeed,
) {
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
  let pollingPlaceCount = 0;
  let precinctCount = 0;

  for (const districtSeed of districtSeeds) {
    const cityQuarter = await client.cityQuarter.upsert({
      where: {
        electionId_normalizedKey: {
          electionId,
          normalizedKey: districtSeed.slug,
        },
      },
      update: { name: districtSeed.name },
      create: {
        electionId,
        normalizedKey: districtSeed.slug,
        name: districtSeed.name,
      },
      select: { id: true },
    });
    for (const precinctSeed of districtSeed.precincts) {
      const pollingPlace = await client.pollingPlace.upsert({
        where: {
          electionId_name_address: {
            electionId,
            name: precinctSeed.pollingPlaceName ?? "Volební místo",
            address: precinctSeed.pollingPlaceAddress,
          },
        },
        update: { cityQuarterId: cityQuarter.id },
        create: {
          electionId,
          cityQuarterId: cityQuarter.id,
          name: precinctSeed.pollingPlaceName ?? "Volební místo",
          address: precinctSeed.pollingPlaceAddress,
        },
        select: { id: true },
      });
      const sourcePayload = precinctSeed.sourcePayload;

      const updateData = {
        pollingPlaceId: pollingPlace.id,
        precinctNumber: precinctSeed.precinctNumber,
        sourceUpdatedAt: precinctSeed.sourceUpdatedAt ?? null,
        ...(sourcePayload === undefined ? {} : { sourcePayload }),
      };

      const createData = {
        electionId,
        pollingPlaceId: pollingPlace.id,
        precinctNumber: precinctSeed.precinctNumber,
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

      pollingPlaceCount += 1;
      precinctCount += 1;
    }
  }

  return {
    pollingPlaceCount,
    precinctCount,
  };
}

export async function bootstrapDatabase(
  client: BootstrapDbClient,
  options: BootstrapDatabaseOptions = {},
): Promise<BootstrapDatabaseResult> {
  const election = await ensureElection(
    client,
    options.electionSeed ?? DEFAULT_ELECTION_SEED,
  );
  const fixtureCounts = options.includeLocalFixtures
    ? await seedBootstrapFixtures(client, election.id)
    : {
        pollingPlaceCount: 0,
        precinctCount: 0,
      };

  return {
    electionId: election.id,
    pollingPlaceCount: fixtureCounts.pollingPlaceCount,
    precinctCount: fixtureCounts.precinctCount,
  };
}
