import { describe, expect, it } from "vitest";
import { getTrustedClientIp } from "@/server/public-registration/request-ip";

describe("getTrustedClientIp", () => {
  it("prefers the first forwarded-for hop", () => {
    const headers = new Headers({
      "x-forwarded-for": "203.0.113.10, 10.0.0.5",
      "x-real-ip": "198.51.100.2",
    });

    expect(getTrustedClientIp(headers)).toBe("203.0.113.10");
  });

  it("falls back to x-real-ip", () => {
    const headers = new Headers({
      "x-real-ip": "198.51.100.2",
    });

    expect(getTrustedClientIp(headers)).toBe("198.51.100.2");
  });

  it("returns null when the proxy headers are empty", () => {
    expect(getTrustedClientIp(new Headers())).toBeNull();
  });

  it("reads a readonly headers-like object with a get() method", () => {
    expect(
      getTrustedClientIp({
        get(name: string) {
          if (name === "x-forwarded-for") {
            return "203.0.113.20, 10.0.0.5";
          }

          return null;
        },
      }),
    ).toBe("203.0.113.20");
  });
});
