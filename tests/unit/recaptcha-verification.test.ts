import { describe, expect, it, vi } from "vitest";
import { DEFAULT_RECAPTCHA_TEST_OVERRIDE_SECRET, createRecaptchaTestOverrideHeaders } from "@/lib/recaptcha/test-override";
import { createRecaptchaEnterpriseVerifier } from "@/server/recaptcha/verification";
import type { ServerEnv } from "@/server/config/env";

const testEnv = {
  NODE_ENV: "test",
  OVK_BASE_URL: "https://dev.example.org",
  RECAPTCHA_SITE_KEY: "site-key",
  RECAPTCHA_PROJECT_ID: "project-id",
  RECAPTCHA_API_KEY: "api-key",
  RECAPTCHA_EXPECTED_ACTION: "public_registration_submit",
  RECAPTCHA_MIN_SCORE: 0.5,
  RECAPTCHA_TEST_OVERRIDE_ENABLED: true,
  RECAPTCHA_TEST_OVERRIDE_SECRET: DEFAULT_RECAPTCHA_TEST_OVERRIDE_SECRET,
} as ServerEnv;

describe("createRecaptchaEnterpriseVerifier", () => {
  it("accepts a valid enterprise assessment response", async () => {
    let capturedInit: RequestInit | undefined;
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      capturedInit = init;

      return new Response(
        JSON.stringify({
          tokenProperties: {
            valid: true,
            hostname: "dev.example.org",
            action: "public_registration_submit",
            createTime: "2026-07-27T12:00:00Z",
          },
          riskAnalysis: {
            score: 0.8,
            reasons: ["AUTOMATION"],
          },
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    });

    const verifier = createRecaptchaEnterpriseVerifier({
      env: testEnv,
      fetchImpl,
    });

    const result = await verifier({
      responseToken: "token",
      remoteIp: "203.0.113.10",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.hostname).toBe("dev.example.org");
      expect(result.action).toBe("public_registration_submit");
      expect(result.score).toBe(0.8);
      expect(result.challengeTimestamp?.toISOString()).toBe("2026-07-27T12:00:00.000Z");
    }

    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(capturedInit?.method).toBe("POST");

    const requestBody = JSON.parse(String(capturedInit?.body ?? "{}")) as {
      event?: {
        token?: string;
        siteKey?: string;
        expectedAction?: string;
        userIpAddress?: string;
      };
    };

    expect(requestBody.event).toMatchObject({
      token: "token",
      siteKey: "site-key",
      expectedAction: "public_registration_submit",
      userIpAddress: "203.0.113.10",
    });
  });

  it("rejects low scores deterministically", async () => {
    const verifier = createRecaptchaEnterpriseVerifier({
      env: testEnv,
      fetchImpl: vi.fn(async () => {
        return new Response(
          JSON.stringify({
            tokenProperties: {
              valid: true,
              hostname: "dev.example.org",
              action: "public_registration_submit",
            },
            riskAnalysis: {
              score: 0.2,
            },
          }),
          {
            status: 200,
            headers: {
              "Content-Type": "application/json",
            },
          },
        );
      }),
    });

    const result = await verifier({
      responseToken: "token",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("low_score");
      expect(result.reason).toBe("low_score");
      expect(result.score).toBe(0.2);
    }
  });

  it("rejects unexpected actions", async () => {
    const verifier = createRecaptchaEnterpriseVerifier({
      env: testEnv,
      fetchImpl: vi.fn(async () => {
        return new Response(
          JSON.stringify({
            tokenProperties: {
              valid: true,
              hostname: "dev.example.org",
              action: "another_action",
            },
            riskAnalysis: {
              score: 0.9,
            },
          }),
          {
            status: 200,
            headers: {
              "Content-Type": "application/json",
            },
          },
        );
      }),
    });

    const result = await verifier({
      responseToken: "token",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("unexpected_action");
      expect(result.action).toBe("another_action");
    }
  });

  it("accepts valid checkbox assessments when Google omits the action", async () => {
    const verifier = createRecaptchaEnterpriseVerifier({
      env: testEnv,
      fetchImpl: vi.fn(async () => {
        return new Response(
          JSON.stringify({
            tokenProperties: {
              valid: true,
              hostname: "dev.example.org",
            },
            riskAnalysis: {
              score: 0.9,
            },
          }),
          {
            status: 200,
            headers: {
              "Content-Type": "application/json",
            },
          },
        );
      }),
    });

    const result = await verifier({
      responseToken: "token",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.hostname).toBe("dev.example.org");
      expect(result.action).toBeNull();
      expect(result.score).toBe(0.9);
    }
  });

  it("rejects hostname mismatches", async () => {
    const verifier = createRecaptchaEnterpriseVerifier({
      env: testEnv,
      fetchImpl: vi.fn(async () => {
        return new Response(
          JSON.stringify({
            tokenProperties: {
              valid: true,
              hostname: "evil.example",
              action: "public_registration_submit",
            },
            riskAnalysis: {
              score: 0.9,
            },
          }),
          {
            status: 200,
            headers: {
              "Content-Type": "application/json",
            },
          },
        );
      }),
    });

    const result = await verifier({
      responseToken: "token",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("hostname_mismatch");
      expect(result.hostname).toBe("evil.example");
    }
  });

  it("rejects network failures as a backend error path", async () => {
    const verifier = createRecaptchaEnterpriseVerifier({
      env: testEnv,
      fetchImpl: vi.fn(async () => {
        throw new Error("network down");
      }),
    });

    const result = await verifier({
      responseToken: "token",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("network_error");
      expect(result.reason).toBe("network_error");
    }
  });

  it("captures non-ok Google responses for diagnostics", async () => {
    const verifier = createRecaptchaEnterpriseVerifier({
      env: testEnv,
      fetchImpl: vi.fn(async () => {
        return new Response(
          JSON.stringify({
            error: {
              code: 400,
              message: "API key not valid.",
            },
          }),
          {
            status: 400,
            headers: {
              "Content-Type": "application/json",
            },
          },
        );
      }),
    });

    const result = await verifier({
      responseToken: "token",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("bad_response");
      expect(result.httpStatus).toBe(400);
      expect(result.responseBody).toContain("API key not valid");
    }
  });

  it("honors signed test overrides without calling Google", async () => {
    const fetchImpl = vi.fn();
    const headers = new Headers(
      createRecaptchaTestOverrideHeaders(
        {
          mode: "low_score",
          hostname: "dev.example.org",
          action: "public_registration_submit",
          score: 0.1,
        },
        DEFAULT_RECAPTCHA_TEST_OVERRIDE_SECRET,
      ),
    );

    const verifier = createRecaptchaEnterpriseVerifier({
      env: testEnv,
      requestHeaders: headers,
      fetchImpl,
    });

    const result = await verifier({
      responseToken: "ignored",
    });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("low_score");
      expect(result.hostname).toBe("dev.example.org");
    }
  });
});
