import { afterEach, describe, expect, it, vi } from "vitest";
import { requestEnterpriseRecaptchaToken } from "@/lib/recaptcha/client-enterprise";

describe("requestEnterpriseRecaptchaToken", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("waits for grecaptcha.enterprise.ready before reading the widget token", async () => {
    const getResponse = vi.fn().mockReturnValue("enterprise-token");
    const ready = vi.fn((callback: () => void) => callback());

    vi.stubGlobal("window", {
      grecaptcha: {
        enterprise: {
          getResponse,
          ready,
        },
      },
    });

    await expect(requestEnterpriseRecaptchaToken()).resolves.toBe("enterprise-token");
    expect(ready).toHaveBeenCalledOnce();
    expect(getResponse).toHaveBeenCalledOnce();
  });

  it("rejects when the checkbox token is not ready", async () => {
    const getResponse = vi.fn().mockReturnValue("");

    vi.stubGlobal("window", {
      grecaptcha: {
        enterprise: {
          getResponse,
        },
      },
    });

    await expect(requestEnterpriseRecaptchaToken()).rejects.toThrow(
      "reCAPTCHA Enterprise token is not ready.",
    );
  });
});
