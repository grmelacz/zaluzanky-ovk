import { randomUUID } from "node:crypto";
import {
  isValidPhoneNumber,
  parsePhoneNumberFromString,
} from "libphonenumber-js/max";
import type { PrismaClient } from "@/generated/prisma/client";
import { getServerEnv, type ServerEnv } from "@/server/config/env";
import { createLookupHash } from "@/lib/crypto/lookups";
import { createRuntimeLookupHash } from "@/server/crypto/lookup-hash";
import { normalizeEmail } from "@/lib/normalization/email";
import { normalizePhone } from "@/lib/normalization/phone";
import {
  type PublicApplicationClientFormInput,
  type PublicApplicationFieldErrors,
  publicApplicationSchema,
  type PublicApplicationFormValues,
  parsePublicDateOfBirth,
  validatePublicApplicationForm,
} from "@/lib/validation/public-application";
import { getCurrentPublicElection } from "@/server/public-registration/availability";
import { getMunicipalPartForPrecinctNumber } from "@/lib/brno-municipal-parts";
import { encryptApplicantPayload } from "@/server/crypto/applicant-jwe";
import {
  EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION,
  PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY,
  PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
} from "@/server/email/outbox-payload";
import { getPrismaClient } from "@/server/db/client";
import {
  createRecaptchaEnterpriseVerifier,
  type RecaptchaVerifier,
} from "@/server/recaptcha/verification";
import { revalidatePublicRegistrationViews } from "@/server/public-registration/revalidation";
import { PUBLIC_REGISTRATION_RECAPTCHA_MESSAGE } from "@/lib/recaptcha/public-registration";
import {
  isPublicRegistrationOpen,
  PUBLIC_REGISTRATION_CLOSED_MESSAGE,
} from "@/server/registration/deadline";

export const PUBLIC_REGISTRATION_ACCEPTED_STATUS = "accepted" as const;
export const PUBLIC_REGISTRATION_SHARED_CONFLICT_MESSAGE =
  "Registraci se nepodařilo dokončit. Obnov stránku a zkus to znovu.";
export const PUBLIC_REGISTRATION_VALIDATION_MESSAGE =
  "Zkontroluj označená pole.";
export const PUBLIC_REGISTRATION_INTERNAL_MESSAGE =
  "Registraci se nepodařilo zpracovat.";

export interface PublicApplicationSuccessResponse {
  applicationId: string;
  status: typeof PUBLIC_REGISTRATION_ACCEPTED_STATUS;
}

export type PublicApplicationFailureCode =
  | "validation_error"
  | "recaptcha_failed"
  | "registration_closed"
  | "registration_conflict"
  | "internal_error";

export interface PublicApplicationFailureResponse {
  code: PublicApplicationFailureCode;
  message: string;
  fieldErrors?: PublicApplicationFieldErrors;
}

export interface PublicApplicationSubmissionOutcome {
  kind:
    | "accepted"
    | "validation_error"
    | "recaptcha_failed"
    | "registration_closed"
    | "conflict"
    | "internal_error";
  status: number;
  response: PublicApplicationSuccessResponse | PublicApplicationFailureResponse;
}

export interface SubmitPublicApplicationOptions {
  prisma?: PrismaClient;
  env?: ServerEnv;
  recaptchaVerifier?: RecaptchaVerifier;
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
  const env = options.env ?? getServerEnv();

  if (!isPublicRegistrationOpen(env.REGISTRATION_DEADLINE, now)) {
    await recordRejectedSubmissionAudit(prisma, {
      attemptId,
      reason: "registration_closed",
      details: {},
      now,
    });
    return {
      kind: "registration_closed",
      status: 410,
      response: {
        code: "registration_closed",
        message: PUBLIC_REGISTRATION_CLOSED_MESSAGE,
      },
    };
  }

  const parsed = publicApplicationSchema.safeParse(input);

  if (!parsed.success) {
    await recordRejectedSubmissionAudit(prisma, {
      attemptId,
      reason: "validation_error",
      details: {
        fieldNames: parsed.error.issues
          .map((issue) => issue.path[0])
          .filter((value) => typeof value === "string"),
      },
      now,
    });

    return {
      kind: "validation_error",
      status: 400,
      response: {
        code: "validation_error",
        message: PUBLIC_REGISTRATION_VALIDATION_MESSAGE,
        fieldErrors: validatePublicApplicationForm(
          input as PublicApplicationClientFormInput,
        ),
      },
    };
  }

  const recaptchaVerifier =
    options.recaptchaVerifier ??
    createRecaptchaEnterpriseVerifier({
      env,
    });
  const trustedClientIp = options.trustedClientIp ?? null;
  const recaptchaResult = await recaptchaVerifier({
    responseToken: parsed.data.recaptchaToken,
    remoteIp: trustedClientIp,
  });

  if (!recaptchaResult.ok) {
    await recordRejectedSubmissionAudit(prisma, {
      attemptId,
      reason: `recaptcha_${recaptchaResult.reason}`,
      details: {
        hostname: recaptchaResult.hostname,
        action: recaptchaResult.action,
        score: recaptchaResult.score,
        errorCodes: recaptchaResult.errorCodes,
        httpStatus: recaptchaResult.httpStatus,
        responseBody: recaptchaResult.responseBody,
      },
      now,
    });

    return {
      kind: "recaptcha_failed",
      status: 400,
      response: {
        code: "recaptcha_failed",
        message: PUBLIC_REGISTRATION_RECAPTCHA_MESSAGE,
      },
    };
  }

  const normalizedEmail = normalizeEmail(parsed.data.email);
  const normalizedPhone = canonicalizePhone(
    parsed.data.phoneCountryCode,
    parsed.data.phoneNationalNumber,
  );
  const emailHash = createRuntimeLookupHash(
    "email",
    normalizedEmail,
    env.APPLICANT_LOOKUP_HMAC_KEY,
    env.APPLICANT_LOOKUP_HASH_VERSION,
  );
  const phoneHash = createRuntimeLookupHash(
    "phone",
    normalizedPhone,
    env.APPLICANT_LOOKUP_HMAC_KEY,
    env.APPLICANT_LOOKUP_HASH_VERSION,
  );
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
        message: PUBLIC_REGISTRATION_INTERNAL_MESSAGE,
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
          pollingPlaceId: parsed.data.pollingPlaceId,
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
      });

      if (!precinct) {
        return null;
      }

      const duplicate = await tx.application.findFirst({
        where: {
          electionId: election.id,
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

      const applicationPayload = buildApplicantPayload(
        parsed.data,
        normalizedEmail,
        normalizedPhone,
      );
      const encryptedPayload = await encryptApplicantPayload(
        {
          schemaVersion: 2,
          firstName: applicationPayload.firstName,
          lastName: applicationPayload.lastName,
          dateOfBirth: applicationPayload.dateOfBirth,
          residenceAddress: applicationPayload.residenceAddress,
          phoneE164: applicationPayload.phoneE164,
          email: applicationPayload.email,
          pollingPlaceId: applicationPayload.pollingPlaceId,
          precinctId: applicationPayload.precinctId,
          gdprConsent: true,
        },
        {
          keyId: env.APPLICANT_ENCRYPTION_KEY_ID,
          publicJwkB64url: env.APPLICANT_ENCRYPTION_PUBLIC_JWK_B64URL,
        },
      );
      const application = await tx.application.create({
        data: {
          electionId: election.id,
          precinctId: precinct.id,
          status: "ACTIVE",
          encryptedPayload,
          encryptionVersion: 2,
          encryptionKeyId: env.APPLICANT_ENCRYPTION_KEY_ID,
          emailHash,
          phoneHash,
          lookupHashVersion: env.APPLICANT_LOOKUP_HASH_VERSION,
          submittedIpHash,
        },
        select: {
          id: true,
        },
      });

      const locationSnapshot = {
        municipalPartName: municipalPartName(precinct),
        precinctNumber: precinct.precinctNumber,
        pollingPlaceName: precinct.pollingPlace.name,
        pollingPlaceAddress: precinct.pollingPlace.address,
      };

      await tx.auditLog.create({
        data: {
          actorType: "SYSTEM",
          entityType: "Application",
          entityId: application.id,
          action: "public_registration_created",
          payloadJson: {
            electionId: election.id,
            pollingPlaceId: precinct.pollingPlace.id,
            precinctId: precinct.id,
            recaptchaHostname: recaptchaResult.hostname,
            recaptchaAction: recaptchaResult.action,
            recaptchaScore: recaptchaResult.score,
            submittedIpHashPresent: submittedIpHash !== null,
          },
        },
      });

      await tx.emailOutbox.create({
        data: {
          applicationId: application.id,
          templateKey: PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
          payloadJson: {
            schemaVersion: EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION,
            kind: PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
            applicationId: application.id,
            to: normalizedEmail,
            location: locationSnapshot,
          },
        },
      });

      const activeAdmins = await tx.adminUser.findMany({
        where: { isActive: true },
        select: { email: true },
      });
      await tx.emailOutbox.createMany({
        data: activeAdmins.map((admin) => ({
          applicationId: application.id,
          templateKey: PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY,
          payloadJson: {
            schemaVersion: EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION,
            kind: PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY,
            applicationId: application.id,
            to: admin.email,
            location: locationSnapshot,
          },
        })),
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
        message: PUBLIC_REGISTRATION_INTERNAL_MESSAGE,
      },
    };
  }
}

function canonicalizePhone(
  countryCode: string,
  nationalNumber: string,
): string {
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
    pollingPlaceId: input.pollingPlaceId,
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
  } catch {
    console.error(
      "Failed to persist public registration rejection audit log.",
      {
        attemptId: args.attemptId,
        reason: args.reason,
      },
    );
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  return "code" in error && (error as { code?: string }).code === "P2002";
}

function municipalPartName(precinct: {
  precinctNumber: string;
  sourcePayload: unknown;
}): string {
  const payload = precinct.sourcePayload;
  const sourceNumber =
    payload &&
    typeof payload === "object" &&
    !Array.isArray(payload) &&
    "voc" in payload &&
    typeof payload.voc === "string"
      ? payload.voc
      : precinct.precinctNumber;
  const part = getMunicipalPartForPrecinctNumber(sourceNumber);
  if (!part) throw new Error("Precinct has no municipal-part mapping.");
  return part.name;
}
