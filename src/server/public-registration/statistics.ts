import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { getMunicipalPartForPrecinctNumber } from "@/lib/brno-municipal-parts";
import { getPrismaClient } from "@/server/db/client";
import { getCurrentPublicElection } from "@/server/public-registration/availability";

export interface PublicElectionStatistics {
  election: { id: string; name: string; year: number } | null;
  municipalPartCount: number;
  pollingPlaceCount: number;
  precinctCount: number;
  activePrecinctCount: number;
  freePrecinctCount: number;
}

function municipalPartCode(precinct: {
  precinctNumber: string;
  sourcePayload: Prisma.JsonValue | null;
}) {
  const payload = precinct.sourcePayload;
  const sourceNumber =
    payload &&
    typeof payload === "object" &&
    !Array.isArray(payload) &&
    "voc" in payload &&
    typeof payload.voc === "string"
      ? payload.voc
      : precinct.precinctNumber;
  return getMunicipalPartForPrecinctNumber(sourceNumber)?.code;
}

/** Uses the same ACTIVE reservation definition as public availability. */
export async function getPublicElectionStatistics(
  prisma: PrismaClient = getPrismaClient(),
): Promise<PublicElectionStatistics> {
  const election = await getCurrentPublicElection(prisma);
  if (!election)
    return {
      election: null,
      municipalPartCount: 0,
      pollingPlaceCount: 0,
      precinctCount: 0,
      activePrecinctCount: 0,
      freePrecinctCount: 0,
    };
  const [pollingPlaceCount, precinctCount, activePrecinctCount, precincts] =
    await Promise.all([
      prisma.pollingPlace.count({ where: { electionId: election.id } }),
      prisma.precinct.count({ where: { electionId: election.id } }),
      prisma.precinct.count({
        where: {
          electionId: election.id,
          applications: { some: { status: "ACTIVE" } },
        },
      }),
      prisma.precinct.findMany({
        where: { electionId: election.id },
        select: { precinctNumber: true, sourcePayload: true },
      }),
    ]);
  return {
    election: { id: election.id, name: election.name, year: election.year },
    municipalPartCount: new Set(
      precincts
        .map(municipalPartCode)
        .filter((code): code is string => Boolean(code)),
    ).size,
    pollingPlaceCount,
    precinctCount,
    activePrecinctCount,
    freePrecinctCount: precinctCount - activePrecinctCount,
  };
}
