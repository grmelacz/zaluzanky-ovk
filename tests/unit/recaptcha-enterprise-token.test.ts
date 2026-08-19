import { afterEach, describe, expect, it, vi } from "vitest";
import {
  requestEnterpriseRecaptchaToken,
  resetEnterpriseRecaptchaToken,
} from "@/lib/recaptcha/client-enterprise";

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

    await expect(requestEnterpriseRecaptchaToken()).resolves.toBe(
      "enterprise-token",
    );
    expect(ready).toHaveBeenCalledOnce();
    expect(execute).toHaveBeenCalledOnce();
    expect(execute).toHaveBeenCalledWith(7);
  });

  it("falls back to getResponse when execute resolves without a token", async () => {
    const execute = vi.fn().mockResolvedValue("");
    const getResponse = vi
      .fn()
      .mockReturnValueOnce("")
      .mockReturnValueOnce("fallback-enterprise-token");

    vi.stubGlobal("window", {
      __ovkEnterpriseWidgetId: 9,
      grecaptcha: {
        enterprise: {
          execute,
          getResponse,
        },
      },
    });

    await expect(requestEnterpriseRecaptchaToken()).resolves.toBe(
      "fallback-enterprise-token",
    );
    expect(execute).toHaveBeenCalledWith(9);
    expect(getResponse).toHaveBeenNthCalledWith(1, 9);
    expect(getResponse).toHaveBeenNthCalledWith(2, 9);
  });

  it("returns an existing widget response without calling execute again", async () => {
    const execute = vi.fn();
    const getResponse = vi.fn().mockReturnValue("existing-enterprise-token");

    vi.stubGlobal("window", {
      __ovkEnterpriseWidgetId: 11,
      grecaptcha: {
        enterprise: {
          execute,
          getResponse,
        },
      },
    });

    await expect(requestEnterpriseRecaptchaToken()).resolves.toBe(
      "existing-enterprise-token",
    );
    expect(getResponse).toHaveBeenCalledWith(11);
    expect(execute).not.toHaveBeenCalled();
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

    await expect(requestEnterpriseRecaptchaToken()).rejects.toThrow(
      "reCAPTCHA Enterprise token is not ready.",
    );
  });

  it("swallows Enterprise reset errors during teardown after clearing globals", () => {
    const reset = vi.fn(() => {
      throw new Error("No reCAPTCHA clients exist.");
    });

    vi.stubGlobal("window", {
      __ovkEnterpriseToken: "enterprise-token",
      ovkEnterpriseToken: "enterprise-token",
      __ovkEnterpriseWidgetId: 13,
      ovkEnterpriseWidgetId: 13,
      grecaptcha: {
        enterprise: {
          reset,
        },
      },
    });

    expect(() => resetEnterpriseRecaptchaToken()).not.toThrow();
    expect(reset).toHaveBeenCalledWith(13);
    expect(window.__ovkEnterpriseToken).toBe("");
    expect(window.ovkEnterpriseToken).toBe("");
    expect(window.__ovkEnterpriseWidgetId).toBeNull();
    expect(window.ovkEnterpriseWidgetId).toBeNull();
  });
});
