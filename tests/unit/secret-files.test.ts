import { describe, expect, it } from "vitest";
import { resolveSecretFileEnvironment } from "@/server/config/secret-files";

function captureError(callback: () => void): Error {
  try {
    callback();
  } catch (error) {
    return error as Error;
  }
  throw new Error("Expected callback to throw.");
}

describe("file-backed runtime secrets", () => {
  it("loads a secret file, removes its file pointer, and accepts one trailing newline", () => {
    const result = resolveSecretFileEnvironment(
      { AUTH_SECRET_FILE: "/run/secrets/auth" },
      () => "secret-value\r\n",
    );
    expect(result).toMatchObject({ AUTH_SECRET: "secret-value" });
    expect(result.AUTH_SECRET_FILE).toBeUndefined();
  });

  it.each([
    [
      { AUTH_SECRET: "direct-value", AUTH_SECRET_FILE: "/run/secrets/auth" },
      (): string => "file-value",
      "Conflicting AUTH_SECRET and AUTH_SECRET_FILE.",
    ],
    [
      { AUTH_SECRET_FILE: "/run/secrets/auth" },
      (): string => "",
      "Empty AUTH_SECRET_FILE.",
    ],
    [
      { AUTH_SECRET_FILE: "/private/missing-auth" },
      (): string => {
        throw new Error("ENOENT");
      },
      "Unable to read AUTH_SECRET_FILE.",
    ],
    [
      { AUTH_SECRET_FILE: "/private/permission-auth" },
      (): string => {
        throw new Error("EACCES");
      },
      "Unable to read AUTH_SECRET_FILE.",
    ],
  ] as const)(
    "fails closed without exposing secret values or paths",
    (environment, readFile, message) => {
      const error = captureError(() =>
        resolveSecretFileEnvironment(environment, readFile),
      );

      expect(error.message).toBe(message);
      expect(error.message).not.toContain("direct-value");
      expect(error.message).not.toContain("/private/");
    },
  );
});
