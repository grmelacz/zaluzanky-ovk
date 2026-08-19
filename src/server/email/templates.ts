import type { EmailDeliveryEnv } from "@/server/config/env";
import {
  ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY,
  PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY,
  PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
  type EmailLocationSnapshot,
  type EmailOutboxPayload,
} from "@/server/email/outbox-payload";

export interface RenderedEmail {
  to: string;
  from: { name: string; address: string };
  replyTo?: string;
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

function locationLines(location: EmailLocationSnapshot): string[] {
  return [
    `Městská část: ${location.municipalPartName}`,
    `Volební okrsek: ${location.precinctNumber}`,
    `Volební místo: ${location.pollingPlaceName}, ${location.pollingPlaceAddress}`,
  ];
}

function locationHtml(location: EmailLocationSnapshot): string {
  return `<ul><li>Městská část: ${encodeHtmlText(location.municipalPartName)}</li><li>Volební okrsek: ${encodeHtmlText(location.precinctNumber)}</li><li>Volební místo: ${encodeHtmlText(location.pollingPlaceName)}, ${encodeHtmlText(location.pollingPlaceAddress)}</li></ul>`;
}

function applicationIdLines(applicationId: string | undefined): string[] {
  return applicationId ? [`Číslo přihlášky: ${applicationId}`] : [];
}

function applicationIdHtml(applicationId: string | undefined): string {
  return applicationId
    ? `<p>Číslo přihlášky: <code>${encodeHtmlText(applicationId)}</code></p>`
    : "";
}

function confirmationLocationLines(
  location: EmailLocationSnapshot,
  applicationId: string | undefined,
): string[] {
  return [
    `Městská část: ${location.municipalPartName}`,
    `Volební místo: ${location.pollingPlaceName}, ${location.pollingPlaceAddress}`,
    `Volební okrsek: ${location.precinctNumber}`,
    ...applicationIdLines(applicationId),
  ];
}

function confirmationLocationHtml(
  location: EmailLocationSnapshot,
  applicationId: string | undefined,
): string {
  return `<ul><li>Městská část: ${encodeHtmlText(location.municipalPartName)}</li><li>Volební místo: ${encodeHtmlText(location.pollingPlaceName)}, ${encodeHtmlText(location.pollingPlaceAddress)}</li><li>Volební okrsek: ${encodeHtmlText(location.precinctNumber)}</li>${applicationId ? `<li>Číslo přihlášky: <code>${encodeHtmlText(applicationId)}</code></li>` : ""}</ul>`;
}

export function renderOutboxEmail(
  outboxId: string,
  payload: EmailOutboxPayload,
  env: Pick<
    EmailDeliveryEnv,
    "GMAIL_EMAIL_FROM" | "GMAIL_EMAIL_ADMIN_RECIPIENT"
  >,
): RenderedEmail {
  const base = {
    from: {
      name: "Okrskové volební komise Za Lužánky",
      address: env.GMAIL_EMAIL_FROM,
    },
    messageId: `<${outboxId}@${senderDomain(env.GMAIL_EMAIL_FROM)}>`,
    headers: { "X-OVK-Outbox-Id": outboxId },
  };

  switch (payload.kind) {
    case PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY:
      return {
        ...base,
        to: payload.to,
        replyTo: "info@za-luzanky.cz",
        subject: "Potvrzení registrace do okrskové volební komise",
        text: [
          "Dobrý den,",
          "",
          "potvrzujeme přijetí Vaší registrace do okrskové volební komise.",
          "",
          "Volby se konají v pátek 9. října 2026, 14:00–22:00 a v sobotu 10. října 2026, 08:00–14:00.",
          "",
          ...confirmationLocationLines(payload.location, payload.applicationId),
          "",
          "Další informace k účasti Vám zašleme e-mailem před volbami. Děkujeme, že pomáháte chránit demokracii.",
          "",
          "Hnutí za Lužánky",
          "info@za-luzanky.cz",
        ].join("\n"),
        html: `<p>Dobrý den,</p><p>potvrzujeme přijetí Vaší registrace do okrskové volební komise.</p><p>Volby se konají v pátek 9. října 2026, 14:00–22:00 a v sobotu 10. října 2026, 08:00–14:00.</p>${confirmationLocationHtml(payload.location, payload.applicationId)}<p>Další informace k účasti Vám zašleme e-mailem před volbami. Děkujeme, že pomáháte chránit demokracii.</p><p>Hnutí za Lužánky<br><a href="mailto:info@za-luzanky.cz">info@za-luzanky.cz</a></p>`,
      };
    case PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY:
      return {
        ...base,
        to: env.GMAIL_EMAIL_ADMIN_RECIPIENT,
        subject: "Nová registrace do okrskové volební komise",
        text: [
          "Došlo k nové OVK registraci.",
          "",
          ...applicationIdLines(payload.applicationId),
          ...locationLines(payload.location),
          "",
          "Systém OVK Za Lužánky",
        ].join("\n"),
        html: `<p>Došlo k nové OVK registraci.</p>${applicationIdHtml(payload.applicationId)}${locationHtml(payload.location)}<p>Systém OVK Za Lužánky</p>`,
      };
    case ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY:
      return {
        ...base,
        to: env.GMAIL_EMAIL_ADMIN_RECIPIENT,
        subject: "Uvolněná registrace do okrskové volební komise",
        text: [
          "Registrace byla uvolněna.",
          "",
          ...applicationIdLines(payload.applicationId),
          ...locationLines(payload.location),
          "",
          "Systém OVK Za Lužánky",
        ].join("\n"),
        html: `<p>Registrace byla uvolněna.</p>${applicationIdHtml(payload.applicationId)}${locationHtml(payload.location)}<p>Systém OVK Za Lužánky</p>`,
      };
  }
}

function senderDomain(address: string): string {
  const domain = address.slice(address.lastIndexOf("@") + 1);
  if (!domain) throw new EmailTemplateError("Sender domain is missing.");
  return domain;
}

/** Encodes untrusted values used only as HTML text-node content. */
function encodeHtmlText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
