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
  pollingPlace: {
    id: string;
    name: string;
    address: string;
  };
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

export type PublicRegistrationOutboxPayload =
  | PublicRegistrationConfirmationEmailPayload
  | PublicRegistrationAdminNotificationEmailPayload;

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
    }),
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
    }),
  ],
);

export function sealEmailOutboxPayload(
  payload: PublicRegistrationOutboxPayload,
  context: EncryptionContext,
): EncryptedEnvelope {
  return sealJsonPayload(payload, context);
}
