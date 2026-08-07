import {
  isValidPhoneNumber,
  parsePhoneNumberFromString,
} from "libphonenumber-js/max";
import { z } from "zod";
import { normalizeEmail } from "@/lib/normalization/email";
import { normalizePhone } from "@/lib/normalization/phone";

export const LOOKUP_HASH_VERSION = 2;
export const lookupKindSchema = z.enum(["email", "phone"]);
export type LookupKind = z.infer<typeof lookupKindSchema>;
export const lookupDigestSchema = z.string().regex(/^[a-f0-9]{64}$/);

export function normalizeLookupValue(
  kind: LookupKind,
  value: string,
): string | null {
  if (kind === "email") {
    const normalized = normalizeEmail(value);
    return z.email().safeParse(normalized).success ? normalized : null;
  }

  const normalized = normalizePhone(value);
  const phone = parsePhoneNumberFromString(normalized);
  return phone && isValidPhoneNumber(normalized) ? phone.number : null;
}

export function classifyLookupValue(value: string): LookupKind {
  return value.includes("@") ? "email" : "phone";
}

export async function createLookupDigest(
  kind: LookupKind,
  normalizedValue: string,
): Promise<string> {
  const bytes = new TextEncoder().encode(
    `ovk-admin-lookup-v2\0${kind}\0${normalizedValue}`,
  );
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
}
