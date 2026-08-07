import ExcelJS from "exceljs";
import { PassThrough, Readable } from "node:stream";
import { z } from "zod";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import {
  ADMIN_EXPORT_MAX_ROWS,
  adminApplicationExportSchema,
  type AdminApplicationExportInput,
} from "@/lib/validation/admin-exports";
import { createLookupV2HashFromDigest } from "@/server/crypto/lookup-hash";
import { openApplicantPayload } from "@/server/crypto/applicant-payload";
import { getPrismaClient } from "@/server/db/client";
import { getServerEnv, type ServerEnv } from "@/server/config/env";
import { getCurrentPublicElection } from "@/server/public-registration/availability";

const applicantPayloadSchema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  dateOfBirth: z.string().date(),
  residenceAddress: z.string().min(1),
  phoneCountryCode: z.enum(["+420", "+421"]),
  phoneNationalNumber: z.string().min(1),
  phoneE164: z.string().min(1),
  email: z.email(),
  gdprConsent: z.literal(true),
});

const EXPORT_COLUMNS = [
  "ID aplikace", "ID voleb", "Název voleb", "Rok voleb", "ID okrsku",
  "Číslo okrsku", "ID volebního místa", "Volební místo", "Adresa volebního místa",
  "ID městské části", "Městská část", "Stav", "Jméno", "Příjmení", "Datum narození",
  "Adresa bydliště", "Předvolba", "Telefon", "Telefon E.164", "E-mail", "GDPR souhlas",
  "Vytvořeno", "Aktualizováno", "Uvolněno", "Důvod uvolnění", "ID uvolňujícího administrátora",
] as const;

export type AdminExportErrorCode =
  | "invalid_filter"
  | "too_many_rows"
  | "corrupt_envelope";

export class AdminExportError extends Error {
  constructor(
    public readonly code: AdminExportErrorCode,
    message: string,
    public readonly applicationId?: string,
    public readonly precinctId?: string,
  ) {
    super(message);
  }
}

export interface ExportDataset {
  columns: readonly string[];
  rows: string[][];
}

const exportApplicationSelect = {
  id: true, status: true, encryptedPayload: true, encryptionVersion: true, encryptionKeyId: true,
  createdAt: true, updatedAt: true, releasedAt: true, releaseReason: true, releasedByAdminId: true,
  election: { select: { id: true, name: true, year: true } },
  precinct: { select: { id: true, precinctNumber: true, pollingPlace: { select: {
    id: true, name: true, address: true, cityQuarter: { select: { id: true, name: true } },
  } } } },
} satisfies Prisma.ApplicationSelect;

type ExportApplication = Prisma.ApplicationGetPayload<{ select: typeof exportApplicationSelect }>;

export interface PreparedAdminApplicationsExport {
  input: AdminApplicationExportInput;
  electionId: string | null;
  records: ExportApplication[];
  env: ServerEnv;
}

export function parseAdminApplicationExport(input: unknown): AdminApplicationExportInput {
  const parsed = adminApplicationExportSchema.safeParse(input);
  if (!parsed.success) {
    throw new AdminExportError("invalid_filter", "Neplatný filtr exportu.");
  }
  return parsed.data;
}

/**
 * FormData preserves repeated keys, unlike Object.fromEntries(). Rejecting them
 * keeps the HTTP contract deterministic instead of accepting whichever value
 * happened to be last in the request body.
 */
export function parseAdminApplicationExportFormData(formData: FormData): AdminApplicationExportInput {
  const input: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value !== "string" || key in input) {
      throw new AdminExportError("invalid_filter", "Neplatný filtr exportu.");
    }
    input[key] = value;
  }
  return parseAdminApplicationExport(input);
}

export async function buildAdminApplicationsExport(
  input: unknown,
  options: { prisma?: PrismaClient; env?: ServerEnv } = {},
): Promise<PreparedAdminApplicationsExport> {
  const filters = parseAdminApplicationExport(input);
  const prisma = options.prisma ?? getPrismaClient();
  const env = options.env ?? getServerEnv();
  const election = await getCurrentPublicElection(prisma);
  if (!election) return { input: filters, electionId: null, records: [], env };

  const where = await buildWhere(filters, election.id, prisma, env);
  const records = await prisma.application.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: ADMIN_EXPORT_MAX_ROWS + 1,
    select: exportApplicationSelect,
  });
  if (records.length > ADMIN_EXPORT_MAX_ROWS) {
    throw new AdminExportError("too_many_rows", "Export může obsahovat nejvýše 10 000 aplikací.");
  }
  // Validate every envelope before sending any bytes. This makes corrupt data an
  // all-or-nothing failure while the later stream only keeps one plaintext row.
  for (const record of records) {
    toExportRow(record, env);
  }
  return { input: filters, electionId: election.id, records, env };
}

function toExportRow(record: ExportApplication, env: ServerEnv): string[] {
    try {
      const applicant = applicantPayloadSchema.parse(openApplicantPayload({
        ciphertext: record.encryptedPayload as Uint8Array<ArrayBuffer>,
        version: record.encryptionVersion,
        keyId: record.encryptionKeyId,
      }, { keyHex: env.APPLICANT_ENCRYPTION_KEY_HEX, keyId: env.APPLICANT_ENCRYPTION_KEY_ID, version: 1 }));
      return [
        record.id, record.election.id, record.election.name, String(record.election.year), record.precinct.id,
        record.precinct.precinctNumber, record.precinct.pollingPlace.id, record.precinct.pollingPlace.name,
        record.precinct.pollingPlace.address, record.precinct.pollingPlace.cityQuarter.id,
        record.precinct.pollingPlace.cityQuarter.name, record.status, applicant.firstName, applicant.lastName,
        formatCzechDate(applicant.dateOfBirth), applicant.residenceAddress, applicant.phoneCountryCode,
        applicant.phoneNationalNumber, applicant.phoneE164, applicant.email, "ano", formatCzechDate(record.createdAt),
        formatCzechDate(record.updatedAt), formatCzechDate(record.releasedAt), record.releaseReason ?? "",
        record.releasedByAdminId ?? "",
      ].map((value) => neutralizeSpreadsheetCell(value));
    } catch {
      throw new AdminExportError(
        "corrupt_envelope",
        `Export nelze dokončit: aplikace ${record.id}, okrsek ${record.precinct.id} (CORRUPT_ENVELOPE).`,
        record.id,
        record.precinct.id,
      );
    }
}

async function buildWhere(
  input: AdminApplicationExportInput,
  electionId: string,
  prisma: PrismaClient,
  env: ServerEnv,
): Promise<Prisma.ApplicationWhereInput> {
  const cityQuarter = input.cityQuarterId
    ? await prisma.cityQuarter.findFirst({
        where: { id: input.cityQuarterId, electionId },
        select: { id: true },
      })
    : null;
  if (input.cityQuarterId && !cityQuarter) {
    throw new AdminExportError("invalid_filter", "Neplatný filtr exportu.");
  }
  const pollingPlace = input.pollingPlaceId
    ? await prisma.pollingPlace.findFirst({ where: { id: input.pollingPlaceId, electionId }, select: { id: true, cityQuarterId: true } })
    : null;
  if (input.pollingPlaceId && !pollingPlace) throw new AdminExportError("invalid_filter", "Neplatný filtr exportu.");
  if (cityQuarter && pollingPlace && pollingPlace.cityQuarterId !== cityQuarter.id) {
    throw new AdminExportError("invalid_filter", "Neplatný filtr exportu.");
  }
  const lookup = input.lookupKind && input.lookupDigest
    ? resolveLookup(input.lookupKind, input.lookupDigest, env)
    : null;
  return {
    electionId,
    lookupHashVersion: 2,
    ...(input.status === "ALL" ? {} : { status: input.status }),
    ...(input.cityQuarterId || pollingPlace ? { precinct: { pollingPlace: {
      ...(cityQuarter ? { cityQuarterId: cityQuarter.id } : {}),
      ...(pollingPlace ? { id: pollingPlace.id } : {}),
    } } } : {}),
    ...(lookup ? { OR: lookup.emailHash ? [{ emailHash: lookup.emailHash }] : [{ phoneHash: lookup.phoneHash! }] } : {}),
  };
}

function resolveLookup(
  kind: "email" | "phone",
  digest: string,
  env: ServerEnv,
): { emailHash?: string; phoneHash?: string } {
  const hash = createLookupV2HashFromDigest(kind, digest, env.APPLICANT_LOOKUP_HMAC_KEY);
  return kind === "email" ? { emailHash: hash } : { phoneHash: hash };
}

export function neutralizeSpreadsheetCell(value: string): string {
  return /^[=+\-@\t\r\n]/.test(value) ? `'${value}` : value;
}

export function formatCzechDate(value: Date | string | null): string {
  if (!value) return "";
  const date = typeof value === "string" ? new Date(`${value}T00:00:00.000Z`) : value;
  return new Intl.DateTimeFormat("cs-CZ", {
    dateStyle: "medium",
    ...(typeof value === "string" ? {} : { timeStyle: "short", timeZone: "Europe/Prague" }),
  }).format(date);
}

export function createCsvExport(dataset: ExportDataset): Uint8Array {
  const escape = (value: string) => `"${value.replaceAll('"', '""')}"`;
  return new TextEncoder().encode(`\uFEFF${[dataset.columns, ...dataset.rows].map((row) => row.map(escape).join(";")).join("\r\n")}\r\n`);
}

export async function createXlsxExport(dataset: ExportDataset): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Aplikace");
  sheet.addRow([...dataset.columns]);
  for (const row of dataset.rows) sheet.addRow(row);
  sheet.getRow(1).font = { bold: true };
  sheet.columns.forEach((column) => { column.width = 22; });
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

export function createCsvExportStream(records: readonly ExportApplication[], env: ServerEnv): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      try {
        controller.enqueue(encoder.encode(`\uFEFF${toCsvLine(EXPORT_COLUMNS)}\r\n`));
        for (const record of records) {
          controller.enqueue(encoder.encode(`${toCsvLine(toExportRow(record, env))}\r\n`));
        }
        controller.close();
      } catch (error) {
        controller.error(error);
      }
    },
  });
}

export function createXlsxExportStream(records: readonly ExportApplication[], env: ServerEnv): ReadableStream<Uint8Array> {
  const output = new PassThrough();
  void (async () => {
    try {
      const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: output, useStyles: false, useSharedStrings: false });
      const sheet = workbook.addWorksheet("Aplikace");
      const header = sheet.addRow([...EXPORT_COLUMNS]);
      header.font = { bold: true };
      header.commit();
      for (const record of records) sheet.addRow(toExportRow(record, env)).commit();
      await workbook.commit();
    } catch (error) {
      output.destroy(error instanceof Error ? error : new Error("XLSX export se nepodařilo vytvořit."));
    }
  })();
  return Readable.toWeb(output) as unknown as ReadableStream<Uint8Array>;
}

function toCsvLine(row: readonly string[]): string {
  return row.map((value) => `"${value.replaceAll('"', '""')}"`).join(";");
}

export function exportFilename(format: "csv" | "xlsx", now = new Date()): string {
  return `ovk-aplikace-${now.toISOString().slice(0, 10)}.${format}`;
}
