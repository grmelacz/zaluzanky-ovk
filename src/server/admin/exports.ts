import ExcelJS from "exceljs";
import {
  isValidPhoneNumber,
  parsePhoneNumberFromString,
} from "libphonenumber-js/max";
import { z } from "zod";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { createLookupHash } from "@/lib/crypto/lookups";
import {
  ADMIN_EXPORT_MAX_ROWS,
  adminApplicationExportSchema,
  type AdminApplicationExportInput,
} from "@/lib/validation/admin-exports";
import { normalizeEmail } from "@/lib/normalization/email";
import { normalizePhone } from "@/lib/normalization/phone";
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
): Promise<{ input: AdminApplicationExportInput; electionId: string | null; dataset: ExportDataset }> {
  const filters = parseAdminApplicationExport(input);
  const prisma = options.prisma ?? getPrismaClient();
  const env = options.env ?? getServerEnv();
  const election = await getCurrentPublicElection(prisma);
  if (!election) return { input: filters, electionId: null, dataset: { columns: EXPORT_COLUMNS, rows: [] } };

  const where = await buildWhere(filters, election.id, prisma, env);
  const records = await prisma.application.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: ADMIN_EXPORT_MAX_ROWS + 1,
    select: {
      id: true, status: true, encryptedPayload: true, encryptionVersion: true, encryptionKeyId: true,
      createdAt: true, updatedAt: true, releasedAt: true, releaseReason: true, releasedByAdminId: true,
      election: { select: { id: true, name: true, year: true } },
      precinct: { select: { id: true, precinctNumber: true, pollingPlace: { select: {
        id: true, name: true, address: true, cityQuarter: { select: { id: true, name: true } },
      } } } },
    },
  });
  if (records.length > ADMIN_EXPORT_MAX_ROWS) {
    throw new AdminExportError("too_many_rows", "Export může obsahovat nejvýše 10 000 aplikací.");
  }
  const rows = records.map((record) => {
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
  });
  return { input: filters, electionId: election.id, dataset: { columns: EXPORT_COLUMNS, rows } };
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
  const lookup = input.lookup ? resolveLookup(input.lookup, env) : null;
  return {
    electionId,
    ...(input.status === "ALL" ? {} : { status: input.status }),
    ...(input.cityQuarterId || pollingPlace ? { precinct: { pollingPlace: {
      ...(cityQuarter ? { cityQuarterId: cityQuarter.id } : {}),
      ...(pollingPlace ? { id: pollingPlace.id } : {}),
    } } } : {}),
    ...(lookup ? { OR: lookup.emailHash ? [{ emailHash: lookup.emailHash }] : [{ phoneHash: lookup.phoneHash! }] } : {}),
  };
}

function resolveLookup(value: string, env: ServerEnv): { emailHash?: string; phoneHash?: string } {
  if (value.includes("@")) {
    if (!z.email().safeParse(value).success) throw new AdminExportError("invalid_filter", "Neplatný filtr exportu.");
    return { emailHash: createLookupHash(normalizeEmail(value), env.APPLICANT_LOOKUP_HMAC_KEY) };
  }
  const normalized = normalizePhone(value);
  const phone = parsePhoneNumberFromString(normalized);
  if (!phone || !isValidPhoneNumber(normalized)) throw new AdminExportError("invalid_filter", "Neplatný filtr exportu.");
  return { phoneHash: createLookupHash(phone.number, env.APPLICANT_LOOKUP_HMAC_KEY) };
}

export function neutralizeSpreadsheetCell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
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

export function exportFilename(format: "csv" | "xlsx", now = new Date()): string {
  return `ovk-aplikace-${now.toISOString().slice(0, 10)}.${format}`;
}
