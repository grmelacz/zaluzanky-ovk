import "dotenv/config";

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/public/applications/route";
import { bootstrapDatabase } from "@/server/bootstrap/bootstrap";
import { createLookupHash } from "@/lib/crypto/lookups";
import { openApplicantPayload } from "@/server/crypto/applicant-payload";
import { openJsonPayload } from "@/server/crypto/envelope";
import { getPrismaClient } from "@/server/db/client";
import { getPublicRegistrationReadModel } from "@/server/public-registration/availability";

const testEnv = {
  NODE_ENV: "test",
  DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://ovk:ovk@127.0.0.1:5433/ovk_2026",
  AUTH_SECRET: "0123456789abcdef0123456789abcdef",
  AUTH_TRUST_HOST: "true",
  OVK_BASE_URL: "https://dev.example.org",
  APPLICANT_LOOKUP_HMAC_KEY: "integration-test-lookup-secret-with-enough-length",
  APPLICANT_ENCRYPTION_KEY_HEX:
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  APPLICANT_ENCRYPTION_KEY_ID: "integration-test-k1",
  RECAPTCHA_SITE_KEY: "integration-site-key",
  RECAPTCHA_SECRET_KEY: "integration-secret-key",
  MAPY_API_KEY: "integration-mapy-key",
  OCI_EMAIL_REGION: "eu-stockholm-1",
  OCI_EMAIL_SMTP_HOST: "smtp.example.test",
  OCI_EMAIL_SMTP_PORT: 587,
  OCI_EMAIL_SMTP_USERNAME: "smtp-user",
  OCI_EMAIL_SMTP_PASSWORD: "smtp-pass",
  OCI_EMAIL_FROM: "ovk-dev@z-l.cz",
} as const;

vi.mock("@/server/config/env", () => ({
  getServerEnv: () => testEnv,
}));

const prisma = getPrismaClient();
const electionSlug = "public-application-submit-test";

async function cleanup() {
  await prisma.emailOutbox.deleteMany({});
  await prisma.auditLog.deleteMany({});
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
    districtId: "",
    precinctId: "",
    gdprConsent: true,
    recaptchaToken: "recaptcha-token-1",
    ...overrides,
  };
}

async function getFixtureSelection() {
  const readModel = await getPublicRegistrationReadModel(prisma);
  const district = readModel.districts[0];
  const precinct = district?.precincts[0];
  const alternatePrecinct = district?.precincts[1];

  if (!district || !precinct || !alternatePrecinct) {
    throw new Error("Missing seeded public registration fixtures.");
  }

  return {
    district,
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
  it("accepts a valid submission and writes the application, audit log, and outbox rows", async () => {
    const { district, precinct } = await getFixtureSelection();
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const params = new URLSearchParams(String(init?.body ?? ""));

      expect(params.get("secret")).toBe(testEnv.RECAPTCHA_SECRET_KEY);
      expect(params.get("response")).toBe("recaptcha-token-1");
      expect(params.get("remoteip")).toBe("203.0.113.10");

      return new Response(
        JSON.stringify({
          success: true,
          hostname: new URL(testEnv.OVK_BASE_URL).hostname,
          challenge_ts: "2026-07-27T12:00:00Z",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(
      new Request("https://dev.example.org/api/public/applications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": "203.0.113.10, 10.0.0.5",
        },
        body: JSON.stringify(
          buildBody({
            districtId: district.id,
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
    expect(fetchMock).toHaveBeenCalledOnce();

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

    const encryptionContext = {
      keyHex: testEnv.APPLICANT_ENCRYPTION_KEY_HEX,
      keyId: testEnv.APPLICANT_ENCRYPTION_KEY_ID,
      version: 1,
    };
    expect(application.submittedIpHash).toBe(
      createLookupHash("203.0.113.10", testEnv.APPLICANT_LOOKUP_HMAC_KEY),
    );
    expect(application.emailHash).toBe(
      createLookupHash("eva@example.com", testEnv.APPLICANT_LOOKUP_HMAC_KEY),
    );
    expect(application.phoneHash).toBe(
      createLookupHash("+420777888999", testEnv.APPLICANT_LOOKUP_HMAC_KEY),
    );
    expect(application.encryptionVersion).toBe(1);
    expect(application.encryptionKeyId).toBe(testEnv.APPLICANT_ENCRYPTION_KEY_ID);

    const decryptedPayload = openApplicantPayload<{
      firstName: string;
      lastName: string;
      dateOfBirth: string;
      email: string;
    }>(
      {
        ciphertext: application.encryptedPayload,
        keyId: application.encryptionKeyId,
        version: application.encryptionVersion,
      },
      encryptionContext,
    );

    expect(decryptedPayload).toMatchObject({
      firstName: "Eva",
      lastName: "Nováková",
      dateOfBirth: "2008-10-09",
      email: "eva@example.com",
    });

    const outboxRows = await prisma.emailOutbox.findMany({
      where: {
        applicationId: application.id,
      },
      orderBy: {
        createdAt: "asc",
      },
      select: {
        templateKey: true,
        payloadCiphertext: true,
        encryptionVersion: true,
        encryptionKeyId: true,
      },
    });

    expect(outboxRows).toHaveLength(2);
    expect(outboxRows.map((row) => row.templateKey).sort()).toEqual([
      "public-registration-admin-notification",
      "public-registration-confirmation",
    ]);

    const confirmationRow = outboxRows.find(
      (row) => row.templateKey === "public-registration-confirmation",
    );
    if (!confirmationRow) {
      throw new Error("Confirmation outbox row missing.");
    }

    const confirmationPayload = openJsonPayload<{
      kind: string;
      applicationId: string;
    }>(
      {
        ciphertext: confirmationRow.payloadCiphertext,
        keyId: confirmationRow.encryptionKeyId,
        version: confirmationRow.encryptionVersion,
      },
      encryptionContext,
    );

    expect(confirmationPayload.kind).toBe("public-registration-confirmation");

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
      districtId: district.id,
      precinctId: precinct.id,
      submittedIpHashPresent: true,
    });
  });

  it("returns the shared conflict response for duplicate applicant data", async () => {
    const { district, precinct, alternatePrecinct } = await getFixtureSelection();
    const emailHash = createLookupHash("eva@example.com", testEnv.APPLICANT_LOOKUP_HMAC_KEY);
    const phoneHash = createLookupHash("+420777888999", testEnv.APPLICANT_LOOKUP_HMAC_KEY);
    await prisma.application.create({
      data: {
        electionId: (await prisma.election.findFirstOrThrow({ where: { slug: electionSlug }, select: { id: true } })).id,
        precinctId: alternatePrecinct.id,
        status: "ACTIVE",
        encryptedPayload: new TextEncoder().encode("payload") as Uint8Array<ArrayBuffer>,
        encryptionVersion: 1,
        encryptionKeyId: testEnv.APPLICANT_ENCRYPTION_KEY_ID,
        emailHash,
        phoneHash,
      },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            success: true,
            hostname: new URL(testEnv.OVK_BASE_URL).hostname,
          }),
          {
            status: 200,
            headers: {
              "Content-Type": "application/json",
            },
          },
        );
      }),
    );

    const response = await POST(
      new Request("https://dev.example.org/api/public/applications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(
          buildBody({
            districtId: district.id,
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

    const auditLog = await prisma.auditLog.findFirst({
      where: {
        action: "public_registration_rejected",
      },
      orderBy: {
        createdAt: "desc",
      },
      select: {
        payloadJson: true,
      },
    });

    expect(auditLog?.payloadJson).toMatchObject({
      reason: "registration_conflict",
    });
  });

  it("returns the shared conflict response for same-precinct races", async () => {
    const { district, precinct } = await getFixtureSelection();
    await prisma.application.create({
      data: {
        electionId: (await prisma.election.findFirstOrThrow({ where: { slug: electionSlug }, select: { id: true } })).id,
        precinctId: precinct.id,
        status: "ACTIVE",
        encryptedPayload: new TextEncoder().encode("payload") as Uint8Array<ArrayBuffer>,
        encryptionVersion: 1,
        encryptionKeyId: testEnv.APPLICANT_ENCRYPTION_KEY_ID,
        emailHash: createLookupHash("other@example.com", testEnv.APPLICANT_LOOKUP_HMAC_KEY),
        phoneHash: createLookupHash("+420777888111", testEnv.APPLICANT_LOOKUP_HMAC_KEY),
      },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            success: true,
            hostname: new URL(testEnv.OVK_BASE_URL).hostname,
          }),
          {
            status: 200,
            headers: {
              "Content-Type": "application/json",
            },
          },
        );
      }),
    );

    const response = await POST(
      new Request("https://dev.example.org/api/public/applications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(
          buildBody({
            districtId: district.id,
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

  it("returns a distinct reCAPTCHA failure response for stale tokens", async () => {
    const { district, precinct } = await getFixtureSelection();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            hostname: new URL(testEnv.OVK_BASE_URL).hostname,
            "error-codes": ["timeout-or-duplicate"],
          }),
          {
            status: 200,
            headers: {
              "Content-Type": "application/json",
            },
          },
        );
      }),
    );

    const response = await POST(
      new Request("https://dev.example.org/api/public/applications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(
          buildBody({
            districtId: district.id,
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
    const { district, precinct } = await getFixtureSelection();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            success: true,
            hostname: "evil.example",
          }),
          {
            status: 200,
            headers: {
              "Content-Type": "application/json",
            },
          },
        );
      }),
    );

    const response = await POST(
      new Request("https://dev.example.org/api/public/applications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(
          buildBody({
            districtId: district.id,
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

  it("returns validation errors without calling the CAPTCHA verifier", async () => {
    const { district, precinct } = await getFixtureSelection();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(
      new Request("https://dev.example.org/api/public/applications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(
          buildBody({
            districtId: district.id,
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
        recaptchaToken: "Potvrď reCAPTCHA.",
      },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
