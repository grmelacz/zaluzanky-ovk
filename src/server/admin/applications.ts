import {
  isValidPhoneNumber,
  parsePhoneNumberFromString,
} from "libphonenumber-js/max";
import { z } from "zod";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { createLookupHash } from "@/lib/crypto/lookups";
import { normalizeEmail } from "@/lib/normalization/email";
import { normalizePhone } from "@/lib/normalization/phone";
import {
  ADMIN_APPLICATION_PAGE_SIZE,
  adminApplicationListSchema,
  releaseApplicationSchema,
  type AdminApplicationListInput,
  type AdminApplicationStatusFilter,
} from "@/lib/validation/admin-applications";
import { openApplicantPayload } from "@/server/crypto/applicant-payload";
import { getPrismaClient } from "@/server/db/client";
import { getServerEnv, type ServerEnv } from "@/server/config/env";
import { getCurrentPublicElection } from "@/server/public-registration/availability";
import {
  ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY,
  sealEmailOutboxPayload,
} from "@/server/email/outbox-payload";

type AdminApplicationPrisma = PrismaClient;

const applicantPayloadSchema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  dateOfBirth: z.string().date(),
  residenceAddress: z.string().min(1),
  phoneCountryCode: z.enum(["+420", "+421"]),
  phoneNationalNumber: z.string().min(1),
  phoneE164: z.string().min(1),
  email: z.email(),
  pollingPlaceId: z.string().min(1).optional(),
  districtId: z.string().min(1).optional(),
  precinctId: z.string().cuid(),
  gdprConsent: z.literal(true),
});

type ApplicantPayload = z.infer<typeof applicantPayloadSchema>;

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
    cityQuarter: { id: string; name: string };
  };
}

export interface AdminApplicationListResult {
  election: {
    id: string;
    name: string;
    year: number;
  } | null;
  cityQuarters: Array<{ id: string; name: string }>;
  pollingPlaces: Array<{
    id: string;
    name: string;
    address: string;
    cityQuarterId: string;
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
      cityQuarter: { id: string; name: string };
    };
  };
  applicant: ApplicantPayload;
}

export interface AdminApplicationStats {
  election: { id: string; name: string; year: number } | null;
  occupiedPrecincts: number;
  freePrecincts: number;
  pollingPlaces: Array<{
    id: string;
    name: string;
    address: string;
    cityQuarter: { id: string; name: string };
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
    ? parsed.data
    : {
        status: "ALL" as const,
        pageSize: ADMIN_APPLICATION_PAGE_SIZE,
      };
  const prisma = options.prisma ?? getPrismaClient();
  const env = options.env ?? getServerEnv();
  const election = await getCurrentPublicElection(prisma);

  if (!election) {
    return emptyApplicationList(filters);
  }

  const [cityQuarters, pollingPlaces] = await Promise.all([
    prisma.cityQuarter.findMany({
      where: { electionId: election.id },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { id: true, name: true },
    }),
    prisma.pollingPlace.findMany({
      where: { electionId: election.id },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { id: true, name: true, address: true, cityQuarterId: true },
    }),
  ]);
  const pollingPlace = filters.pollingPlaceId
    ? pollingPlaces.find((place) => place.id === filters.pollingPlaceId)
    : undefined;
  const pollingPlaceId = pollingPlace?.id;
  const filterInvalid =
    (!!filters.cityQuarterId &&
      !cityQuarters.some((quarter) => quarter.id === filters.cityQuarterId)) ||
    (!!filters.pollingPlaceId &&
      (!pollingPlace ||
        (!!filters.cityQuarterId &&
          pollingPlace.cityQuarterId !== filters.cityQuarterId)));
  const lookup = filters.lookup
    ? resolveLookupFilter(filters.lookup, env)
    : { filter: null, error: null };

  if (lookup.error || (!parsed.success && input) || filterInvalid) {
    return {
      election: { id: election.id, name: election.name, year: election.year },
      cityQuarters,
      pollingPlaces,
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
      cityQuarters,
      pollingPlaces,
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
        cityQuarters,
        election: { id: election.id, name: election.name, year: election.year },
        pollingPlaces,
        items: [],
        nextCursor: null,
        filters: { ...filters, pollingPlaceId },
        lookupError: "Neplatný kurzor stránky.",
      };
    }
  }

  const where: Prisma.ApplicationWhereInput = {
    electionId: election.id,
    ...(filters.status === "ALL" ? {} : { status: filters.status }),
    ...(filters.cityQuarterId || pollingPlaceId
      ? {
          precinct: {
            pollingPlace: {
              ...(filters.cityQuarterId
                ? { cityQuarterId: filters.cityQuarterId }
                : {}),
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
    take: filters.pageSize + 1,
    select: {
      id: true,
      status: true,
      createdAt: true,
      releasedAt: true,
      precinct: {
        select: {
          precinctNumber: true,
          pollingPlace: {
            select: {
              id: true,
              name: true,
              address: true,
              cityQuarter: { select: { id: true, name: true } },
            },
          },
        },
      },
    },
  });
  const hasNextPage = rows.length > filters.pageSize;
  const pageRows = hasNextPage ? rows.slice(0, -1) : rows;

  return {
    election: { id: election.id, name: election.name, year: election.year },
    cityQuarters,
    pollingPlaces,
    items: pageRows.map((row) => ({
      id: row.id,
      status: row.status,
      createdAt: row.createdAt,
      releasedAt: row.releasedAt,
      precinctNumber: row.precinct.precinctNumber,
      pollingPlace: row.precinct.pollingPlace,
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
  const env = options.env ?? getServerEnv();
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
      encryptedPayload: true,
      encryptionVersion: true,
      encryptionKeyId: true,
      precinct: {
        select: {
          id: true,
          precinctNumber: true,
          pollingPlace: {
            select: {
              id: true,
              name: true,
              address: true,
              cityQuarter: { select: { id: true, name: true } },
            },
          },
        },
      },
    },
  });

  if (!row) {
    return null;
  }

  let applicant: ApplicantPayload;
  try {
    applicant = applicantPayloadSchema.parse(
      openApplicantPayload(
        {
          ciphertext: row.encryptedPayload as Uint8Array<ArrayBuffer>,
          version: row.encryptionVersion,
          keyId: row.encryptionKeyId,
        },
        {
          keyHex: env.APPLICANT_ENCRYPTION_KEY_HEX,
          keyId: env.APPLICANT_ENCRYPTION_KEY_ID,
          version: 1,
        },
      ),
    );
  } catch {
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
    precinct: row.precinct,
    applicant,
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
      select: { precinctId: true },
    });
    await tx.emailOutbox.create({
      data: {
        applicationId: parsed.data.applicationId,
        templateKey: ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY,
        payloadCiphertext: sealEmailOutboxPayload(
          {
            kind: ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY,
            applicationId: parsed.data.applicationId,
            electionId: election.id,
            precinctId: releasedApplication.precinctId,
            releasedAt: now.toISOString(),
            releasedByAdminId: actor.id,
          },
          {
            keyHex: env.APPLICANT_ENCRYPTION_KEY_HEX,
            keyId: env.APPLICANT_ENCRYPTION_KEY_ID,
            version: 1,
          },
        ).ciphertext as Uint8Array<ArrayBuffer>,
        encryptionVersion: 1,
        encryptionKeyId: env.APPLICANT_ENCRYPTION_KEY_ID,
      },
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
      cityQuarter: { select: { id: true, name: true } },
      precincts: {
        select: {
          applications: {
            where: { status: "ACTIVE" },
            select: { id: true },
            take: 1,
          },
        },
      },
    },
  });
  const pollingPlaceStats = pollingPlaces.map((pollingPlace) => {
    const occupiedPrecincts = pollingPlace.precincts.filter(
      (precinct) => precinct.applications.length > 0,
    ).length;
    const totalPrecincts = pollingPlace.precincts.length;
    return {
      id: pollingPlace.id,
      name: pollingPlace.name,
      address: pollingPlace.address,
      cityQuarter: pollingPlace.cityQuarter,
      occupiedPrecincts,
      freePrecincts: totalPrecincts - occupiedPrecincts,
      totalPrecincts,
    };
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
    cityQuarters: [],
    items: [],
    nextCursor: null,
    filters,
    lookupError: null,
  };
}

function resolveLookupFilter(
  value: string,
  env: ServerEnv,
): { filter: LookupFilter | null; error: string | null } {
  if (value.includes("@")) {
    if (!z.email().safeParse(value).success) {
      return {
        filter: null,
        error: "Zadej platný e-mail nebo telefonní číslo.",
      };
    }
    return {
      filter: {
        emailHash: createLookupHash(
          normalizeEmail(value),
          env.APPLICANT_LOOKUP_HMAC_KEY,
        ),
      },
      error: null,
    };
  }

  const normalizedPhone = normalizePhone(value);
  const parsedPhone = parsePhoneNumberFromString(normalizedPhone);
  if (!parsedPhone || !isValidPhoneNumber(normalizedPhone)) {
    return { filter: null, error: "Zadej platný e-mail nebo telefonní číslo." };
  }
  return {
    filter: {
      phoneHash: createLookupHash(
        parsedPhone.number,
        env.APPLICANT_LOOKUP_HMAC_KEY,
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
