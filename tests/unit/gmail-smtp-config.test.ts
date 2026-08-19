import { describe, expect, it } from "vitest";
import {
  getEmailDeliveryEnv,
  getServerEnv,
  getWorkerEnv,
} from "@/server/config/env";
import {
  createGmailSmokePayload,
  getControlledSmokeRecipient,
} from "@/server/email/smoke";
import { publicRegistrationOutboxPayloadSchema } from "@/server/email/outbox-payload";

const base = {
  DATABASE_URL: "postgresql://ovk:ovk@127.0.0.1:5433/ovk_2026_test",
  AUTH_SECRET: "0123456789abcdef0123456789abcdef",
  OVK_BASE_URL: "https://dev.example.org",
  APPLICANT_LOOKUP_HMAC_KEY: "0123456789abcdef0123456789abcdef",
  APPLICANT_ENCRYPTION_KEY_ID: "test-k1",
  APPLICANT_ENCRYPTION_PUBLIC_JWK_B64URL:
    "eyJjcnYiOiJYMjU1MTkiLCJ4IjoiNGFWZXFGWkFXRi16b2d6YlFBWXk2U3ZqMmp1dXBCbEd6Mlo3WFR2bmxuSSIsImt0eSI6Ik9LUCJ9",
  RECAPTCHA_SITE_KEY: "test-key",
  RECAPTCHA_API_KEY: "test-key",
  MAPY_API_KEY: "test-key",
  GMAIL_SMTP_HOST: "smtp.gmail.com",
  GMAIL_SMTP_PORT: "587",
  GMAIL_SMTP_USERNAME: "sender@example.com",
  GMAIL_SMTP_APP_PASSWORD: "abcdefghijklmnop",
  GMAIL_EMAIL_FROM: "sender@example.com",
  GMAIL_EMAIL_ADMIN_RECIPIENT: "ops@example.com",
} as const;

describe("Gmail SMTP environment", () => {
  it("allows the worker to validate only its database and Gmail configuration", () => {
    expect(
      getWorkerEnv({
        DATABASE_URL: base.DATABASE_URL,
        GMAIL_SMTP_HOST: base.GMAIL_SMTP_HOST,
        GMAIL_SMTP_PORT: base.GMAIL_SMTP_PORT,
        GMAIL_SMTP_USERNAME: base.GMAIL_SMTP_USERNAME,
        GMAIL_SMTP_APP_PASSWORD: base.GMAIL_SMTP_APP_PASSWORD,
        GMAIL_EMAIL_FROM: base.GMAIL_EMAIL_FROM,
        GMAIL_EMAIL_ADMIN_RECIPIENT: base.GMAIL_EMAIL_ADMIN_RECIPIENT,
      }),
    ).toMatchObject({ DATABASE_URL: base.DATABASE_URL, GMAIL_SMTP_PORT: 587 });
  });

  it("requires the locked STARTTLS host, sender, username, and 16-character app password", () => {
    expect(getEmailDeliveryEnv(getServerEnv(base))).toMatchObject({
      GMAIL_SMTP_PORT: 587,
    });
    expect(() => getServerEnv({ ...base, GMAIL_SMTP_PORT: "465" })).toThrow(
      "GMAIL_SMTP_PORT",
    );
    expect(() =>
      getServerEnv({ ...base, GMAIL_EMAIL_FROM: "sender@example.com" }),
    ).toThrow("GMAIL_EMAIL_FROM");
    expect(() =>
      getServerEnv({ ...base, GMAIL_SMTP_APP_PASSWORD: "short" }),
    ).toThrow("GMAIL_SMTP_APP_PASSWORD");
  });

  it("requires a distinct internal recipient for worker delivery", () => {
    expect(() =>
      getEmailDeliveryEnv(
        getServerEnv({ ...base, GMAIL_EMAIL_ADMIN_RECIPIENT: undefined }),
      ),
    ).toThrow("GMAIL_EMAIL_ADMIN_RECIPIENT");
    expect(() =>
      getEmailDeliveryEnv(
        getServerEnv({
          ...base,
          GMAIL_EMAIL_ADMIN_RECIPIENT: "ZALUZANKY.OVK@GMAIL.COM",
        }),
      ),
    ).toThrow("must differ");
  });

  it("requires an explicit opt-in and a controlled recipient for a live smoke", () => {
    expect(() => getControlledSmokeRecipient({})).toThrow("disabled");
    expect(() =>
      getControlledSmokeRecipient({ GMAIL_SMTP_SMOKE_ENABLED: "true" }),
    ).toThrow("GMAIL_SMOKE_RECIPIENT");
    expect(
      getControlledSmokeRecipient({
        GMAIL_SMTP_SMOKE_ENABLED: "true",
        GMAIL_SMOKE_RECIPIENT: "controlled@example.com",
      }),
    ).toBe("controlled@example.com");
  });

  it("creates a schema-valid encrypted-outbox smoke payload", () => {
    const payload = publicRegistrationOutboxPayloadSchema.parse(
      createGmailSmokePayload("controlled@example.com"),
    );
    expect(payload.kind).toBe("public-registration-confirmation");
    if (payload.kind === "public-registration-confirmation")
      expect(payload.to).toBe("controlled@example.com");
  });
});
