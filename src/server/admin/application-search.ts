import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import {
  classifyLookupValue,
  normalizeLookupValue,
} from "@/lib/crypto/lookup-digest";
import { adminApplicationSearchSchema } from "@/lib/validation/admin-applications";
import { getServerEnv, type ServerEnv } from "@/server/config/env";
import { createRuntimeLookupHash } from "@/server/crypto/lookup-hash";
import { getPrismaClient } from "@/server/db/client";
import { getCurrentPublicElection } from "@/server/public-registration/availability";

export type AdminApplicationSearchResult =
  | { ok: false; message: string; items: [] }
  | {
      ok: true;
      message: null;
      items: Array<{
        id: string;
        status: "ACTIVE" | "RELEASED";
        createdAt: Date;
        precinctNumber: string;
        pollingPlace: { name: string; address: string };
      }>;
    };

export async function searchAdminApplications(
  input: unknown,
  options: { prisma?: PrismaClient; env?: ServerEnv } = {},
): Promise<AdminApplicationSearchResult> {
  const parsed = adminApplicationSearchSchema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      message: "Zadej platné údaje pro vyhledání.",
      items: [],
    };
  const prisma = options.prisma ?? getPrismaClient();
  const election = await getCurrentPublicElection(prisma);
  if (!election)
    return {
      ok: false,
      message: "Aktuální volby zatím nejsou připravené.",
      items: [],
    };
  const value = parsed.data;
  let where: Prisma.ApplicationWhereInput;
  if (value.applicationId) {
    where = { id: value.applicationId, electionId: election.id };
  } else {
    const kind = classifyLookupValue(value.lookupValue!);
    const normalized = normalizeLookupValue(kind, value.lookupValue!);
    if (!normalized)
      return {
        ok: false,
        message: "Zadej platný e-mail nebo telefonní číslo.",
        items: [],
      };
    const env = options.env ?? getServerEnv();
    const hash = createRuntimeLookupHash(
      kind,
      normalized,
      env.APPLICANT_LOOKUP_HMAC_KEY,
      env.APPLICANT_LOOKUP_HASH_VERSION,
    );
    where = {
      electionId: election.id,
      lookupHashVersion: env.APPLICANT_LOOKUP_HASH_VERSION,
      ...(kind === "email" ? { emailHash: hash } : { phoneHash: hash }),
    };
  }
  const rows = await prisma.application.findMany({
    where,
    take: value.applicationId ? 1 : 50,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      status: true,
      createdAt: true,
      precinct: {
        select: {
          precinctNumber: true,
          pollingPlace: { select: { name: true, address: true } },
        },
      },
    },
  });
  return {
    ok: true,
    message: null,
    items: rows.map((row) => ({
      id: row.id,
      status: row.status,
      createdAt: row.createdAt,
      precinctNumber: row.precinct.precinctNumber,
      pollingPlace: row.precinct.pollingPlace,
    })),
  };
}
