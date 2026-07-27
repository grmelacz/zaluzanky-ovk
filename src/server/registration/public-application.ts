import { randomUUID } from "node:crypto";
import { isValidPhoneNumber, parsePhoneNumberFromString } from "libphonenumber-js/max";
import type { PrismaClient } from "@/generated/prisma/client";
import { getServerEnv, type ServerEnv } from "@/server/config/env";
import { createLookupHash } from "@/lib/crypto/lookups";
import { normalizeEmail } from "@/lib/normalization/email";
import { normalizePhone } from "@/lib/normalization/phone";
import {
  EMPTY_PUBLIC_APPLICATION_FIELD_ERRORS,
  type PublicApplicationFieldErrors,
  publicApplicationSchema,
  type PublicApplicationFormValues,
  parsePublicDateOfBirth,
} from "@/lib/validation/public-application";
import { getCurrentPublicElection } from "@/server/public-registration/availability";
import { sealApplicantPayload } from "@/server/crypto/applicant-payload";
import { sealEmailOutboxPayload } from "@/server/email/outbox-payload";
import {
  PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY,
  PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
} from "@/server/email/outbox-payload";
import { getPrismaClient } from "@/server/db/client";
import { verifyRecaptchaCheckboxToken } from "@/server/recaptcha/verification";
import { revalidatePublicRegistrationViews } from "@/server/public-registration/revalidation";

export const PUBLIC_REGISTRATION_ACCEPTED_STATUS = "accepted" as const;
export const PUBLIC_REGISTRATION_SHARED_CONFLICT_MESSAGE =
  "Registraci se nepodařilo dokončit. Obnov stránku a zkus to znovu.";
export const PUBLIC_REGISTRATION_RECAPTCHA_MESSAGE =
  "Ověření reCAPTCHA selhalo. Zkus to prosím znovu.";
export const PUBLIC_REGISTRATION_VALIDATION_MESSAGE = "Zkontroluj označená pole.";

const PUBLIC_REGISTRATION_ENCRYPTION_VERSION = 1;

export interface PublicApplicationSuccessResponse {
  applicationId: string;
  status: typeof PUBLIC_REGISTRATION_ACCEPTED_STATUS;
}

export type PublicApplicationFailureCode =
  | "validation_error"
  | "recaptcha_failed"
  | "registration_conflict"
  | "internal_error";

export interface PublicApplicationFailureResponse {
  code: PublicApplicationFailureCode;
  message: string;
  fieldErrors?: PublicApplicationFieldErrors;
}

export interface PublicApplicationSubmissionOutcome {
  kind: "accepted" | "validation_error" | "recaptcha_failed" | "conflict" | "internal_error";
  status: number;
  response: PublicApplicationSuccessResponse | PublicApplicationFailureResponse;
}

export interface SubmitPublicApplicationOptions {
  prisma?: PrismaClient;
  env?: ServerEnv;
  recaptchaVerifier?: typeof verifyRecaptchaCheckboxToken;
  trustedClientIp?: string | null;
  now?: Date;
}

export async function submitPublicApplication(
  input: unknown,
  options: SubmitPublicApplicationOptions = {},
): Promise<PublicApplicationSubmissionOutcome> {
  const now = options.now ?? new Date();
  const prisma = options.prisma ?? getPrismaClient();
  const attemptId = randomUUID();
  const parsed = publicApplicationSchema.safeParse(input);

  if (!parsed.success) {
    await recordRejectedSubmissionAudit(prisma, {
      attemptId,
      reason: "validation_error",
      details: {
        fieldNames: parsed.error.issues.map((issue) => issue.path[0]).filter((value) => typeof value === "string"),
      },
      now,
    });

    return {
      kind: "validation_error",
      status: 400,
      response: {
        code: "validation_error",
        message: PUBLIC_REGISTRATION_VALIDATION_MESSAGE,
        fieldErrors: validationErrorsFromIssues(parsed.error.issues),
      },
    };
  }

  const env = options.env ?? getServerEnv();
  const recaptchaVerifier = options.recaptchaVerifier ?? verifyRecaptchaCheckboxToken;
  const trustedClientIp = options.trustedClientIp ?? null;
  const expectedHostname = new URL(env.OVK_BASE_URL).hostname.toLowerCase();
  const recaptchaResult = await recaptchaVerifier({
    secretKey: env.RECAPTCHA_SECRET_KEY,
    responseToken: parsed.data.recaptchaToken,
    expectedHostname,
    remoteIp: trustedClientIp,
  });

  if (!recaptchaResult.ok) {
    await recordRejectedSubmissionAudit(prisma, {
      attemptId,
      reason: "recaptcha_failed",
      details: {
        hostname: recaptchaResult.hostname,
        errorCodes: recaptchaResult.errorCodes,
      },
      now,
    });

    return {
      kind: "recaptcha_failed",
      status: 400,
      response: {
        code: "recaptcha_failed",
        message: PUBLIC_REGISTRATION_RECAPTCHA_MESSAGE,
        fieldErrors: {
          ...EMPTY_PUBLIC_APPLICATION_FIELD_ERRORS,
          recaptchaToken: PUBLIC_REGISTRATION_RECAPTCHA_MESSAGE,
        },
      },
    };
  }

  const normalizedEmail = normalizeEmail(parsed.data.email);
  const normalizedPhone = canonicalizePhone(parsed.data.phoneCountryCode, parsed.data.phoneNationalNumber);
  const emailHash = createLookupHash(normalizedEmail, env.APPLICANT_LOOKUP_HMAC_KEY);
  const phoneHash = createLookupHash(normalizedPhone, env.APPLICANT_LOOKUP_HMAC_KEY);
  const submittedIpHash = trustedClientIp
    ? createLookupHash(trustedClientIp, env.APPLICANT_LOOKUP_HMAC_KEY)
    : null;
  const birthDate = parsePublicDateOfBirth(parsed.data.dateOfBirth);

  if (!birthDate) {
    return {
      kind: "internal_error",
      status: 500,
      response: {
        code: "internal_error",
        message: "Registraci se nepodařilo zpracovat.",
      },
    };
  }

  try {
    const applicationId = await prisma.$transaction(async (tx) => {
        const election = await getCurrentPublicElection(tx);

        if (!election) {
          return null;
        }

        const precinct = await tx.precinct.findFirst({
          where: {
            id: parsed.data.precinctId,
            districtId: parsed.data.districtId,
            electionId: election.id,
            applications: {
              none: {
                status: "ACTIVE",
              },
            },
          },
          select: {
            id: true,
            precinctNumber: true,
            pollingPlaceName: true,
            pollingPlaceAddress: true,
            district: {
              select: {
                id: true,
                name: true,
                slug: true,
              },
            },
          },
        });

        if (!precinct) {
          return null;
        }

        const duplicate = await tx.application.findFirst({
          where: {
            status: "ACTIVE",
            OR: [
              {
                emailHash,
              },
              {
                phoneHash,
              },
            ],
          },
          select: {
            id: true,
          },
        });

        if (duplicate) {
          return null;
        }

        const applicationPayload = buildApplicantPayload(parsed.data, normalizedEmail, normalizedPhone);
        const encryptedPayload = sealApplicantPayload(applicationPayload, {
          keyHex: env.APPLICANT_ENCRYPTION_KEY_HEX,
          keyId: env.APPLICANT_ENCRYPTION_KEY_ID,
          version: PUBLIC_REGISTRATION_ENCRYPTION_VERSION,
        });
        const application = await tx.application.create({
          data: {
            electionId: election.id,
            precinctId: precinct.id,
            status: "ACTIVE",
            encryptedPayload: encryptedPayload.ciphertext as Uint8Array<ArrayBuffer>,
            encryptionVersion: encryptedPayload.version,
            encryptionKeyId: encryptedPayload.keyId,
            emailHash,
            phoneHash,
            submittedIpHash,
          },
          select: {
            id: true,
          },
        });

        const electionSnapshot = {
          id: election.id,
          name: election.name,
          year: election.year,
          slug: election.slug,
        };
        const precinctSnapshot = {
          id: precinct.id,
          precinctNumber: precinct.precinctNumber,
          pollingPlaceName: precinct.pollingPlaceName,
          pollingPlaceAddress: precinct.pollingPlaceAddress,
          district: precinct.district,
        };

        await tx.auditLog.create({
          data: {
            actorType: "SYSTEM",
            entityType: "Application",
            entityId: application.id,
            action: "public_registration_created",
            payloadJson: {
              electionId: election.id,
              districtId: precinct.district.id,
              precinctId: precinct.id,
              recaptchaHostname: recaptchaResult.hostname,
              submittedIpHashPresent: submittedIpHash !== null,
            },
          },
        });

        await tx.emailOutbox.create({
          data: {
            applicationId: application.id,
            templateKey: PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
            payloadCiphertext: sealEmailOutboxPayload(
              {
                kind: PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
                applicationId: application.id,
                election: electionSnapshot,
                applicant: {
                  firstName: parsed.data.firstName,
                  lastName: parsed.data.lastName,
                  email: normalizedEmail,
                },
                precinct: precinctSnapshot,
              },
              {
                keyHex: env.APPLICANT_ENCRYPTION_KEY_HEX,
                keyId: env.APPLICANT_ENCRYPTION_KEY_ID,
                version: PUBLIC_REGISTRATION_ENCRYPTION_VERSION,
              },
            ).ciphertext as Uint8Array<ArrayBuffer>,
            encryptionVersion: PUBLIC_REGISTRATION_ENCRYPTION_VERSION,
            encryptionKeyId: env.APPLICANT_ENCRYPTION_KEY_ID,
          },
        });

        await tx.emailOutbox.create({
          data: {
            applicationId: application.id,
            templateKey: PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY,
            payloadCiphertext: sealEmailOutboxPayload(
              {
                kind: PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY,
                applicationId: application.id,
                election: electionSnapshot,
                applicant: {
                  firstName: parsed.data.firstName,
                  lastName: parsed.data.lastName,
                  dateOfBirth: birthDate.toISOString().slice(0, 10),
                  residenceAddress: parsed.data.residenceAddress,
                  email: normalizedEmail,
                  phoneE164: normalizedPhone,
                },
                precinct: precinctSnapshot,
              },
              {
                keyHex: env.APPLICANT_ENCRYPTION_KEY_HEX,
                keyId: env.APPLICANT_ENCRYPTION_KEY_ID,
                version: PUBLIC_REGISTRATION_ENCRYPTION_VERSION,
              },
            ).ciphertext as Uint8Array<ArrayBuffer>,
            encryptionVersion: PUBLIC_REGISTRATION_ENCRYPTION_VERSION,
            encryptionKeyId: env.APPLICANT_ENCRYPTION_KEY_ID,
          },
        });

        return application.id;
      });

    if (!applicationId) {
      await recordRejectedSubmissionAudit(prisma, {
        attemptId,
        reason: "registration_conflict",
        details: {
          electionUnavailable: false,
        },
        now,
      });

      return {
        kind: "conflict",
        status: 409,
        response: {
          code: "registration_conflict",
          message: PUBLIC_REGISTRATION_SHARED_CONFLICT_MESSAGE,
        },
      };
    }

    revalidatePublicRegistrationViews();

    return {
      kind: "accepted",
      status: 201,
      response: {
        applicationId,
        status: PUBLIC_REGISTRATION_ACCEPTED_STATUS,
      },
    };
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      await recordRejectedSubmissionAudit(prisma, {
        attemptId,
        reason: "registration_conflict",
        details: {
          databaseConflict: true,
        },
        now,
      });

      return {
        kind: "conflict",
        status: 409,
        response: {
          code: "registration_conflict",
          message: PUBLIC_REGISTRATION_SHARED_CONFLICT_MESSAGE,
        },
      };
    }

    await recordRejectedSubmissionAudit(prisma, {
      attemptId,
      reason: "internal_error",
      details: {
        error: error instanceof Error ? error.message : "unknown",
      },
      now,
    });

    return {
      kind: "internal_error",
      status: 500,
      response: {
        code: "internal_error",
        message: "Registraci se nepodařilo zpracovat.",
      },
    };
  }
}

function canonicalizePhone(countryCode: string, nationalNumber: string): string {
  const normalized = normalizePhone(`${countryCode}${nationalNumber}`);
  const parsed = parsePhoneNumberFromString(normalized);

  if (!parsed || !isValidPhoneNumber(normalized)) {
    throw new Error("Validated phone number could not be canonicalized.");
  }

  return parsed.number;
}

function buildApplicantPayload(
  input: PublicApplicationFormValues,
  normalizedEmail: string,
  normalizedPhone: string,
) {
  const birthDate = parsePublicDateOfBirth(input.dateOfBirth);

  if (!birthDate) {
    throw new Error("Validated birth date could not be canonicalized.");
  }

  return {
    firstName: input.firstName,
    lastName: input.lastName,
    dateOfBirth: birthDate.toISOString().slice(0, 10),
    residenceAddress: input.residenceAddress,
    phoneCountryCode: input.phoneCountryCode,
    phoneNationalNumber: input.phoneNationalNumber,
    phoneE164: normalizedPhone,
    email: normalizedEmail,
    districtId: input.districtId,
    precinctId: input.precinctId,
    gdprConsent: input.gdprConsent,
  };
}

async function recordRejectedSubmissionAudit(
  prisma: PrismaClient | undefined,
  args: {
    attemptId: string;
    reason: string;
    details: Record<string, unknown>;
    now: Date;
  },
) {
  if (!prisma) {
    return;
  }

  try {
    await prisma.auditLog.create({
      data: {
        actorType: "SYSTEM",
        entityType: "PublicApplicationSubmission",
        entityId: args.attemptId,
        action: "public_registration_rejected",
        payloadJson: {
          reason: args.reason,
          ...args.details,
          createdAt: args.now.toISOString(),
        },
      },
    });
  } catch (error) {
    console.error("Failed to persist public registration rejection audit log.", {
      attemptId: args.attemptId,
      reason: args.reason,
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  return "code" in error && (error as { code?: string }).code === "P2002";
}

function validationErrorsFromIssues(issues: Array<{ path: PropertyKey[]; message: string }>) {
  const errors: PublicApplicationFieldErrors = {
    firstName: undefined,
    lastName: undefined,
    dateOfBirth: undefined,
    residenceAddress: undefined,
    phoneCountryCode: undefined,
    phoneNationalNumber: undefined,
    email: undefined,
    districtId: undefined,
    precinctId: undefined,
    gdprConsent: undefined,
    recaptchaToken: undefined,
  };

  for (const issue of issues) {
    const fieldName = issue.path[0];

    if (typeof fieldName === "string" && fieldName in errors && !errors[fieldName as keyof typeof errors]) {
      errors[fieldName as keyof PublicApplicationFieldErrors] = issue.message;
    }
  }

  return errors;
}
