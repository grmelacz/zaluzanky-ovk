import type {
  EncryptionContext,
  EncryptedEnvelope,
} from "@/server/crypto/envelope";
import { sealJsonPayload } from "@/server/crypto/envelope";
import { z } from "zod";

export const PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY =
  "public-registration-confirmation";
export const PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY =
  "public-registration-admin-notification";
export const ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY =
  "admin-application-released";

export interface PublicRegistrationApplicantSnapshot {
  firstName: string;
  lastName: string;
  email: string;
  phoneE164: string;
  dateOfBirth: string;
  residenceAddress: string;
}
export interface PublicRegistrationPrecinctSnapshot {
  id: string;
  precinctNumber: string;
  pollingPlace: { id: string; name: string; address: string };
}
export interface PublicRegistrationElectionSnapshot {
  id: string;
  name: string;
  year: number;
  slug: string;
}

export interface PublicRegistrationConfirmationEmailPayload {
  kind: typeof PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY;
  applicationId: string;
  election: PublicRegistrationElectionSnapshot;
  applicant: Pick<
    PublicRegistrationApplicantSnapshot,
    "firstName" | "lastName" | "email"
  >;
  precinct: PublicRegistrationPrecinctSnapshot;
}
export interface PublicRegistrationAdminNotificationEmailPayload {
  kind: typeof PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY;
  applicationId: string;
  election: PublicRegistrationElectionSnapshot;
  applicant: PublicRegistrationApplicantSnapshot;
  precinct: PublicRegistrationPrecinctSnapshot;
}
export interface AdminApplicationReleasedEmailPayload {
  kind: typeof ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY;
  applicationId: string;
  electionId: string;
  precinctId: string;
  releasedAt: string;
  releasedByAdminId: string;
}
export type EmailOutboxPayload =
  | PublicRegistrationConfirmationEmailPayload
  | PublicRegistrationAdminNotificationEmailPayload
  | AdminApplicationReleasedEmailPayload;
export type PublicRegistrationOutboxPayload = Extract<
  EmailOutboxPayload,
  {
    kind:
      | typeof PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY
      | typeof PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY;
  }
>;

const electionSnapshotSchema = z.object({
  id: z.string().cuid(),
  name: z.string().min(1),
  year: z.number().int(),
  slug: z.string().min(1),
});
const precinctSnapshotSchema = z.object({
  id: z.string().min(1),
  precinctNumber: z.string().min(1),
  pollingPlace: z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    address: z.string().min(1),
  }),
});
export const emailOutboxPayloadSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal(PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY),
    applicationId: z.string().cuid(),
    election: electionSnapshotSchema,
    applicant: z.object({
      firstName: z.string().min(1),
      lastName: z.string().min(1),
      email: z.email(),
    }),
    precinct: precinctSnapshotSchema,
  }).strict(),
  z.object({
    kind: z.literal(PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY),
    applicationId: z.string().cuid(),
    election: electionSnapshotSchema,
    applicant: z.object({
      firstName: z.string().min(1),
      lastName: z.string().min(1),
      email: z.email(),
      phoneE164: z.string().min(1),
      dateOfBirth: z.string().date(),
      residenceAddress: z.string().min(1),
    }),
    precinct: precinctSnapshotSchema,
  }).strict(),
  z.object({
    kind: z.literal(ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY),
    applicationId: z.string().cuid(),
    electionId: z.string().cuid(),
    precinctId: z.string().cuid(),
    releasedAt: z.string().datetime({ offset: true }),
    releasedByAdminId: z.string().cuid(),
  }).strict(),
]);
export const publicRegistrationOutboxPayloadSchema = z.discriminatedUnion(
  "kind",
  [
    z.object({
      kind: z.literal(PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY),
      applicationId: z.string().cuid(),
      election: electionSnapshotSchema,
      applicant: z.object({
        firstName: z.string().min(1),
        lastName: z.string().min(1),
        email: z.email(),
      }),
      precinct: precinctSnapshotSchema,
    }).strict(),
    z.object({
      kind: z.literal(PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY),
      applicationId: z.string().cuid(),
      election: electionSnapshotSchema,
      applicant: z.object({
        firstName: z.string().min(1),
        lastName: z.string().min(1),
        email: z.email(),
        phoneE164: z.string().min(1),
        dateOfBirth: z.string().date(),
        residenceAddress: z.string().min(1),
      }),
      precinct: precinctSnapshotSchema,
    }).strict(),
  ],
);

export function sealEmailOutboxPayload(
  payload: EmailOutboxPayload,
  context: EncryptionContext,
): EncryptedEnvelope {
  return sealJsonPayload(payload, context);
}
