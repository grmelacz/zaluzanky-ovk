import { afterEach, describe, expect, it, vi } from "vitest";
import { requestEnterpriseRecaptchaToken } from "@/lib/recaptcha/client-enterprise";

describe("requestEnterpriseRecaptchaToken", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("waits for grecaptcha.enterprise.ready before reading the widget token", async () => {
    const execute = vi.fn().mockResolvedValue("enterprise-token");
    const ready = vi.fn((callback: () => void) => callback());

    vi.stubGlobal("window", {
      __ovkEnterpriseWidgetId: 7,
      grecaptcha: {
        enterprise: {
          execute,
          ready,
        },
      },
    });

    await expect(requestEnterpriseRecaptchaToken()).resolves.toBe("enterprise-token");
    expect(ready).toHaveBeenCalledOnce();
    expect(execute).toHaveBeenCalledOnce();
    expect(execute).toHaveBeenCalledWith(7);
  });

  it("falls back to getResponse when execute resolves without a token", async () => {
    const execute = vi.fn().mockResolvedValue("");
    const getResponse = vi.fn().mockReturnValue("fallback-enterprise-token");

    vi.stubGlobal("window", {
      __ovkEnterpriseWidgetId: 9,
      grecaptcha: {
        enterprise: {
          execute,
          getResponse,
        },
      },
    });

    await expect(requestEnterpriseRecaptchaToken()).resolves.toBe("fallback-enterprise-token");
    expect(execute).toHaveBeenCalledWith(9);
    expect(getResponse).toHaveBeenCalledWith(9);
  });

  it("rejects when the checkbox token is not ready", async () => {
    const execute = vi.fn().mockResolvedValue("");
    const getResponse = vi.fn().mockReturnValue("");

    vi.stubGlobal("window", {
      grecaptcha: {
        enterprise: {
          execute,
          getResponse,
        },
      },
    });

    await expect(requestEnterpriseRecaptchaToken()).rejects.toThrow("reCAPTCHA Enterprise token is not ready.");
  });
});
