import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { getPrismaClient } from "@/server/db/client";

type PublicRegistrationPrismaClient = Pick<
  PrismaClient,
  "election" | "pollingPlace" | "precinct"
>;

const AVAILABLE_PRECINCT_SELECT = {
  id: true,
  precinctNumber: true,
} satisfies Prisma.PrecinctSelect;

const AVAILABLE_POLLING_PLACE_SELECT = {
  id: true,
  name: true,
  address: true,
  precincts: {
    select: AVAILABLE_PRECINCT_SELECT,
    where: { applications: { none: { status: "ACTIVE" } } },
    orderBy: [{ precinctNumber: "asc" }, { id: "asc" }],
  },
} satisfies Prisma.PollingPlaceSelect;

type AvailablePrecinctRow = Prisma.PrecinctGetPayload<{
  select: typeof AVAILABLE_PRECINCT_SELECT;
}>;
type AvailablePollingPlaceRow = Prisma.PollingPlaceGetPayload<{
  select: typeof AVAILABLE_POLLING_PLACE_SELECT;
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
  label: string;
}

export interface PublicPollingPlaceOption {
  id: string;
  name: string;
  address: string;
  availablePrecinctCount: number;
  precincts: PublicPrecinctOption[];
  label: string;
}

export interface PublicRegistrationReadModel {
  election: PublicElectionSummary | null;
  pollingPlaces: PublicPollingPlaceOption[];
  selectedPollingPlaceId: string | null;
  precincts: PublicPrecinctOption[];
  selectedPrecinctId: string | null;
  selectedPrecinct: PublicPrecinctOption | null;
}

export function mapAvailablePrecinct(
  row: AvailablePrecinctRow,
): PublicPrecinctOption {
  return { id: row.id, precinctNumber: row.precinctNumber, label: row.precinctNumber };
}

export function mapAvailablePollingPlace(
  row: AvailablePollingPlaceRow,
): PublicPollingPlaceOption {
  const precincts = row.precincts.map(mapAvailablePrecinct);
  return {
    id: row.id,
    name: row.name,
    address: row.address,
    availablePrecinctCount: precincts.length,
    precincts,
    label: `${row.name} — ${row.address}`,
  };
}

export async function getCurrentPublicElection(
  client: PublicRegistrationPrismaClient = getPrismaClient(),
) {
  return client.election.findFirst({
    orderBy: [
      { isDefault: "desc" },
      { year: "desc" },
      { createdAt: "asc" },
    ],
    select: { id: true, slug: true, name: true, year: true },
  });
}

export async function listAvailablePollingPlaces(
  client: PublicRegistrationPrismaClient = getPrismaClient(),
  electionId?: string,
) {
  const resolvedElectionId =
    electionId ?? (await getCurrentPublicElection(client))?.id ?? null;
  if (!resolvedElectionId) return [];
  const rows = await client.pollingPlace.findMany({
    where: {
      electionId: resolvedElectionId,
      precincts: { some: { applications: { none: { status: "ACTIVE" } } } },
    },
    orderBy: [{ name: "asc" }, { address: "asc" }, { id: "asc" }],
    select: AVAILABLE_POLLING_PLACE_SELECT,
  });
  return rows.map(mapAvailablePollingPlace);
}

export async function listAvailablePrecincts(
  client: PublicRegistrationPrismaClient = getPrismaClient(),
  electionId?: string,
  pollingPlaceId?: string,
) {
  const resolvedElectionId =
    electionId ?? (await getCurrentPublicElection(client))?.id ?? null;
  if (!resolvedElectionId || !pollingPlaceId) return [];
  const pollingPlace = await client.pollingPlace.findFirst({
    where: {
      id: pollingPlaceId,
      electionId: resolvedElectionId,
      precincts: { some: { applications: { none: { status: "ACTIVE" } } } },
    },
    select: AVAILABLE_POLLING_PLACE_SELECT,
  });
  return pollingPlace?.precincts.map(mapAvailablePrecinct) ?? [];
}

export async function getPublicRegistrationReadModel(
  client: PublicRegistrationPrismaClient = getPrismaClient(),
): Promise<PublicRegistrationReadModel> {
  const election = await getCurrentPublicElection(client);
  if (!election) {
    return {
      election: null,
      pollingPlaces: [],
      selectedPollingPlaceId: null,
      precincts: [],
      selectedPrecinctId: null,
      selectedPrecinct: null,
    };
  }
  const pollingPlaces = await listAvailablePollingPlaces(client, election.id);
  const selectedPollingPlace = pollingPlaces[0] ?? null;
  const precincts = selectedPollingPlace?.precincts ?? [];
  const selectedPrecinct = precincts[0] ?? null;
  return {
    election,
    pollingPlaces,
    selectedPollingPlaceId: selectedPollingPlace?.id ?? null,
    precincts,
    selectedPrecinctId: selectedPrecinct?.id ?? null,
    selectedPrecinct,
  };
}
