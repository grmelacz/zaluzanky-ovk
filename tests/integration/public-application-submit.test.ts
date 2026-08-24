import "dotenv/config";

import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { POST } from "@/app/api/public/applications/route";
import { bootstrapDatabase } from "@/server/bootstrap/bootstrap";
import { createLookupHash } from "@/lib/crypto/lookups";
import { createLookupV2Hash } from "@/server/crypto/lookup-hash";
import { parseApplicantJweProtectedHeader } from "@/server/crypto/applicant-jwe";
import { getPrismaClient } from "@/server/db/client";
import {
  EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION,
  publicRegistrationOutboxPayloadSchema,
} from "@/server/email/outbox-payload";
import { getPublicRegistrationReadModel } from "@/server/public-registration/availability";
import { PUBLIC_REGISTRATION_RECAPTCHA_ACTION } from "@/lib/recaptcha/public-registration";

const recaptchaFixture = vi.hoisted(() => ({
  mode: "ok" as "ok" | "low_score" | "hostname_mismatch",
}));

const testEnv = {
  NODE_ENV: "test",
  DATABASE_URL:
    process.env.DATABASE_URL ?? "postgresql://ovk:ovk@127.0.0.1:5433/ovk_2026",
  AUTH_SECRET: "0123456789abcdef0123456789abcdef",
  AUTH_TRUST_HOST: "true",
  OVK_BASE_URL: "https://dev.example.org",
  REGISTRATION_DEADLINE: new Date("2030-01-01T00:00:00.000Z"),
  APPLICANT_LOOKUP_HMAC_KEY:
    "integration-test-lookup-secret-with-enough-length",
  APPLICANT_LOOKUP_HASH_VERSION: 2,
  APPLICANT_ENCRYPTION_KEY_ID: "T-L8E73y_YlCGsXpOxIoJoyTLnpYRheB9BRD3-xf1Pk",
  APPLICANT_ENCRYPTION_PUBLIC_JWK_B64URL:
    "eyJjcnYiOiJYMjU1MTkiLCJ4IjoiNGFWZXFGWkFXRi16b2d6YlFBWXk2U3ZqMmp1dXBCbEd6Mlo3WFR2bmxuSSIsImt0eSI6Ik9LUCJ9",
  RECAPTCHA_SITE_KEY: "integration-site-key",
  RECAPTCHA_PROJECT_ID: "integration-project",
  RECAPTCHA_API_KEY: "integration-api-key",
  RECAPTCHA_MIN_SCORE: 0.5,
  MAPY_API_KEY: "integration-mapy-key",
  GMAIL_SMTP_HOST: "smtp.gmail.com",
  GMAIL_SMTP_PORT: 587,
  GMAIL_SMTP_USERNAME: "sender@example.com",
  GMAIL_SMTP_APP_PASSWORD: "abcdefghijklmnop",
  GMAIL_EMAIL_FROM: "sender@example.com",
} as const;

vi.mock("@/server/config/env", () => ({
  getServerEnv: () => testEnv,
  getDatabaseUrl: () => testEnv.DATABASE_URL,
}));

vi.mock("@/server/recaptcha/verification", () => ({
  createRecaptchaEnterpriseVerifier: () => async () => {
    if (recaptchaFixture.mode === "ok") {
      return {
        ok: true as const,
        hostname: "dev.example.org",
        action: PUBLIC_REGISTRATION_RECAPTCHA_ACTION,
        score: 0.8,
        challengeTimestamp: new Date(),
      };
    }
    return {
      ok: false as const,
      code: recaptchaFixture.mode,
      reason: recaptchaFixture.mode,
      errorCodes: ["synthetic-test-result"],
      hostname:
        recaptchaFixture.mode === "hostname_mismatch"
          ? "invalid.example"
          : "dev.example.org",
      action: PUBLIC_REGISTRATION_RECAPTCHA_ACTION,
      score: 0.1,
    };
  },
}));

const prisma = getPrismaClient();
const electionSlug = "public-application-submit-test";
const overrideHeaders = (mode: "ok" | "low_score" | "hostname_mismatch") => {
  recaptchaFixture.mode = mode;
  return {};
};

async function cleanup() {
  await prisma.emailOutbox.deleteMany({});
  await prisma.auditLog.deleteMany({});
  await prisma.adminUser.deleteMany({
    where: { email: { startsWith: "public-submit-admin-" } },
  });
  await prisma.election.deleteMany({
    where: {
      slug: electionSlug,
    },
  });
}

async function seedFixture() {
  await bootstrapDatabase(prisma, {
    electionSeed: {
      slug: electionSlug,
      name: "Veřejná registrace test",
      year: 2030,
      isDefault: true,
    },
    includeLocalFixtures: true,
  });
}

function buildBody(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    firstName: "Eva",
    lastName: "Nováková",
    dateOfBirth: "9. 10. 2008",
    residenceAddress: "Brno, Janáčkovo náměstí 1",
    phoneCountryCode: "+420",
    phoneNationalNumber: "777 888 999",
    email: "eva@example.com",
    pollingPlaceId: "",
    precinctId: "",
    gdprConsent: true,
    recaptchaToken: "override-token",
    ...overrides,
  };
}

async function getFixtureSelection() {
  const readModel = await getPublicRegistrationReadModel(prisma);
  const pollingPlace = readModel.pollingPlaces[0];
  const precinct = pollingPlace?.precincts[0];
  const alternatePrecinct = readModel.pollingPlaces
    .flatMap((place) => place.precincts)
    .find((candidate) => candidate.id !== precinct?.id);

  if (!pollingPlace || !precinct || !alternatePrecinct) {
    throw new Error("Missing seeded public registration fixtures.");
  }

  return {
    pollingPlace,
    precinct,
    alternatePrecinct,
  };
}

beforeEach(async () => {
  await cleanup();
  await seedFixture();
});

afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("POST /api/public/applications", () => {
  it("rejects a post-deadline request before CAPTCHA or persistence work", async () => {
    const verifier = vi.fn();
    const [applicationsBefore, outboxBefore, auditsBefore] = await Promise.all([
      prisma.application.count(),
      prisma.emailOutbox.count(),
      prisma.auditLog.count(),
    ]);
    const { submitPublicApplication } =
      await import("@/server/registration/public-application");
    const outcome = await submitPublicApplication(
      {
        ...buildBody(),
        firstName: "plaintext must not be audited",
        email: "plaintext@example.com",
      },
      {
        env: {
          ...testEnv,
          REGISTRATION_DEADLINE: new Date("2026-09-07T21:59:59.999Z"),
        },
        now: new Date("2026-09-07T22:00:00.000Z"),
        recaptchaVerifier: verifier,
      },
    );
    expect(outcome).toMatchObject({
      kind: "registration_closed",
      status: 410,
      response: {
        code: "registration_closed",
        message: "Omlouváme se, již uplynulo okno pro přihlašování.",
      },
    });
    expect(verifier).not.toHaveBeenCalled();
    await expect(prisma.application.count()).resolves.toBe(applicationsBefore);
    await expect(prisma.emailOutbox.count()).resolves.toBe(outboxBefore);
    await expect(prisma.auditLog.count()).resolves.toBe(auditsBefore + 1);
    const audit = await prisma.auditLog.findFirst({
      where: { action: "public_registration_rejected" },
      orderBy: { createdAt: "desc" },
    });
    expect(audit?.payloadJson).toMatchObject({ reason: "registration_closed" });
    expect(JSON.stringify(audit?.payloadJson)).not.toContain("plaintext");
  });

  it("accepts the final allowed deadline millisecond when all other checks pass", async () => {
    const { pollingPlace, precinct } = await getFixtureSelection();
    const { submitPublicApplication } =
      await import("@/server/registration/public-application");
    const deadline = new Date("2026-09-07T21:59:59.999Z");
    const outcome = await submitPublicApplication(
      buildBody({
        pollingPlaceId: pollingPlace.id,
        precinctId: precinct.id,
      }),
      {
        env: { ...testEnv, REGISTRATION_DEADLINE: deadline },
        now: deadline,
        recaptchaVerifier: async () => ({
          ok: true,
          hostname: "dev.example.org",
          action: PUBLIC_REGISTRATION_RECAPTCHA_ACTION,
          score: 0.8,
          challengeTimestamp: new Date(),
        }),
      },
    );

    expect(outcome).toMatchObject({ kind: "accepted", status: 201 });
    await expect(prisma.application.count()).resolves.toBe(1);
  });
  it("accepts a valid submission and writes the application, audit log, and outbox rows", async () => {
    const { pollingPlace, precinct } = await getFixtureSelection();
    await prisma.adminUser.createMany({
      data: [
        {
          email: "public-submit-admin-active-one@example.com",
          passwordHash: "not-used",
          role: "ADMIN",
          isActive: true,
        },
        {
          email: "public-submit-admin-active-two@example.com",
          passwordHash: "not-used",
          role: "ADMIN",
          isActive: true,
        },
        {
          email: "public-submit-admin-inactive@example.com",
          passwordHash: "not-used",
          role: "ADMIN",
          isActive: false,
        },
      ],
    });

    const response = await POST(
      new Request("https://dev.example.org/api/public/applications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...overrideHeaders("ok"),
          "X-Forwarded-For": "203.0.113.10, 10.0.0.5",
        },
        body: JSON.stringify(
          buildBody({
            pollingPlaceId: pollingPlace.id,
            precinctId: precinct.id,
          }),
        ),
      }),
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      status: "accepted",
      applicationId: expect.any(String),
    });

    const application = await prisma.application.findFirst({
      where: {
        precinctId: precinct.id,
      },
      select: {
        id: true,
        encryptedPayload: true,
        encryptionVersion: true,
        encryptionKeyId: true,
        emailHash: true,
        phoneHash: true,
        submittedIpHash: true,
      },
    });

    expect(application).not.toBeNull();
    if (!application) {
      throw new Error("Application row missing.");
    }

    expect(application.submittedIpHash).toBe(
      createLookupHash("203.0.113.10", testEnv.APPLICANT_LOOKUP_HMAC_KEY),
    );
    expect(application.emailHash).toBe(
      createLookupV2Hash(
        "email",
        "eva@example.com",
        testEnv.APPLICANT_LOOKUP_HMAC_KEY,
      ),
    );
    expect(application.phoneHash).toBe(
      createLookupV2Hash(
        "phone",
        "+420777888999",
        testEnv.APPLICANT_LOOKUP_HMAC_KEY,
      ),
    );
    expect(application.encryptionVersion).toBe(2);
    expect(application.encryptionKeyId).toBe(
      testEnv.APPLICANT_ENCRYPTION_KEY_ID,
    );

    expect(application.encryptedPayload).toBeTruthy();
    expect(
      parseApplicantJweProtectedHeader(
        application.encryptedPayload,
        testEnv.APPLICANT_ENCRYPTION_KEY_ID,
      ),
    ).toMatchObject({ kid: testEnv.APPLICANT_ENCRYPTION_KEY_ID });

    const outboxRows = await prisma.emailOutbox.findMany({
      where: {
        applicationId: application.id,
      },
      orderBy: {
        createdAt: "asc",
      },
      select: {
        templateKey: true,
        payloadJson: true,
      },
    });

    expect(outboxRows).toHaveLength(3);
    expect(outboxRows.map((row) => row.templateKey).sort()).toEqual([
      "public-registration-admin-notification",
      "public-registration-admin-notification",
      "public-registration-confirmation",
    ]);

    const outboxPayloads = outboxRows.map((row) =>
      publicRegistrationOutboxPayloadSchema.parse(row.payloadJson),
    );
    expect(outboxPayloads).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "public-registration-confirmation",
          schemaVersion: EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION,
        }),
        expect.objectContaining({
          kind: "public-registration-admin-notification",
          schemaVersion: EMAIL_OUTBOX_PAYLOAD_SCHEMA_VERSION,
        }),
      ]),
    );

    const confirmationPayload = outboxPayloads.find(
      (payload) => payload.kind === "public-registration-confirmation",
    );
    if (!confirmationPayload) {
      throw new Error("Confirmation outbox row missing.");
    }

    expect(confirmationPayload.kind).toBe("public-registration-confirmation");
    const adminNotificationRecipients = outboxPayloads
      .filter(
        (payload) => payload.kind === "public-registration-admin-notification",
      )
      .map((payload) => payload.to)
      .sort();
    expect(adminNotificationRecipients).toEqual([
      "public-submit-admin-active-one@example.com",
      "public-submit-admin-active-two@example.com",
    ]);

    const auditLog = await prisma.auditLog.findFirst({
      where: {
        entityType: "Application",
        entityId: application.id,
        action: "public_registration_created",
      },
      select: {
        action: true,
        payloadJson: true,
      },
    });

    expect(auditLog?.action).toBe("public_registration_created");
    expect(auditLog?.payloadJson).toMatchObject({
      pollingPlaceId: pollingPlace.id,
      precinctId: precinct.id,
      submittedIpHashPresent: true,
      recaptchaAction: PUBLIC_REGISTRATION_RECAPTCHA_ACTION,
      recaptchaScore: 0.8,
    });
  });

  it("returns the shared conflict response for duplicate applicant data", async () => {
    const { pollingPlace, precinct, alternatePrecinct } =
      await getFixtureSelection();
    const emailHash = createLookupV2Hash(
      "email",
      "eva@example.com",
      testEnv.APPLICANT_LOOKUP_HMAC_KEY,
    );
    const phoneHash = createLookupV2Hash(
      "phone",
      "+420777888999",
      testEnv.APPLICANT_LOOKUP_HMAC_KEY,
    );
    await prisma.application.create({
      data: {
        electionId: (
          await prisma.election.findFirstOrThrow({
            where: { slug: electionSlug },
            select: { id: true },
          })
        ).id,
        precinctId: alternatePrecinct.id,
        status: "ACTIVE",
        encryptedPayload: "test-jwe",
        encryptionVersion: 2,
        encryptionKeyId: testEnv.APPLICANT_ENCRYPTION_KEY_ID,
        emailHash,
        phoneHash,
        lookupHashVersion: 2,
      },
    });

    const response = await POST(
      new Request("https://dev.example.org/api/public/applications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...overrideHeaders("ok"),
        },
        body: JSON.stringify(
          buildBody({
            pollingPlaceId: pollingPlace.id,
            precinctId: precinct.id,
            email: "eva@example.com",
          }),
        ),
      }),
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "registration_conflict",
      message: expect.stringContaining("Registraci se nepodařilo dokončit"),
    });
  });

  it("returns the shared conflict response for same-precinct races", async () => {
    const { pollingPlace, precinct } = await getFixtureSelection();
    await prisma.application.create({
      data: {
        electionId: (
          await prisma.election.findFirstOrThrow({
            where: { slug: electionSlug },
            select: { id: true },
          })
        ).id,
        precinctId: precinct.id,
        status: "ACTIVE",
        encryptedPayload: "test-jwe",
        encryptionVersion: 2,
        encryptionKeyId: testEnv.APPLICANT_ENCRYPTION_KEY_ID,
        emailHash: createLookupHash(
          "other@example.com",
          testEnv.APPLICANT_LOOKUP_HMAC_KEY,
        ),
        phoneHash: createLookupHash(
          "+420777888111",
          testEnv.APPLICANT_LOOKUP_HMAC_KEY,
        ),
      },
    });

    const response = await POST(
      new Request("https://dev.example.org/api/public/applications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...overrideHeaders("ok"),
        },
        body: JSON.stringify(
          buildBody({
            pollingPlaceId: pollingPlace.id,
            precinctId: precinct.id,
            email: "eva@example.com",
            phoneNationalNumber: "777 888 998",
          }),
        ),
      }),
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "registration_conflict",
    });
  });

  it("returns a distinct reCAPTCHA failure response for low-score assessments", async () => {
    const { pollingPlace, precinct } = await getFixtureSelection();

    const response = await POST(
      new Request("https://dev.example.org/api/public/applications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...overrideHeaders("low_score"),
        },
        body: JSON.stringify(
          buildBody({
            pollingPlaceId: pollingPlace.id,
            precinctId: precinct.id,
          }),
        ),
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "recaptcha_failed",
      message: expect.stringContaining("reCAPTCHA"),
    });
  });

  it("returns a distinct reCAPTCHA failure response for hostname mismatches", async () => {
    const { pollingPlace, precinct } = await getFixtureSelection();

    const response = await POST(
      new Request("https://dev.example.org/api/public/applications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...overrideHeaders("hostname_mismatch"),
        },
        body: JSON.stringify(
          buildBody({
            pollingPlaceId: pollingPlace.id,
            precinctId: precinct.id,
          }),
        ),
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "recaptcha_failed",
    });
  });

  it("returns validation errors without a client-side reCAPTCHA field error", async () => {
    const { pollingPlace, precinct } = await getFixtureSelection();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(
      new Request("https://dev.example.org/api/public/applications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...overrideHeaders("ok"),
        },
        body: JSON.stringify(
          buildBody({
            pollingPlaceId: pollingPlace.id,
            precinctId: precinct.id,
            email: "not-an-email",
            recaptchaToken: "",
          }),
        ),
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "validation_error",
      message: "Zkontroluj označená pole.",
      fieldErrors: {
        email: expect.any(String),
      },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
