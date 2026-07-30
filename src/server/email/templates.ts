import type { EmailDeliveryEnv } from "@/server/config/env";
import {
  PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY,
  PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
  type PublicRegistrationOutboxPayload,
} from "@/server/email/outbox-payload";

export interface RenderedEmail {
  to: string;
  from: string;
  subject: string;
  text: string;
  html: string;
  messageId: string;
  headers: Record<string, string>;
}

export class EmailTemplateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmailTemplateError";
  }
}

export function renderOutboxEmail(
  outboxId: string,
  payload: PublicRegistrationOutboxPayload,
  env: Pick<EmailDeliveryEnv, "OCI_EMAIL_FROM" | "OCI_EMAIL_ADMIN_RECIPIENT">,
): RenderedEmail {
  const messageId = `<${outboxId}@${senderDomain(env.OCI_EMAIL_FROM)}>`;
  const base = {
    from: env.OCI_EMAIL_FROM,
    messageId,
    headers: { "X-OVK-Outbox-Id": outboxId },
  };

  switch (payload.kind) {
    case PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY:
      return {
        ...base,
        to: payload.applicant.email,
        subject: "Potvrzení registrace do okrskové volební komise",
        text: confirmationText(payload),
        html: confirmationHtml(payload),
      };
    case PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY:
      return {
        ...base,
        to: env.OCI_EMAIL_ADMIN_RECIPIENT,
        subject: "Nová registrace do okrskové volební komise",
        text: adminNotificationText(payload),
        html: adminNotificationHtml(payload),
      };
    default:
      throw new EmailTemplateError("Unsupported outbox template.");
  }
}

function confirmationText(
  payload: Extract<
    PublicRegistrationOutboxPayload,
    { kind: typeof PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY }
  >,
): string {
  return [
    `Dobrý den, ${payload.applicant.firstName} ${payload.applicant.lastName},`,
    "",
    `potvrzujeme přijetí registrace pro ${payload.election.name} ${payload.election.year}.`,
    `Okrsek: ${payload.precinct.precinctNumber} (${payload.precinct.district.name})`,
    `Volební místnost: ${payload.precinct.pollingPlaceAddress}`,
    "",
    "Hnutí Za Lužánky",
  ].join("\n");
}

function adminNotificationText(
  payload: Extract<
    PublicRegistrationOutboxPayload,
    { kind: typeof PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY }
  >,
): string {
  return [
    "Nová registrace do okrskové volební komise.",
    "",
    `Jméno: ${payload.applicant.firstName} ${payload.applicant.lastName}`,
    `Datum narození: ${payload.applicant.dateOfBirth}`,
    `Adresa: ${payload.applicant.residenceAddress}`,
    `E-mail: ${payload.applicant.email}`,
    `Telefon: ${payload.applicant.phoneE164}`,
    `Okrsek: ${payload.precinct.precinctNumber} (${payload.precinct.district.name})`,
    `Volební místnost: ${payload.precinct.pollingPlaceAddress}`,
  ].join("\n");
}

function confirmationHtml(
  payload: Extract<
    PublicRegistrationOutboxPayload,
    { kind: typeof PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY }
  >,
): string {
  return `<p>Dobrý den, ${escapeHtml(payload.applicant.firstName)} ${escapeHtml(payload.applicant.lastName)},</p><p>potvrzujeme přijetí registrace pro ${escapeHtml(payload.election.name)} ${payload.election.year}.</p><ul><li>Okrsek: ${escapeHtml(payload.precinct.precinctNumber)} (${escapeHtml(payload.precinct.district.name)})</li><li>Volební místnost: ${escapeHtml(payload.precinct.pollingPlaceAddress)}</li></ul><p>Hnutí Za Lužánky</p>`;
}

function adminNotificationHtml(
  payload: Extract<
    PublicRegistrationOutboxPayload,
    { kind: typeof PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY }
  >,
): string {
  return `<p>Nová registrace do okrskové volební komise.</p><dl><dt>Jméno</dt><dd>${escapeHtml(payload.applicant.firstName)} ${escapeHtml(payload.applicant.lastName)}</dd><dt>Datum narození</dt><dd>${escapeHtml(payload.applicant.dateOfBirth)}</dd><dt>Adresa</dt><dd>${escapeHtml(payload.applicant.residenceAddress)}</dd><dt>E-mail</dt><dd>${escapeHtml(payload.applicant.email)}</dd><dt>Telefon</dt><dd>${escapeHtml(payload.applicant.phoneE164)}</dd><dt>Okrsek</dt><dd>${escapeHtml(payload.precinct.precinctNumber)} (${escapeHtml(payload.precinct.district.name)})</dd><dt>Volební místnost</dt><dd>${escapeHtml(payload.precinct.pollingPlaceAddress)}</dd></dl>`;
}

function senderDomain(address: string): string {
  const domain =
    address.lastIndexOf("@") >= 0
      ? address.slice(address.lastIndexOf("@") + 1)
      : "localhost";
  if (!domain) throw new EmailTemplateError("Sender domain is missing.");
  return domain;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
