import { describe, expect, it, vi } from "vitest";
import { verifyRecaptchaCheckboxToken } from "@/server/recaptcha/verification";

describe("verifyRecaptchaCheckboxToken", () => {
  it("accepts a valid response for the expected hostname", async () => {
    let capturedInit: RequestInit | undefined;
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      capturedInit = init;

      return new Response(
        JSON.stringify({
          success: true,
          hostname: "dev.example.org",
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

    const result = await verifyRecaptchaCheckboxToken({
      secretKey: "secret",
      responseToken: "token",
      expectedHostname: "dev.example.org",
      remoteIp: "203.0.113.10",
      fetchImpl,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.hostname).toBe("dev.example.org");
      expect(result.challengeTimestamp?.toISOString()).toBe("2026-07-27T12:00:00.000Z");
    }

    expect(fetchImpl).toHaveBeenCalledOnce();
    const init = capturedInit;
    expect(init).toMatchObject({
      method: "POST",
    });
    const body = new URLSearchParams(String((init as RequestInit | undefined)?.body ?? ""));
    expect(body.get("secret")).toBe("secret");
    expect(body.get("response")).toBe("token");
    expect(body.get("remoteip")).toBe("203.0.113.10");
  });

  it("rejects timeout-or-duplicate responses deterministically", async () => {
    const result = await verifyRecaptchaCheckboxToken({
      secretKey: "secret",
      responseToken: "token",
      expectedHostname: "dev.example.org",
      fetchImpl: vi.fn(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            hostname: "dev.example.org",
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
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("timeout-or-duplicate");
    }
  });

  it("rejects hostname mismatches", async () => {
    const result = await verifyRecaptchaCheckboxToken({
      secretKey: "secret",
      responseToken: "token",
      expectedHostname: "dev.example.org",
      fetchImpl: vi.fn(async () => {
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
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("hostname_mismatch");
      expect(result.hostname).toBe("evil.example");
    }
  });

  it("accepts the official Google v2 test host when the test secret is used", async () => {
    const result = await verifyRecaptchaCheckboxToken({
      secretKey: "redacted-test-or-site-key",
      responseToken: "any-token",
      expectedHostname: "dev.example.org",
      fetchImpl: vi.fn(async () => {
        return new Response(
          JSON.stringify({
            success: true,
            hostname: "testkey.google.com",
            challenge_ts: "2026-07-27T12:00:00Z",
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

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.hostname).toBe("testkey.google.com");
    }
  });
});
