import { z } from "zod";
import {
  PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
  type PublicRegistrationConfirmationEmailPayload,
} from "@/server/email/outbox-payload";

const controlledRecipientSchema = z.email();

export function getControlledSmokeRecipient(
  environment: {
    GMAIL_SMTP_SMOKE_ENABLED?: string | undefined;
    GMAIL_SMOKE_RECIPIENT?: string | undefined;
  },
): string {
  if (environment.GMAIL_SMTP_SMOKE_ENABLED !== "true") {
    throw new Error("Gmail SMTP smoke is disabled.");
  }
  const parsed = controlledRecipientSchema.safeParse(
    environment.GMAIL_SMOKE_RECIPIENT,
  );
  if (!parsed.success) {
    throw new Error("GMAIL_SMOKE_RECIPIENT must be a controlled email address.");
  }
  return parsed.data;
}

export function createGmailSmokePayload(
  recipient: string,
): PublicRegistrationConfirmationEmailPayload {
  return {
    kind: PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
    applicationId: "cmc0ffeed0000000000000001",
    election: {
      id: "cmc0ffeed0000000000000002",
      name: "Gmail SMTP smoke",
      year: 2026,
      slug: "gmail-smoke",
    },
    applicant: { firstName: "Test", lastName: "OVK", email: recipient },
    precinct: {
      id: "cmc0ffeed0000000000000003",
      precinctNumber: "0",
      pollingPlace: {
        id: "cmc0ffeed0000000000000004",
        name: "Test",
        address: "Test",
      },
    },
  };
}
