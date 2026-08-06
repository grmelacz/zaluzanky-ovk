import { describe, expect, it } from "vitest";
import {
  ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY,
  PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY,
  PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
} from "@/server/email/outbox-payload";
import { renderOutboxEmail } from "@/server/email/templates";

const env = {
  GMAIL_EMAIL_FROM: "sender@example.com",
  GMAIL_EMAIL_ADMIN_RECIPIENT: "admin@example.com",
} as const;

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
    pollingPlace: {
      id: "cmexample0000000000000004",
      name: "ZŠ",
      address: "Park 1",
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
    expect(message.messageId).toBe("<cmexample0000000000000005@gmail.com>");
    expect(message.text).toContain("Volební okrsek: 12");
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
    expect(message.to).not.toBe(env.GMAIL_EMAIL_FROM);
    expect(message.html).toContain("Eva &lt;script&gt;");
    expect(message.html).not.toContain("<script>");
  });

  it("renders a metadata-only release notification with stable trace headers", () => {
    const message = renderOutboxEmail(
      "cmexample0000000000000007",
      {
        kind: ADMIN_APPLICATION_RELEASED_TEMPLATE_KEY,
        applicationId: "cmexample0000000000000001",
        electionId: "cmexample0000000000000002",
        precinctId: "cmexample0000000000000003",
        releasedAt: "2026-08-04T12:00:00.000Z",
        releasedByAdminId: "cmexample0000000000000008",
      },
      env,
    );

    expect(message).toMatchObject({
      to: env.GMAIL_EMAIL_ADMIN_RECIPIENT,
      from: env.GMAIL_EMAIL_FROM,
      subject: "Uvolněná registrace do okrskové volební komise",
      messageId: "<cmexample0000000000000007@gmail.com>",
      headers: { "X-OVK-Outbox-Id": "cmexample0000000000000007" },
    });
    expect(message.text).toContain("Aplikace: cmexample0000000000000001");
    expect(message.html).toContain("Administrátor");
    expect(message.text).not.toContain("release reason");
    expect(message.html).not.toContain("@example.com");
  });
});
