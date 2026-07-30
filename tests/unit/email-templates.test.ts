import { describe, expect, it } from "vitest";
import {
  PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY,
  PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
} from "@/server/email/outbox-payload";
import { renderOutboxEmail } from "@/server/email/templates";

const env = {
  OCI_EMAIL_FROM: "ovk-dev@z-l.cz",
  OCI_EMAIL_ADMIN_RECIPIENT: "admin@example.com",
};

const base = {
  applicationId: "cmexample0000000000000001",
  election: {
    id: "cmexample0000000000000002",
    name: "Volby",
    year: 2026,
    slug: "volby",
  },
  precinct: {
    id: "cmexample0000000000000003",
    precinctNumber: "12",
    pollingPlaceName: null,
    pollingPlaceAddress: "Park 1",
    district: {
      id: "cmexample0000000000000004",
      name: "Brno-střed",
      slug: "brno-stred",
    },
  },
};

describe("new-application email templates", () => {
  it("renders deterministic applicant confirmation with an outbox trace header", () => {
    const message = renderOutboxEmail(
      "cmexample0000000000000005",
      {
        ...base,
        kind: PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
        applicant: {
          firstName: "Eva",
          lastName: "Nováková",
          email: "eva@example.com",
        },
      },
      env,
    );

    expect(message.to).toBe("eva@example.com");
    expect(message.headers).toEqual({
      "X-OVK-Outbox-Id": "cmexample0000000000000005",
    });
    expect(message.messageId).toBe("<cmexample0000000000000005@z-l.cz>");
    expect(message.text).toContain("Okrsek: 12");
    expect(message.html).toContain("Eva Nováková");
  });

  it("uses the explicit internal recipient and escapes PII in HTML", () => {
    const message = renderOutboxEmail(
      "cmexample0000000000000006",
      {
        ...base,
        kind: PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY,
        applicant: {
          firstName: "Eva <script>",
          lastName: "Nováková",
          email: "eva@example.com",
          phoneE164: "+420777888999",
          dateOfBirth: "2000-01-02",
          residenceAddress: "Park 1",
        },
      },
      env,
    );

    expect(message.to).toBe("admin@example.com");
    expect(message.to).not.toBe(env.OCI_EMAIL_FROM);
    expect(message.html).toContain("Eva &lt;script&gt;");
    expect(message.html).not.toContain("<script>");
  });
});
