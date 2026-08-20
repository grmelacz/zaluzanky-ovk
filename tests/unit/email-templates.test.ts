import { describe, expect, it } from "vitest";
import {
  ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY,
  PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY,
  PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
} from "@/server/email/outbox-payload";
import { renderOutboxEmail } from "@/server/email/templates";
import type { EmailOutboxPayload } from "@/server/email/outbox-payload";

const env = {
  GMAIL_EMAIL_FROM: "sender@example.com",
} as const;
const location = {
  municipalPartName: "Brno-Žabovřesky",
  precinctNumber: "12",
  pollingPlaceName: "ZŠ Test",
  pollingPlaceAddress: "Park 1",
};
const pii = [
  "Eva Nováková",
  "eva@example.com",
  "+420777888999",
  "2000-01-02",
  "Secret 42",
  "cmsecret",
];

describe("anonymous email templates", () => {
  it.each<EmailOutboxPayload>([
    {
      schemaVersion: 3 as const,
      kind: PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
      to: "eva@example.com",
      location,
    },
    {
      schemaVersion: 3 as const,
      kind: PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY,
      to: "admin@example.com",
      location,
    },
    {
      schemaVersion: 3 as const,
      kind: ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY,
      to: "admin@example.com",
      location,
    },
  ])("renders $kind with only its location snapshot", (payload) => {
    const message = renderOutboxEmail("cmoutbox", payload, env);
    expect(message.from).toEqual({
      name: "Okrskové volební komise Za Lužánky",
      address: env.GMAIL_EMAIL_FROM,
    });
    expect(message.text).toContain("Městská část: Brno-Žabovřesky");
    expect(message.text).toContain("Volební okrsek: 12");
    expect(message.text).toContain("ZŠ Test, Park 1");
    expect(message.html).toContain("Žabovřesky");
    if (payload.kind === PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY) {
      expect(message.text).toContain(
        "Děkujeme, že pomáháš chránit demokracii.",
      );
      expect(message.html).toContain(
        "Děkujeme, že pomáháš chránit demokracii.",
      );
    }
    for (const value of pii) {
      expect(message.subject).not.toContain(value);
      expect(message.text).not.toContain(value);
      expect(message.html).not.toContain(value);
    }
  });
  it("uses applicant address only as confirmation recipient", () => {
    const message = renderOutboxEmail(
      "cmoutbox",
      {
        schemaVersion: 3,
        kind: PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
        to: "eva@example.com",
        location,
      },
      env,
    );
    expect(message.to).toBe("eva@example.com");
    expect(message.replyTo).toBe("info@za-luzanky.cz");
    expect(message.text).not.toContain("eva@example.com");
  });

  it("uses the recipient captured in an administrator notification payload", () => {
    const message = renderOutboxEmail(
      "cmoutbox",
      {
        schemaVersion: 4,
        kind: PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY,
        applicationId: "cmf9amrmw000008l4d4u6xqkq",
        to: "active-admin@example.com",
        location,
      },
      env,
    );
    expect(message.to).toBe("active-admin@example.com");
  });

  it("renders the current applicant confirmation copy", () => {
    const message = renderOutboxEmail(
      "cmoutbox",
      {
        schemaVersion: 4,
        kind: PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
        applicationId: "cmszycs0j000on0glkyl96cqb",
        to: "eva@example.com",
        location: {
          municipalPartName: "Brno-Chrlice",
          precinctNumber: "5003",
          pollingPlaceName: "Úřad městské části",
          pollingPlaceAddress: "Chrlické náměstí 1/4, Brno (Chrlice)",
        },
      },
      env,
    );
    expect(message.text).toBe(`Dobrý den,

potvrzujeme přijetí tvé registrace do okrskové volební komise.

Volby se konají v pátek 9. října 2026, 14:00–22:00 a v sobotu 10. října 2026, 08:00–14:00.

Městská část: Brno-Chrlice
Volební místo: Úřad městské části, Chrlické náměstí 1/4, Brno (Chrlice)
Volební okrsek: 5003
Číslo přihlášky: cmszycs0j000on0glkyl96cqb

Další informace k účasti ti zašleme e-mailem před volbami. Děkujeme, že pomáháš chránit demokracii.

Hnutí za Lužánky
info@za-luzanky.cz`);
    expect(message.html).toContain(
      "Volby se konají v pátek 9. října 2026, 14:00–22:00 a v sobotu 10. října 2026, 08:00–14:00.",
    );
    expect(message.html).toContain("Hnutí za Lužánky");
    expect(message.html).toContain("mailto:info@za-luzanky.cz");
  });

  it("encodes hostile location text as HTML text nodes", () => {
    const hostileLocation = {
      municipalPartName: `<tag>&\"'`,
      precinctNumber: "12",
      pollingPlaceName: "<img src=x>",
      pollingPlaceAddress: "&copy;\nBrno",
    };
    const message = renderOutboxEmail(
      "cmoutbox",
      {
        schemaVersion: 3,
        kind: PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
        to: "eva@example.com",
        location: hostileLocation,
      },
      env,
    );
    expect(message.html).toContain("&lt;tag&gt;&amp;&quot;&#39;");
    expect(message.html).toContain("&lt;img src=x&gt;");
    expect(message.html).not.toContain("<img src=x>");
  });

  it.each<EmailOutboxPayload>([
    {
      schemaVersion: 4,
      kind: PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
      applicationId: "cmf9amrmw000008l4d4u6xqkq",
      to: "eva@example.com",
      location,
    },
    {
      schemaVersion: 4,
      kind: PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY,
      applicationId: "cmf9amrmw000008l4d4u6xqkq",
      to: "admin@example.com",
      location,
    },
    {
      schemaVersion: 4,
      kind: ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY,
      applicationId: "cmf9amrmw000008l4d4u6xqkq",
      to: "admin@example.com",
      location,
    },
  ])(
    "renders the immutable application ID for new $kind payloads",
    (payload) => {
      const message = renderOutboxEmail("cmoutbox", payload, env);
      expect(message.text).toContain(
        "Číslo přihlášky: cmf9amrmw000008l4d4u6xqkq",
      );
      expect(message.html).toContain("cmf9amrmw000008l4d4u6xqkq");
    },
  );
});
