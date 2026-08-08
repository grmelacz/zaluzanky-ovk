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
export const EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION = 2 as const;

export interface EmailLocationSnapshot {
  cityQuarterName: string;
  precinctNumber: string;
  pollingPlaceName: string;
  pollingPlaceAddress: string;
}

export interface PublicRegistrationConfirmationEmailPayload {
  schemaVersion: typeof EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION;
  kind: typeof PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY;
  to: string;
  location: EmailLocationSnapshot;
}
export interface PublicRegistrationAdminNotificationEmailPayload {
  schemaVersion: typeof EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION;
  kind: typeof PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY;
  location: EmailLocationSnapshot;
}
export interface AdminApplicationReleasedEmailPayload {
  schemaVersion: typeof EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION;
  kind: typeof ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY;
  location: EmailLocationSnapshot;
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

const locationSchema = z
  .object({
    cityQuarterName: z.string().trim().min(1),
    precinctNumber: z.string().trim().min(1),
    pollingPlaceName: z.string().trim().min(1),
    pollingPlaceAddress: z.string().trim().min(1),
  })
  .strict();

export const emailOutboxPayloadSchema = z.discriminatedUnion("kind", [
  z
    .object({
      schemaVersion: z.literal(EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION),
      kind: z.literal(PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY),
      to: z.email(),
      location: locationSchema,
    })
    .strict(),
  z
    .object({
      schemaVersion: z.literal(EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION),
      kind: z.literal(PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY),
      location: locationSchema,
    })
    .strict(),
  z
    .object({
      schemaVersion: z.literal(EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION),
      kind: z.literal(ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY),
      location: locationSchema,
    })
    .strict(),
]);

export const publicRegistrationOutboxPayloadSchema = z.discriminatedUnion(
  "kind",
  [
    z
      .object({
        schemaVersion: z.literal(EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION),
        kind: z.literal(PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY),
        to: z.email(),
        location: locationSchema,
      })
      .strict(),
    z
      .object({
        schemaVersion: z.literal(EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION),
        kind: z.literal(PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY),
        location: locationSchema,
      })
      .strict(),
  ],
);

export function sealEmailOutboxPayload(
  payload: EmailOutboxPayload,
  context: EncryptionContext,
): EncryptedEnvelope {
  return sealJsonPayload(emailOutboxPayloadSchema.parse(payload), context);
}
