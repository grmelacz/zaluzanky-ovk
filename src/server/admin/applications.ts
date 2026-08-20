import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import {
  ADMIN_APPLICATION_PAGE_SIZE,
  adminApplicationListSchema,
  releaseApplicationSchema,
  type AdminApplicationListInput,
  type AdminApplicationStatusFilter,
} from "@/lib/validation/admin-applications";
import { createRuntimeLookupHash } from "@/server/crypto/lookup-hash";
import { getMunicipalPartForPrecinctNumber } from "@/lib/brno-municipal-parts";
import { getPrismaClient } from "@/server/db/client";
import { getServerEnv, type ServerEnv } from "@/server/config/env";
import { getCurrentPublicElection } from "@/server/public-registration/availability";
import {
  ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY,
  EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION,
} from "@/server/email/outbox-payload";

type AdminApplicationPrisma = PrismaClient;

export interface AdminApplicationListItem {
  id: string;
  status: "ACTIVE" | "RELEASED";
  createdAt: Date;
  releasedAt: Date | null;
  precinctNumber: string;
  pollingPlace: {
    id: string;
    name: string;
    address: string;
    municipalPart: { code: string; name: string } | null;
  };
}

export interface AdminApplicationListResult {
  election: {
    id: string;
    name: string;
    year: number;
  } | null;
  municipalParts: Array<{ code: string; name: string }>;
  pollingPlaces: Array<{
    id: string;
    name: string;
    address: string;
    municipalPartCodes: string[];
  }>;
  items: AdminApplicationListItem[];
  nextCursor: string | null;
  filters: AdminApplicationListInput;
  lookupError: string | null;
}

export interface AdminApplicationDetail {
  id: string;
  status: "ACTIVE" | "RELEASED";
  createdAt: Date;
  releasedAt: Date | null;
  releaseReason: string | null;
  precinct: {
    id: string;
    precinctNumber: string;
    pollingPlace: {
      id: string;
      name: string;
      address: string;
      municipalPart: { code: string; name: string } | null;
    };
  };
}

export interface AdminApplicationStats {
  election: { id: string; name: string; year: number } | null;
  occupiedPrecincts: number;
  freePrecincts: number;
  pollingPlaces: Array<{
    id: string;
    name: string;
    address: string;
    municipalPart: { code: string; name: string } | null;
    occupiedPrecincts: number;
    freePrecincts: number;
    totalPrecincts: number;
  }>;
}

export type ReleaseAdminApplicationResult =
  | { ok: true }
  | {
      ok: false;
      reason: "validation_error" | "not_found_or_released" | "unauthorized";
      message: string;
    };

interface LookupFilter {
  emailHash?: string;
  phoneHash?: string;
}

export async function listAdminApplications(
  input: unknown,
  options: { prisma?: AdminApplicationPrisma; env?: ServerEnv } = {},
): Promise<AdminApplicationListResult> {
  const parsed = adminApplicationListSchema.safeParse(input);
  const filters = parsed.success
    ? { ...parsed.data, status: parsed.data.status ?? "ALL" }
    : { status: "ALL" as const, pageSize: ADMIN_APPLICATION_PAGE_SIZE };
  const prisma = options.prisma ?? getPrismaClient();
  const env = options.env ?? getServerEnv();
  const election = await getCurrentPublicElection(prisma);

  if (!election) {
    return emptyApplicationList(filters);
  }

  const pollingPlaces = await prisma.pollingPlace.findMany({
    where: { electionId: election.id },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: {
      id: true,
      name: true,
      address: true,
      precincts: { select: { precinctNumber: true, sourcePayload: true } },
    },
  });
  const municipalParts = [
    ...new Map(
      pollingPlaces
        .flatMap((place) => place.precincts.map(municipalPartForPrecinct))
        .filter((part): part is NonNullable<typeof part> => part !== null)
        .map((part) => [part.code, part]),
    ).values(),
  ].sort(compareMunicipalParts);
  const presentationPollingPlaces = pollingPlaces.map((place) => ({
    ...place,
    municipalPartCodes: [
      ...new Set(
        place.precincts
          .map((precinct) => municipalPartForPrecinct(precinct)?.code)
          .filter((code): code is string => code !== undefined),
      ),
    ].sort(),
  }));
  const pollingPlace = filters.pollingPlaceId
    ? presentationPollingPlaces.find(
        (place) => place.id === filters.pollingPlaceId,
      )
    : undefined;
  const pollingPlaceId = pollingPlace?.id;
  const filterInvalid =
    (!!filters.municipalPartCode &&
      !municipalParts.some(
        (part) => part.code === filters.municipalPartCode,
      )) ||
    (!!filters.pollingPlaceId &&
      (!pollingPlace ||
        (!!filters.municipalPartCode &&
          !pollingPlace.municipalPartCodes.includes(
            filters.municipalPartCode,
          ))));
  const lookup =
    filters.lookupKind && filters.lookupValue
      ? resolveLookupFilter(filters.lookupKind, filters.lookupValue, env)
      : { filter: null, error: null };

  if (lookup.error || (!parsed.success && input) || filterInvalid) {
    return {
      election: { id: election.id, name: election.name, year: election.year },
      municipalParts,
      pollingPlaces: presentationPollingPlaces,
      items: [],
      nextCursor: null,
      filters: { ...filters, pollingPlaceId },
      lookupError: lookup.error ?? "Neplatný filtr aplikací.",
    };
  }

  const cursorId = decodeCursor(filters.cursor);
  if (filters.cursor && !cursorId) {
    return {
      election: { id: election.id, name: election.name, year: election.year },
      municipalParts,
      pollingPlaces: presentationPollingPlaces,
      items: [],
      nextCursor: null,
      filters: { ...filters, pollingPlaceId },
      lookupError: "Neplatný kurzor stránky.",
    };
  }

  if (cursorId) {
    const cursorApplication = await prisma.application.findFirst({
      where: { id: cursorId, electionId: election.id },
      select: { id: true },
    });
    if (!cursorApplication) {
      return {
        municipalParts,
        election: { id: election.id, name: election.name, year: election.year },
        pollingPlaces: presentationPollingPlaces,
        items: [],
        nextCursor: null,
        filters: { ...filters, pollingPlaceId },
        lookupError: "Neplatný kurzor stránky.",
      };
    }
  }

  const where: Prisma.ApplicationWhereInput = {
    electionId: election.id,
    ...(filters.applicationId ? { id: filters.applicationId } : {}),
    lookupHashVersion: env.APPLICANT_LOOKUP_HASH_VERSION,
    ...(filters.status === "ALL" ? {} : { status: filters.status }),
    ...(filters.municipalPartCode || pollingPlaceId
      ? {
          precinct: {
            pollingPlace: {
              ...(pollingPlaceId ? { id: pollingPlaceId } : {}),
            },
          },
        }
      : {}),
    ...(lookup.filter
      ? {
          OR: lookup.filter.emailHash
            ? [{ emailHash: lookup.filter.emailHash }]
            : [{ phoneHash: lookup.filter.phoneHash! }],
        }
      : {}),
  };
  const rows = await prisma.application.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
    ...(filters.municipalPartCode ? {} : { take: filters.pageSize + 1 }),
    select: {
      id: true,
      status: true,
      createdAt: true,
      releasedAt: true,
      precinct: {
        select: {
          precinctNumber: true,
          sourcePayload: true,
          pollingPlace: {
            select: {
              id: true,
              name: true,
              address: true,
            },
          },
        },
      },
    },
  });
  const matchingRows = filters.municipalPartCode
    ? rows.filter(
        (row) =>
          municipalPartForPrecinct(row.precinct)?.code ===
          filters.municipalPartCode,
      )
    : rows;
  const hasNextPage = matchingRows.length > filters.pageSize;
  const pageRows = hasNextPage ? matchingRows.slice(0, -1) : matchingRows;

  return {
    election: { id: election.id, name: election.name, year: election.year },
    municipalParts,
    pollingPlaces: presentationPollingPlaces,
    items: pageRows.map((row) => ({
      id: row.id,
      status: row.status,
      createdAt: row.createdAt,
      releasedAt: row.releasedAt,
      precinctNumber: row.precinct.precinctNumber,
      pollingPlace: {
        ...row.precinct.pollingPlace,
        municipalPart: municipalPartForPrecinct(row.precinct),
      },
    })),
    nextCursor: hasNextPage ? encodeCursor(pageRows.at(-1)!.id) : null,
    filters: { ...filters, pollingPlaceId },
    lookupError: null,
  };
}

export async function getAdminApplicationDetail(
  applicationId: string,
  options: {
    prisma?: AdminApplicationPrisma;
    env?: ServerEnv;
    actorAdminId: string;
  },
): Promise<AdminApplicationDetail | null> {
  const prisma = options.prisma ?? getPrismaClient();
  const election = await getCurrentPublicElection(prisma);

  if (!election) {
    return null;
  }

  const row = await prisma.application.findFirst({
    where: { id: applicationId, electionId: election.id },
    select: {
      id: true,
      status: true,
      createdAt: true,
      releasedAt: true,
      releaseReason: true,
      precinct: {
        select: {
          id: true,
          precinctNumber: true,
          sourcePayload: true,
          pollingPlace: {
            select: {
              id: true,
              name: true,
              address: true,
            },
          },
        },
      },
    },
  });

  if (!row) {
    return null;
  }

  await prisma.auditLog.create({
    data: {
      actorType: "ADMIN",
      actorAdminId: options.actorAdminId,
      entityType: "Application",
      entityId: row.id,
      action: "admin_application_detail_viewed",
      payloadJson: { electionId: election.id },
    },
  });

  return {
    id: row.id,
    status: row.status,
    createdAt: row.createdAt,
    releasedAt: row.releasedAt,
    releaseReason: row.releaseReason,
    precinct: {
      ...row.precinct,
      pollingPlace: {
        ...row.precinct.pollingPlace,
        municipalPart: municipalPartForPrecinct(row.precinct),
      },
    },
  };
}

export async function releaseAdminApplication(
  input: unknown,
  options: {
    prisma?: AdminApplicationPrisma;
    actorAdminId: string;
    now?: Date;
    env?: ServerEnv;
  },
): Promise<ReleaseAdminApplicationResult> {
  const parsed = releaseApplicationSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      reason: "validation_error",
      message: parsed.error.issues[0]?.message ?? "Neplatný důvod uvolnění.",
    };
  }

  const prisma = options.prisma ?? getPrismaClient();
  const now = options.now ?? new Date();
  const env = options.env ?? getServerEnv();
  const result = await prisma.$transaction(async (tx) => {
    const [election, actor] = await Promise.all([
      getCurrentPublicElection(tx),
      tx.adminUser.findFirst({
        where: { id: options.actorAdminId, isActive: true, role: "ADMIN" },
        select: { id: true },
      }),
    ]);

    if (!actor) {
      return {
        ok: false as const,
        reason: "unauthorized" as const,
        message: "Neplatné přihlašovací údaje.",
      };
    }
    if (!election) {
      return {
        ok: false as const,
        reason: "not_found_or_released" as const,
        message: "Aplikaci už nelze uvolnit.",
      };
    }

    const updated = await tx.application.updateMany({
      where: {
        id: parsed.data.applicationId,
        electionId: election.id,
        status: "ACTIVE",
      },
      data: {
        status: "RELEASED",
        releasedAt: now,
        releasedByAdminId: actor.id,
        releaseReason: parsed.data.releaseReason,
      },
    });
    if (updated.count !== 1) {
      return {
        ok: false as const,
        reason: "not_found_or_released" as const,
        message: "Aplikaci už nelze uvolnit.",
      };
    }

    await tx.auditLog.create({
      data: {
        actorType: "ADMIN",
        actorAdminId: actor.id,
        entityType: "Application",
        entityId: parsed.data.applicationId,
        action: "admin_application_released",
        payloadJson: {
          electionId: election.id,
          priorStatus: "ACTIVE",
          newStatus: "RELEASED",
        },
      },
    });

    const releasedApplication = await tx.application.findUniqueOrThrow({
      where: { id: parsed.data.applicationId },
      select: {
        precinct: {
          select: {
            precinctNumber: true,
            sourcePayload: true,
            pollingPlace: { select: { name: true, address: true } },
          },
        },
      },
    });
    const activeAdmins = await tx.adminUser.findMany({
      where: { isActive: true },
      select: { email: true },
    });
    await tx.emailOutbox.createMany({
      data: activeAdmins.map((admin) => ({
        applicationId: parsed.data.applicationId,
        templateKey: ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY,
        payloadJson: {
          schemaVersion: EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION,
          kind: ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY,
          applicationId: parsed.data.applicationId,
          to: admin.email,
          location: {
            municipalPartName:
              municipalPartForPrecinct(releasedApplication.precinct)?.name ??
              "—",
            precinctNumber: releasedApplication.precinct.precinctNumber,
            pollingPlaceName: releasedApplication.precinct.pollingPlace.name,
            pollingPlaceAddress:
              releasedApplication.precinct.pollingPlace.address,
          },
        },
      })),
    });
    return { ok: true as const };
  });

  return result;
}

export async function getAdminApplicationStats(
  prisma: AdminApplicationPrisma = getPrismaClient(),
): Promise<AdminApplicationStats> {
  const election = await getCurrentPublicElection(prisma);
  if (!election) {
    return {
      election: null,
      occupiedPrecincts: 0,
      freePrecincts: 0,
      pollingPlaces: [],
    };
  }

  const pollingPlaces = await prisma.pollingPlace.findMany({
    where: { electionId: election.id },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: {
      id: true,
      name: true,
      address: true,
      precincts: {
        select: {
          precinctNumber: true,
          sourcePayload: true,
          applications: {
            where: { status: "ACTIVE" },
            select: { id: true },
            take: 1,
          },
        },
      },
    },
  });
  const pollingPlaceStats = pollingPlaces.flatMap((pollingPlace) => {
    const byMunicipalPart = new Map<
      string,
      {
        part: { code: string; name: string };
        precincts: typeof pollingPlace.precincts;
      }
    >();
    for (const precinct of pollingPlace.precincts) {
      const part = municipalPartForPrecinct(precinct);
      if (!part) continue;
      const group = byMunicipalPart.get(part.code) ?? { part, precincts: [] };
      group.precincts.push(precinct);
      byMunicipalPart.set(part.code, group);
    }
    return [...byMunicipalPart.values()].map(({ part, precincts }) => {
      const occupiedPrecincts = precincts.filter(
        (precinct) => precinct.applications.length > 0,
      ).length;
      const totalPrecincts = precincts.length;
      return {
        id: `${pollingPlace.id}:${part.code}`,
        name: pollingPlace.name,
        address: pollingPlace.address,
        municipalPart: part,
        occupiedPrecincts,
        freePrecincts: totalPrecincts - occupiedPrecincts,
        totalPrecincts,
      };
    });
  });
  const occupiedPrecincts = pollingPlaceStats.reduce(
    (sum, pollingPlace) => sum + pollingPlace.occupiedPrecincts,
    0,
  );
  const totalPrecincts = pollingPlaceStats.reduce(
    (sum, pollingPlace) => sum + pollingPlace.totalPrecincts,
    0,
  );

  return {
    election: { id: election.id, name: election.name, year: election.year },
    occupiedPrecincts,
    freePrecincts: totalPrecincts - occupiedPrecincts,
    pollingPlaces: pollingPlaceStats,
  };
}

function emptyApplicationList(
  filters: AdminApplicationListInput,
): AdminApplicationListResult {
  return {
    election: null,
    pollingPlaces: [],
    municipalParts: [],
    items: [],
    nextCursor: null,
    filters,
    lookupError: null,
  };
}

function municipalPartForPrecinct(precinct: {
  precinctNumber: string;
  sourcePayload?: Prisma.JsonValue | null;
}): { code: string; name: string } | null {
  const payload = precinct.sourcePayload;
  const sourceNumber =
    payload &&
    typeof payload === "object" &&
    !Array.isArray(payload) &&
    typeof payload.voc === "string"
      ? payload.voc
      : precinct.precinctNumber;
  const part = getMunicipalPartForPrecinctNumber(sourceNumber);
  return part ? { code: part.code, name: part.name } : null;
}

function compareMunicipalParts(
  left: { code: string; name: string },
  right: { code: string; name: string },
): number {
  return (
    new Intl.Collator("cs-CZ", {
      usage: "sort",
      sensitivity: "variant",
    }).compare(left.name, right.name) || left.code.localeCompare(right.code)
  );
}

function resolveLookupFilter(
  kind: "email" | "phone",
  value: string,
  env: ServerEnv,
): { filter: LookupFilter | null; error: string | null } {
  return {
    filter:
      kind === "email"
        ? {
            emailHash: createRuntimeLookupHash(
              kind,
              value,
              env.APPLICANT_LOOKUP_HMAC_KEY,
              env.APPLICANT_LOOKUP_HASH_VERSION,
            ),
          }
        : {
            phoneHash: createRuntimeLookupHash(
              kind,
              value,
              env.APPLICANT_LOOKUP_HMAC_KEY,
              env.APPLICANT_LOOKUP_HASH_VERSION,
            ),
          },
    error: null,
  };
}

function encodeCursor(id: string): string {
  return Buffer.from(JSON.stringify({ id }), "utf8").toString("base64url");
}

function decodeCursor(cursor: string | undefined): string | null {
  if (!cursor) {
    return null;
  }
  try {
    const parsed = z
      .object({ id: z.string().cuid() })
      .safeParse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")));
    return parsed.success ? parsed.data.id : null;
  } catch {
    return null;
  }
}
import { z } from "zod";
