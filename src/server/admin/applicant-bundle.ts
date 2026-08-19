import { z } from "zod";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { getPrismaClient } from "@/server/db/client";
import { getCurrentPublicElection } from "@/server/public-registration/availability";
import { getMunicipalPartForPrecinctNumber } from "@/lib/brno-municipal-parts";

export const APPLICANT_BUNDLE_MAX_RECORDS = 10_000;
export const APPLICANT_BUNDLE_SCHEMA_VERSION = 2 as const;

const applicationSchema = z
  .object({
    applicationId: z.string().min(1),
    createdAt: z.string().datetime({ offset: true }),
    precinctId: z.string().min(1),
    pollingPlaceId: z.string().min(1),
    precinctNumber: z.string().min(1),
    pollingPlaceName: z.string().min(1),
    pollingPlaceAddress: z.string().min(1),
    municipalPartName: z.string().min(1),
    encryptionKeyId: z.string().min(1),
    jwe: z.string().min(1),
  })
  .strict();

export const applicantBundleSchema = z
  .object({
    schemaVersion: z.literal(APPLICANT_BUNDLE_SCHEMA_VERSION),
    election: z
      .object({
        id: z.string().min(1),
        name: z.string().min(1),
        year: z.number().int(),
      })
      .strict(),
    exportedAt: z.string().datetime({ offset: true }),
    recordCount: z.number().int().min(0).max(APPLICANT_BUNDLE_MAX_RECORDS),
    keyIds: z.array(z.string().min(1)),
    applications: z.array(applicationSchema),
  })
  .strict()
  .superRefine((bundle, ctx) => {
    if (bundle.recordCount !== bundle.applications.length)
      ctx.addIssue({ code: "custom", message: "Bundle count mismatch." });
    const applicationIds = bundle.applications.map(
      (application) => application.applicationId,
    );
    if (new Set(applicationIds).size !== applicationIds.length)
      ctx.addIssue({ code: "custom", message: "Duplicate application ID." });
    if (
      applicationIds.some(
        (id, index) => index > 0 && applicationIds[index - 1]! >= id,
      )
    )
      ctx.addIssue({
        code: "custom",
        message: "Applications are not ordered.",
      });
    const expectedKeyIds = [
      ...new Set(
        bundle.applications.map((application) => application.encryptionKeyId),
      ),
    ].sort();
    if (JSON.stringify(bundle.keyIds) !== JSON.stringify(expectedKeyIds))
      ctx.addIssue({ code: "custom", message: "Bundle key IDs mismatch." });
  });

export type ApplicantBundle = z.infer<typeof applicantBundleSchema>;

export class ApplicantBundleError extends Error {
  constructor(
    public readonly code: "too_many_rows" | "missing_jwe",
    message: string,
  ) {
    super(message);
  }
}

const bundleSelect = {
  id: true,
  createdAt: true,
  precinctId: true,
  encryptionKeyId: true,
  encryptedPayload: true,
  precinct: {
    select: {
      precinctNumber: true,
      sourcePayload: true,
      pollingPlace: {
        select: {
          id: true,
          name: true,
          address: true,
          cityQuarter: { select: { name: true } },
        },
      },
    },
  },
} satisfies Prisma.ApplicationSelect;

export async function buildApplicantBundle(
  prisma: PrismaClient = getPrismaClient(),
  now = new Date(),
): Promise<ApplicantBundle | null> {
  const election = await getCurrentPublicElection(prisma);
  if (!election) return null;
  const records = await prisma.application.findMany({
    where: { electionId: election.id, status: "ACTIVE" },
    orderBy: { id: "asc" },
    take: APPLICANT_BUNDLE_MAX_RECORDS + 1,
    select: bundleSelect,
  });
  if (records.length > APPLICANT_BUNDLE_MAX_RECORDS) {
    throw new ApplicantBundleError(
      "too_many_rows",
      "Export může obsahovat nejvýše 10 000 přihlášek.",
    );
  }
  const applications = records.map((record) => {
    return {
      applicationId: record.id,
      createdAt: record.createdAt.toISOString(),
      precinctId: record.precinctId,
      pollingPlaceId: record.precinct.pollingPlace.id,
      precinctNumber: record.precinct.precinctNumber,
      pollingPlaceName: record.precinct.pollingPlace.name,
      pollingPlaceAddress: record.precinct.pollingPlace.address,
      municipalPartName: municipalPartName(record.precinct),
      encryptionKeyId: record.encryptionKeyId,
      jwe: record.encryptedPayload,
    };
  });
  return applicantBundleSchema.parse({
    schemaVersion: APPLICANT_BUNDLE_SCHEMA_VERSION,
    election: { id: election.id, name: election.name, year: election.year },
    exportedAt: now.toISOString(),
    recordCount: applications.length,
    keyIds: [
      ...new Set(
        applications.map((application) => application.encryptionKeyId),
      ),
    ].sort(),
    applications,
  });
}

function municipalPartName(precinct: {
  precinctNumber: string;
  sourcePayload: Prisma.JsonValue | null;
}): string {
  const sourcePayload = precinct.sourcePayload;
  const sourceNumber =
    sourcePayload &&
    typeof sourcePayload === "object" &&
    !Array.isArray(sourcePayload) &&
    typeof sourcePayload.voc === "string"
      ? sourcePayload.voc
      : precinct.precinctNumber;
  const part = getMunicipalPartForPrecinctNumber(sourceNumber);
  if (!part)
    throw new ApplicantBundleError(
      "missing_jwe",
      "Volební okrsek nemá platně určenou městskou část.",
    );
  return part.name;
}

export function applicantBundleFilename(now = new Date()): string {
  return `ovk-prihlasky-${now.toISOString().slice(0, 10)}.ovkbundle.json`;
}
