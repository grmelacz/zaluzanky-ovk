import { describe, expect, it } from "vitest";
import { formatLocalizedAdminTime } from "@/components/localized-time";
import { renderOutboxEmail } from "@/server/email/templates";

describe("Phase 15 Czech presentation", () => {
  it("renders administrative timestamps in the required Czech format", () => {
    expect(formatLocalizedAdminTime("2026-06-24T05:44:00.000Z")).toMatch(/^24\.06\.2026 \d\d:44$/);
  });
  it("uses familiar Czech wording in the applicant confirmation text and HTML", () => {
    const email = renderOutboxEmail("outbox", { schemaVersion: 4, kind: "public-registration-confirmation", to: "eva@example.com", applicationId: "cmf1234567890123456789012", location: { municipalPartName: "Brno-střed", precinctNumber: "1", pollingPlaceName: "Místo", pollingPlaceAddress: "Adresa" } }, { GMAIL_EMAIL_FROM: "sender@example.com" });
    expect(email.text).toContain("přijetí tvé registrace");
    expect(email.html).toContain("ti zašleme");
  });
});
