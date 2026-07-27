import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { getPrismaClient } from "@/server/db/client";

type PublicRegistrationPrismaClient = Pick<PrismaClient, "election" | "district" | "precinct">;

const AVAILABLE_PRECINCT_ORDER_BY: Prisma.PrecinctOrderByWithRelationInput[] = [
  {
    precinctNumber: "asc",
  },
  {
    id: "asc",
  },
];

const AVAILABLE_PRECINCT_SELECT = {
  id: true,
  precinctNumber: true,
  pollingPlaceName: true,
  pollingPlaceAddress: true,
} satisfies Prisma.PrecinctSelect;

const AVAILABLE_DISTRICT_SELECT = {
  id: true,
  name: true,
  slug: true,
  precincts: {
    select: AVAILABLE_PRECINCT_SELECT,
    where: {
      applications: {
        none: {
          status: "ACTIVE",
        },
      },
    },
    orderBy: AVAILABLE_PRECINCT_ORDER_BY,
  },
} satisfies Prisma.DistrictSelect;

type AvailablePrecinctRow = Prisma.PrecinctGetPayload<{
  select: typeof AVAILABLE_PRECINCT_SELECT;
}>;

type AvailableDistrictRow = Prisma.DistrictGetPayload<{
  select: typeof AVAILABLE_DISTRICT_SELECT;
}>;

type CurrentElectionRow = Prisma.ElectionGetPayload<{
  select: {
    id: true;
    slug: true;
    name: true;
    year: true;
  };
}>;

export interface PublicElectionSummary {
  id: string;
  slug: string;
  name: string;
  year: number;
}

export interface PublicPrecinctOption {
  id: string;
  precinctNumber: string;
  pollingPlaceName: string | null;
  pollingPlaceAddress: string;
  label: string;
}

export interface PublicDistrictOption {
  id: string;
  name: string;
  slug: string;
  availablePrecinctCount: number;
  precincts: PublicPrecinctOption[];
  label: string;
}

export interface PublicRegistrationReadModel {
  election: PublicElectionSummary | null;
  districts: PublicDistrictOption[];
  selectedDistrictId: string | null;
  precincts: PublicPrecinctOption[];
  selectedPrecinctId: string | null;
  selectedPrecinct: PublicPrecinctOption | null;
}

function mapElection(row: CurrentElectionRow): PublicElectionSummary {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    year: row.year,
  };
}

export function formatPrecinctLabel(
  precinctNumber: string,
  pollingPlaceName: string | null,
): string {
  if (pollingPlaceName) {
    return `${precinctNumber} · ${pollingPlaceName}`;
  }

  return precinctNumber;
}

export function mapAvailablePrecinct(row: AvailablePrecinctRow): PublicPrecinctOption {
  return {
    id: row.id,
    precinctNumber: row.precinctNumber,
    pollingPlaceName: row.pollingPlaceName,
    pollingPlaceAddress: row.pollingPlaceAddress,
    label: formatPrecinctLabel(row.precinctNumber, row.pollingPlaceName),
  };
}

export function mapAvailableDistrict(row: AvailableDistrictRow): PublicDistrictOption {
  const precincts = row.precincts.map(mapAvailablePrecinct);

  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    availablePrecinctCount: precincts.length,
    precincts,
    label: `${row.name} · ${precincts.length} volných okrsků`,
  };
}

export async function getCurrentPublicElection(client: PublicRegistrationPrismaClient = getPrismaClient()) {
  const election = await client.election.findFirst({
    orderBy: [
      {
        isDefault: "desc",
      },
      {
        year: "desc",
      },
      {
        createdAt: "asc",
      },
    ],
    select: {
      id: true,
      slug: true,
      name: true,
      year: true,
    },
  });

  return election ? mapElection(election) : null;
}

async function listAvailableDistrictRows(client: PublicRegistrationPrismaClient, electionId: string) {
  return client.district.findMany({
    where: {
      electionId,
      precincts: {
        some: {
          applications: {
            none: {
              status: "ACTIVE",
            },
          },
        },
      },
    },
    orderBy: [
      {
        name: "asc",
      },
      {
        id: "asc",
      },
    ],
    select: AVAILABLE_DISTRICT_SELECT,
  });
}

export async function listAvailableDistricts(
  client: PublicRegistrationPrismaClient = getPrismaClient(),
  electionId?: string,
) {
  const resolvedElectionId = electionId ?? (await getCurrentPublicElection(client))?.id ?? null;

  if (!resolvedElectionId) {
    return [];
  }

  const rows = await listAvailableDistrictRows(client, resolvedElectionId);

  return rows.map(mapAvailableDistrict);
}

export async function listAvailablePrecincts(
  client: PublicRegistrationPrismaClient = getPrismaClient(),
  electionId?: string,
  districtId?: string,
) {
  const resolvedElectionId = electionId ?? (await getCurrentPublicElection(client))?.id ?? null;

  if (!resolvedElectionId || !districtId) {
    return [];
  }

  const district = await client.district.findFirst({
    where: {
      id: districtId,
      electionId: resolvedElectionId,
      precincts: {
        some: {
          applications: {
            none: {
              status: "ACTIVE",
            },
          },
        },
      },
    },
    select: AVAILABLE_DISTRICT_SELECT,
  });

  if (!district) {
    return [];
  }

  return district.precincts.map(mapAvailablePrecinct);
}

export async function getPublicRegistrationReadModel(
  client: PublicRegistrationPrismaClient = getPrismaClient(),
): Promise<PublicRegistrationReadModel> {
  const election = await getCurrentPublicElection(client);

  if (!election) {
    return {
      election: null,
      districts: [],
      selectedDistrictId: null,
      precincts: [],
      selectedPrecinctId: null,
      selectedPrecinct: null,
    };
  }

  const districts = await listAvailableDistricts(client, election.id);
  const selectedDistrict = districts[0] ?? null;
  const precincts = selectedDistrict?.precincts ?? [];
  const selectedPrecinct = precincts[0] ?? null;

  return {
    election,
    districts,
    selectedDistrictId: selectedDistrict?.id ?? null,
    precincts,
    selectedPrecinctId: selectedPrecinct?.id ?? null,
    selectedPrecinct,
  };
}
