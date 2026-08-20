import { describe, expect, it } from "vitest";
import { formatLocalizedAdminTime } from "@/components/localized-time";
import {
  getPublicRegistrationAcknowledgement,
  PUBLIC_REGISTRATION_ACKNOWLEDGEMENT_FOOTNOTE,
} from "@/lib/public-registration/acknowledgement";
import {
  adminApplicationListSchema,
  adminApplicationSearchSchema,
} from "@/lib/validation/admin-applications";
import { renderOutboxEmail } from "@/server/email/templates";

describe("Phase 15 Czech presentation", () => {
  it("renders administrative timestamps in the required Czech format", () => {
    expect(formatLocalizedAdminTime("2026-06-24T05:44:00.000Z")).toMatch(
      /^24\.06\.2026 \d\d:44$/,
    );
  });
  it("uses familiar Czech wording in the applicant confirmation text and HTML", () => {
    const email = renderOutboxEmail(
      "outbox",
      {
        schemaVersion: 4,
        kind: "public-registration-confirmation",
        to: "eva@example.com",
        applicationId: "cmf1234567890123456789012",
        location: {
          municipalPartName: "Brno-střed",
          precinctNumber: "1",
          pollingPlaceName: "Místo",
          pollingPlaceAddress: "Adresa",
        },
      },
      { GMAIL_EMAIL_FROM: "sender@example.com" },
    );
    expect(email.text).toContain("přijetí tvé registrace");
    expect(email.html).toContain("ti zašleme");
  });

  it("renders the acknowledgement before and after municipal-part selection", () => {
    expect(getPublicRegistrationAcknowledgement()).toBe(
      "Prohlašuji, že ve vybrané městské části nekandiduji* a beru na vědomí",
    );
    expect(getPublicRegistrationAcknowledgement("Brno-střed")).toBe(
      "Prohlašuji, že v MČ Brno-střed nekandiduji* a beru na vědomí",
    );
    expect(PUBLIC_REGISTRATION_ACKNOWLEDGEMENT_FOOTNOTE).toContain(
      "§ 37 písm. b) zákona č. 88/2024 Sb.",
    );
  });

  it("keeps application-list lookup fields out of the list contract", () => {
    expect(
      adminApplicationListSchema.safeParse({ lookupValue: "eva@example.com" })
        .success,
    ).toBe(false);
  });

  it("validates the protected search contract while allowing application ID precedence", () => {
    expect(adminApplicationSearchSchema.safeParse({}).success).toBe(false);
    expect(
      adminApplicationSearchSchema.safeParse({
        applicationId: "cmf1234567890123456789012",
        lookupValue: "eva@example.com",
      }).success,
    ).toBe(true);
  });
});
