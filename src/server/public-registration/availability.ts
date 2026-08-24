import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { getMunicipalPartForPrecinctNumber } from "@/lib/brno-municipal-parts";
import { getPrismaClient } from "@/server/db/client";

type PublicRegistrationPrismaClient = Pick<
  PrismaClient,
  "election" | "cityQuarter" | "pollingPlace"
>;

const collator = new Intl.Collator("cs-CZ", {
  usage: "sort",
  sensitivity: "variant",
  numeric: false,
});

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
  available: boolean;
}
export interface PublicPollingPlaceOption {
  id: string;
  name: string;
  address: string;
  availablePrecinctCount: number;
  precincts: PublicPrecinctOption[];
  label: string;
}
export interface PublicCityQuarterOption {
  id: string;
  name: string;
  pollingPlaces: PublicPollingPlaceOption[];
}
export interface PublicMunicipalPartOption {
  code: string;
  slug: string;
  name: string;
  senateDistrict2026: number | null;
  pollingPlaces: PublicPollingPlaceOption[];
}
export interface PublicRegistrationReadModel {
  election: PublicElectionSummary | null;
  municipalParts: PublicMunicipalPartOption[];
  /** Backward-compatible flat read data for public route handlers. */
  pollingPlaces: PublicPollingPlaceOption[];
  selectedPollingPlaceId: string | null;
  precincts: PublicPrecinctOption[];
  selectedPrecinctId: string | null;
  selectedPrecinct: PublicPrecinctOption | null;
}

function compareText(left: string, right: string): number {
  return (
    collator.compare(left, right) || (left < right ? -1 : left > right ? 1 : 0)
  );
}

export function comparePrecinctNumbers(
  left: PublicPrecinctOption,
  right: PublicPrecinctOption,
): number {
  const leftDecimal = /^\d+$/u.test(left.precinctNumber);
  const rightDecimal = /^\d+$/u.test(right.precinctNumber);
  if (leftDecimal && rightDecimal) {
    const numeric =
      BigInt(left.precinctNumber) < BigInt(right.precinctNumber)
        ? -1
        : BigInt(left.precinctNumber) > BigInt(right.precinctNumber)
          ? 1
          : 0;
    return (
      numeric ||
      compareText(left.precinctNumber, right.precinctNumber) ||
      compareText(left.id, right.id)
    );
  }
  if (leftDecimal !== rightDecimal) return leftDecimal ? -1 : 1;
  return (
    compareText(left.precinctNumber, right.precinctNumber) ||
    compareText(left.id, right.id)
  );
}

export function mapAvailablePrecinct(row: {
  id: string;
  precinctNumber: string;
  activeApplicationCount?: number;
  _count?: { applications: number };
}): PublicPrecinctOption {
  const available =
    (row.activeApplicationCount ?? row._count?.applications ?? 0) === 0;
  return {
    id: row.id,
    precinctNumber: row.precinctNumber,
    label: available
      ? row.precinctNumber
      : `${row.precinctNumber} (nelze vybrat, již obsazen)`,
    available,
  };
}

export function mapAvailablePollingPlace(row: {
  id: string;
  name: string;
  address: string;
  precincts: Array<{
    id: string;
    precinctNumber: string;
    activeApplicationCount?: number;
    _count?: { applications: number };
  }>;
}): PublicPollingPlaceOption {
  const precincts = row.precincts
    .map(mapAvailablePrecinct)
    .sort(comparePrecinctNumbers);
  return {
    id: row.id,
    name: row.name,
    address: row.address,
    availablePrecinctCount: precincts.filter((precinct) => precinct.available)
      .length,
    precincts,
    label: `${row.name} — ${row.address}`,
  };
}

export function mapAvailableCityQuarters(
  rows: Array<{
    id: string;
    name: string;
    pollingPlaces: Array<{
      id: string;
      name: string;
      address: string;
      precincts: Array<{
        id: string;
        precinctNumber: string;
        activeApplicationCount?: number;
        _count?: { applications: number };
      }>;
    }>;
  }>,
): PublicCityQuarterOption[] {
  return rows
    .map((quarter) => ({
      id: quarter.id,
      name: quarter.name,
      pollingPlaces: quarter.pollingPlaces
        .map(mapAvailablePollingPlace)
        .sort(
          (left, right) =>
            compareText(left.label, right.label) ||
            compareText(left.id, right.id),
        ),
    }))
    .sort(
      (left, right) =>
        compareText(left.name, right.name) || compareText(left.id, right.id),
    );
}

type MunicipalPartRow = {
  id: string;
  name: string;
  pollingPlaces: Array<{
    id: string;
    name: string;
    address: string;
    precincts: Array<{
      id: string;
      precinctNumber: string;
      sourcePayload: Prisma.JsonValue | null;
      _count?: { applications: number };
    }>;
  }>;
};

function sourcePrecinctNumber(payload: Prisma.JsonValue | null): string | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload))
    return null;
  const value = payload.voc;
  return typeof value === "string" && /^\d+$/u.test(value) ? value : null;
}

/** A place can occur in more than one part; each presentation node contains only that part's precincts. */
export function mapAvailableMunicipalParts(
  rows: MunicipalPartRow[],
): PublicMunicipalPartOption[] {
  const groups = new Map<string, PublicMunicipalPartOption>();
  for (const quarter of rows) {
    for (const place of quarter.pollingPlaces) {
      const byPart = new Map<
        string,
        Array<{
          id: string;
          precinctNumber: string;
          activeApplicationCount?: number;
          _count?: { applications: number };
        }>
      >();
      for (const precinct of place.precincts) {
        const part = getMunicipalPartForPrecinctNumber(
          sourcePrecinctNumber(precinct.sourcePayload) ??
            precinct.precinctNumber,
        );
        if (!part) continue;
        const precincts = byPart.get(part.code) ?? [];
        precincts.push({
          id: precinct.id,
          precinctNumber: precinct.precinctNumber,
          _count: precinct._count ?? { applications: 0 },
        });
        byPart.set(part.code, precincts);
      }
      for (const [code, precincts] of byPart) {
        const part = getMunicipalPartForPrecinctNumber(`${code}000`);
        if (!part) continue;
        const group = groups.get(code) ?? {
          code,
          slug: part.slug,
          name: part.name,
          senateDistrict2026: part.senateDistrict2026,
          pollingPlaces: [],
        };
        group.pollingPlaces.push(
          mapAvailablePollingPlace({
            id: place.id,
            name: place.name,
            address: place.address,
            precincts,
          }),
        );
        groups.set(code, group);
      }
    }
  }
  return [...groups.values()]
    .map((part) => ({
      ...part,
      pollingPlaces: part.pollingPlaces.sort(
        (a, b) => compareText(a.label, b.label) || compareText(a.id, b.id),
      ),
    }))
    .sort((a, b) => compareText(a.name, b.name) || compareText(a.code, b.code));
}

export async function getCurrentPublicElection(
  client: Pick<PrismaClient, "election"> = getPrismaClient(),
) {
  return client.election.findFirst({
    orderBy: [{ isDefault: "desc" }, { year: "desc" }, { createdAt: "asc" }],
    select: { id: true, slug: true, name: true, year: true },
  });
}

export async function getPublicRegistrationReadModel(
  client: PublicRegistrationPrismaClient = getPrismaClient(),
): Promise<PublicRegistrationReadModel> {
  const election = await getCurrentPublicElection(client);
  if (!election)
    return {
      election: null,
      municipalParts: [],
      pollingPlaces: [],
      selectedPollingPlaceId: null,
      precincts: [],
      selectedPrecinctId: null,
      selectedPrecinct: null,
    };
  const rows = await client.cityQuarter.findMany({
    where: { electionId: election.id },
    select: {
      id: true,
      name: true,
      pollingPlaces: {
        select: {
          id: true,
          name: true,
          address: true,
          precincts: {
            select: {
              id: true,
              precinctNumber: true,
              sourcePayload: true,
              _count: {
                select: { applications: { where: { status: "ACTIVE" } } },
              },
            },
          },
        },
      },
    },
  });
  const municipalParts = mapAvailableMunicipalParts(rows);
  const pollingPlaces = municipalParts.flatMap((part) => part.pollingPlaces);
  const selectedPollingPlace = pollingPlaces[0] ?? null;
  const precincts = selectedPollingPlace?.precincts ?? [];
  const selectedPrecinct =
    precincts.find((precinct) => precinct.available) ?? null;
  return {
    election,
    municipalParts,
    pollingPlaces,
    selectedPollingPlaceId: selectedPollingPlace?.id ?? null,
    precincts,
    selectedPrecinctId: selectedPrecinct?.id ?? null,
    selectedPrecinct,
  };
}

export async function listAvailablePollingPlaces(
  client: PublicRegistrationPrismaClient = getPrismaClient(),
  electionId?: string,
) {
  const resolvedElectionId =
    electionId ?? (await getCurrentPublicElection(client))?.id;
  if (!resolvedElectionId) return [];
  const rows = await client.pollingPlace.findMany({
    where: {
      electionId: resolvedElectionId,
    },
    select: {
      id: true,
      name: true,
      address: true,
      precincts: {
        select: {
          id: true,
          precinctNumber: true,
          _count: {
            select: { applications: { where: { status: "ACTIVE" } } },
          },
        },
      },
    },
  });
  return rows
    .map(mapAvailablePollingPlace)
    .sort(
      (left, right) =>
        compareText(left.label, right.label) || compareText(left.id, right.id),
    );
}

export async function listAvailablePrecincts(
  client: PublicRegistrationPrismaClient = getPrismaClient(),
  electionId?: string,
  pollingPlaceId?: string,
) {
  const places = await listAvailablePollingPlaces(client, electionId);
  return (
    places
      .find((place) => place.id === pollingPlaceId)
      ?.precincts.filter((precinct) => precinct.available) ?? []
  );
}
