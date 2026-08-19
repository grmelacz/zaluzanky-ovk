import {
  isValidPhoneNumber,
  parsePhoneNumberFromString,
} from "libphonenumber-js/max";
import { z } from "zod";
import { normalizePhone } from "@/lib/normalization/phone";

export const PUBLIC_REGISTRATION_BIRTH_DATE_REFERENCE = new Date(
  Date.UTC(2026, 9, 9),
);
const PUBLIC_REGISTRATION_LEGAL_BIRTH_DATE = new Date(Date.UTC(2008, 9, 9));

export const publicPhoneCountryCodes = ["+420", "+421"] as const;
export type PublicPhoneCountryCode = (typeof publicPhoneCountryCodes)[number];

const phoneCountryCodeSchema = z.enum(publicPhoneCountryCodes);

export interface PublicApplicationInput {
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  residenceAddress: string;
  phoneCountryCode: PublicPhoneCountryCode;
  phoneNationalNumber: string;
  email: string;
  pollingPlaceId: string;
  precinctId: string;
  gdprConsent: boolean;
  recaptchaToken: string;
}

export interface PublicApplicationClientInput {
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  residenceAddress: string;
  phoneCountryCode: PublicPhoneCountryCode;
  phoneNationalNumber: string;
  email: string;
  pollingPlaceId: string;
  precinctId: string;
  gdprConsent: boolean;
}

const basePublicApplicationSchema = z.object({
  firstName: z
    .string()
    .trim()
    .min(1, "Zadej jméno.")
    .max(120, "Jméno je příliš dlouhé."),
  lastName: z
    .string()
    .trim()
    .min(1, "Zadej příjmení.")
    .max(120, "Příjmení je příliš dlouhé."),
  dateOfBirth: z.string().trim().min(1, "Zadej datum narození."),
  residenceAddress: z
    .string()
    .trim()
    .min(1, "Zadej adresu pobytu.")
    .max(400, "Adresa je příliš dlouhá."),
  phoneCountryCode: phoneCountryCodeSchema,
  phoneNationalNumber: z.string().trim().min(3, "Zadej telefonní číslo."),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Zadej platnou e-mailovou adresu."),
  pollingPlaceId: z.string().trim().min(1, "Vyber volební místo."),
  precinctId: z.string().trim().min(1, "Vyber okrsek."),
  gdprConsent: z.boolean().refine((value) => value, {
    message: "Potvrď souhlas se zpracováním údajů.",
  }),
  recaptchaToken: z.string().trim(),
});

export const publicApplicationSchema = basePublicApplicationSchema.superRefine(
  (value, ctx) => {
    const birthDate = parsePublicDateOfBirth(value.dateOfBirth);

    if (!birthDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["dateOfBirth"],
        message: "Zadej datum ve formátu den.měsíc.rok.",
      });
    } else if (!isAllowedBirthDate(birthDate)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["dateOfBirth"],
        message: "K účasti musíš mít nejméně 18 let k 9. 10. 2026.",
      });
    }

    const canonicalPhone = normalizePhone(
      `${value.phoneCountryCode}${value.phoneNationalNumber}`,
    );
    const parsedPhone = parsePhoneNumberFromString(canonicalPhone);

    if (!parsedPhone || !isValidPhoneNumber(canonicalPhone)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["phoneNationalNumber"],
        message: "Zadej platné telefonní číslo pro zvolenou předvolbu.",
      });
    }
  },
);

export type PublicApplicationFormInput = z.input<
  typeof publicApplicationSchema
>;
export type PublicApplicationFormValues = z.output<
  typeof publicApplicationSchema
>;
export type PublicApplicationClientFormInput = z.input<
  typeof publicApplicationClientSchema
>;

export type PublicApplicationFieldName = keyof PublicApplicationInput;
export type PublicApplicationFieldErrors = Record<
  PublicApplicationFieldName,
  string | undefined
>;

export const EMPTY_PUBLIC_APPLICATION_FIELD_ERRORS: PublicApplicationFieldErrors =
  {
    firstName: undefined,
    lastName: undefined,
    dateOfBirth: undefined,
    residenceAddress: undefined,
    phoneCountryCode: undefined,
    phoneNationalNumber: undefined,
    email: undefined,
    pollingPlaceId: undefined,
    precinctId: undefined,
    gdprConsent: undefined,
    recaptchaToken: undefined,
  };

const publicApplicationClientSchema = basePublicApplicationSchema.superRefine(
  (value, ctx) => {
    const birthDate = parsePublicDateOfBirth(value.dateOfBirth);

    if (!birthDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["dateOfBirth"],
        message: "Zadej datum ve formátu den.měsíc.rok.",
      });
    } else if (!isAllowedBirthDate(birthDate)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["dateOfBirth"],
        message: "K účasti musíš mít nejméně 18 let k 9. 10. 2026.",
      });
    }

    const canonicalPhone = normalizePhone(
      `${value.phoneCountryCode}${value.phoneNationalNumber}`,
    );
    const parsedPhone = parsePhoneNumberFromString(canonicalPhone);

    if (!parsedPhone || !isValidPhoneNumber(canonicalPhone)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["phoneNationalNumber"],
        message: "Zadej platné telefonní číslo pro zvolenou předvolbu.",
      });
    }
  },
);

export function parsePublicDateOfBirth(value: string): Date | null {
  const compact = value.trim();

  if (!compact) {
    return null;
  }

  const isoMatch = compact.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);

    return buildUtcDate(year, month, day);
  }

  const czechMatch = compact.match(/^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$/);
  if (czechMatch) {
    const day = Number(czechMatch[1]);
    const month = Number(czechMatch[2]);
    const year = Number(czechMatch[3]);

    return buildUtcDate(year, month, day);
  }

  return null;
}

export function isAllowedBirthDate(birthDate: Date): boolean {
  return birthDate.getTime() <= PUBLIC_REGISTRATION_LEGAL_BIRTH_DATE.getTime();
}

export function validatePublicApplicationForm(
  input: PublicApplicationClientFormInput,
): PublicApplicationFieldErrors {
  const parsed = publicApplicationClientSchema.safeParse(input);

  if (parsed.success) {
    return EMPTY_PUBLIC_APPLICATION_FIELD_ERRORS;
  }

  const errors = { ...EMPTY_PUBLIC_APPLICATION_FIELD_ERRORS };

  for (const issue of parsed.error.issues) {
    const fieldName = issue.path[0];

    if (
      typeof fieldName === "string" &&
      fieldName in errors &&
      !errors[fieldName as PublicApplicationFieldName]
    ) {
      errors[fieldName as PublicApplicationFieldName] = issue.message;
    }
  }

  return errors;
}

function buildUtcDate(year: number, month: number, day: number): Date | null {
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return date;
}
