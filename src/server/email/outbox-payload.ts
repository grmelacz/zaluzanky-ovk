import { z } from "zod";

export const PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY =
  "public-registration-confirmation";
export const PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY =
  "public-registration-admin-notification";
export const ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY =
  "admin-application-released";
export const EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION = 4 as const;
export const PREVIOUS_EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION = 3 as const;

export interface EmailLocationSnapshot {
  municipalPartName: string;
  precinctNumber: string;
  pollingPlaceName: string;
  pollingPlaceAddress: string;
}

export interface PublicRegistrationConfirmationEmailPayload {
  schemaVersion: 3 | 4;
  kind: typeof PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY;
  applicationId?: string | undefined;
  to: string;
  location: EmailLocationSnapshot;
}
export interface PublicRegistrationAdminNotificationEmailPayload {
  schemaVersion: 3 | 4;
  kind: typeof PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY;
  applicationId?: string | undefined;
  to: string;
  location: EmailLocationSnapshot;
}
export interface AdminApplicationReleasedEmailPayload {
  schemaVersion: 3 | 4;
  kind: typeof ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY;
  applicationId?: string | undefined;
  to: string;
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
    municipalPartName: z.string().trim().min(1),
    precinctNumber: z.string().trim().min(1),
    pollingPlaceName: z.string().trim().min(1),
    pollingPlaceAddress: z.string().trim().min(1),
  })
  .strict();

const payloadBase = z
  .object({
    schemaVersion: z.union([
      z.literal(PREVIOUS_EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION),
      z.literal(EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION),
    ]),
    applicationId: z.string().cuid().optional(),
    location: locationSchema,
  })
  .superRefine((value, context) => {
    if (
      value.schemaVersion === EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION &&
      !value.applicationId
    )
      context.addIssue({
        code: "custom",
        message: "Application ID is required for v4 payloads.",
      });
  });

export const emailOutboxPayloadSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal(PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY),
      to: z.email(),
    })
    .extend(payloadBase.shape)
    .strict()
    .superRefine((value, context) => {
      if (value.schemaVersion === 4 && !value.applicationId)
        context.addIssue({
          code: "custom",
          message: "Application ID is required for v4 payloads.",
        });
    }),
  z
    .object({
      kind: z.literal(PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY),
      to: z.email(),
    })
    .extend(payloadBase.shape)
    .strict()
    .superRefine((value, context) => {
      if (value.schemaVersion === 4 && !value.applicationId)
        context.addIssue({
          code: "custom",
          message: "Application ID is required for v4 payloads.",
        });
    }),
  z
    .object({
      kind: z.literal(ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY),
      to: z.email(),
    })
    .extend(payloadBase.shape)
    .strict()
    .superRefine((value, context) => {
      if (value.schemaVersion === 4 && !value.applicationId)
        context.addIssue({
          code: "custom",
          message: "Application ID is required for v4 payloads.",
        });
    }),
]);

export const publicRegistrationOutboxPayloadSchema = emailOutboxPayloadSchema;
