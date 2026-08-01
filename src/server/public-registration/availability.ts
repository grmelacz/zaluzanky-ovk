import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { getPrismaClient } from "@/server/db/client";

type PublicRegistrationPrismaClient = Pick<PrismaClient, "election" | "cityQuarter" | "pollingPlace">;

const collator = new Intl.Collator("cs-CZ", { usage: "sort", sensitivity: "variant", numeric: false });

export interface PublicElectionSummary { id: string; slug: string; name: string; year: number }
export interface PublicPrecinctOption { id: string; precinctNumber: string; label: string }
export interface PublicPollingPlaceOption {
  id: string; name: string; address: string; availablePrecinctCount: number;
  precincts: PublicPrecinctOption[]; label: string;
}
export interface PublicCityQuarterOption {
  id: string; name: string; pollingPlaces: PublicPollingPlaceOption[];
}
export interface PublicRegistrationReadModel {
  election: PublicElectionSummary | null;
  cityQuarters: PublicCityQuarterOption[];
  /** Backward-compatible flat read data for public route handlers. */
  pollingPlaces: PublicPollingPlaceOption[];
  selectedPollingPlaceId: string | null;
  precincts: PublicPrecinctOption[];
  selectedPrecinctId: string | null;
  selectedPrecinct: PublicPrecinctOption | null;
}

function compareText(left: string, right: string): number {
  return collator.compare(left, right) || (left < right ? -1 : left > right ? 1 : 0);
}

export function comparePrecinctNumbers(left: PublicPrecinctOption, right: PublicPrecinctOption): number {
  const leftDecimal = /^\d+$/u.test(left.precinctNumber);
  const rightDecimal = /^\d+$/u.test(right.precinctNumber);
  if (leftDecimal && rightDecimal) {
    const numeric = BigInt(left.precinctNumber) < BigInt(right.precinctNumber) ? -1 : BigInt(left.precinctNumber) > BigInt(right.precinctNumber) ? 1 : 0;
    return numeric || compareText(left.precinctNumber, right.precinctNumber) || compareText(left.id, right.id);
  }
  if (leftDecimal !== rightDecimal) return leftDecimal ? -1 : 1;
  return compareText(left.precinctNumber, right.precinctNumber) || compareText(left.id, right.id);
}

export function mapAvailablePrecinct(row: { id: string; precinctNumber: string }): PublicPrecinctOption {
  return { id: row.id, precinctNumber: row.precinctNumber, label: row.precinctNumber };
}

export function mapAvailablePollingPlace(row: { id: string; name: string; address: string; precincts: Array<{ id: string; precinctNumber: string }> }): PublicPollingPlaceOption {
  const precincts = row.precincts.map(mapAvailablePrecinct).sort(comparePrecinctNumbers);
  return { id: row.id, name: row.name, address: row.address, availablePrecinctCount: precincts.length, precincts, label: `${row.name} — ${row.address}` };
}

export function mapAvailableCityQuarters(rows: Array<{ id: string; name: string; pollingPlaces: Array<{ id: string; name: string; address: string; precincts: Array<{ id: string; precinctNumber: string }> }> }>): PublicCityQuarterOption[] {
  return rows.map((quarter) => ({
    id: quarter.id,
    name: quarter.name,
    pollingPlaces: quarter.pollingPlaces.map(mapAvailablePollingPlace).filter((place) => place.precincts.length > 0).sort((left, right) => compareText(left.label, right.label) || compareText(left.id, right.id)),
  })).filter((quarter) => quarter.pollingPlaces.length > 0).sort((left, right) => compareText(left.name, right.name) || compareText(left.id, right.id));
}

export async function getCurrentPublicElection(client: Pick<PrismaClient, "election"> = getPrismaClient()) {
  return client.election.findFirst({ orderBy: [{ isDefault: "desc" }, { year: "desc" }, { createdAt: "asc" }], select: { id: true, slug: true, name: true, year: true } });
}

export async function getPublicRegistrationReadModel(client: PublicRegistrationPrismaClient = getPrismaClient()): Promise<PublicRegistrationReadModel> {
  const election = await getCurrentPublicElection(client);
  if (!election) return { election: null, cityQuarters: [], pollingPlaces: [], selectedPollingPlaceId: null, precincts: [], selectedPrecinctId: null, selectedPrecinct: null };
  const rows = await client.cityQuarter.findMany({
    where: { electionId: election.id },
    select: {
      id: true, name: true,
      pollingPlaces: {
        select: { id: true, name: true, address: true, precincts: { where: { applications: { none: { status: "ACTIVE" } } }, select: { id: true, precinctNumber: true } } },
      },
    },
  });
  const cityQuarters = mapAvailableCityQuarters(rows);
  const pollingPlaces = cityQuarters.flatMap((quarter) => quarter.pollingPlaces);
  const selectedPollingPlace = pollingPlaces[0] ?? null;
  const precincts = selectedPollingPlace?.precincts ?? [];
  const selectedPrecinct = precincts[0] ?? null;
  return { election, cityQuarters, pollingPlaces, selectedPollingPlaceId: selectedPollingPlace?.id ?? null, precincts, selectedPrecinctId: selectedPrecinct?.id ?? null, selectedPrecinct };
}

export async function listAvailablePollingPlaces(client: PublicRegistrationPrismaClient = getPrismaClient(), electionId?: string) {
  const resolvedElectionId = electionId ?? (await getCurrentPublicElection(client))?.id;
  if (!resolvedElectionId) return [];
  const rows = await client.pollingPlace.findMany({
    where: { electionId: resolvedElectionId, precincts: { some: { applications: { none: { status: "ACTIVE" } } } } },
    select: { id: true, name: true, address: true, precincts: { where: { applications: { none: { status: "ACTIVE" } } }, select: { id: true, precinctNumber: true } } },
  });
  return rows.map(mapAvailablePollingPlace).filter((place) => place.precincts.length > 0).sort((left, right) => compareText(left.label, right.label) || compareText(left.id, right.id));
}

export async function listAvailablePrecincts(client: PublicRegistrationPrismaClient = getPrismaClient(), electionId?: string, pollingPlaceId?: string) {
  const places = await listAvailablePollingPlaces(client, electionId);
  return places.find((place) => place.id === pollingPlaceId)?.precincts ?? [];
}
