import { describe, expect, it } from "vitest";
import {
  createRotationCsrfToken,
  sessionTokenFromCookie,
  verifyRotationCsrfToken,
} from "@/server/auth/rotation-csrf";

describe("rotation CSRF tokens", () => {
  const now = new Date("2026-08-14T00:00:00.000Z");
  const binding = {
    adminId: "admin-1",
    sessionToken: "session-opaque-value",
    secret: "a".repeat(32),
    now,
  };

  it("is bound to the exact active-admin session and expires promptly", () => {
    const token = createRotationCsrfToken(binding);
    expect(verifyRotationCsrfToken({ ...binding, token })).toBe(true);
    expect(
      verifyRotationCsrfToken({ ...binding, token, adminId: "admin-2" }),
    ).toBe(false);
    expect(
      verifyRotationCsrfToken({
        ...binding,
        token,
        sessionToken: "other-session",
      }),
    ).toBe(false);
    expect(
      verifyRotationCsrfToken({
        ...binding,
        token,
        now: new Date("2026-08-14T00:10:01.000Z"),
      }),
    ).toBe(false);
  });

  it("uses only the configured Auth.js session cookie name", () => {
    expect(
      sessionTokenFromCookie("x=1; next-auth.session-token=opaque; y=2", false),
    ).toBe("opaque");
    expect(
      sessionTokenFromCookie("next-auth.session-token=opaque", true),
    ).toBeNull();
    expect(
      sessionTokenFromCookie("__Secure-next-auth.session-token=opaque", true),
    ).toBe("opaque");
  });
});
