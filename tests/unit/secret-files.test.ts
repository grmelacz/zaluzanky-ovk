import { describe, expect, it } from "vitest";
import { resolveSecretFileEnvironment } from "@/server/config/secret-files";

describe("file-backed runtime secrets", () => {
  it("loads a secret file and removes its file pointer", () => {
    const result = resolveSecretFileEnvironment(
      { AUTH_SECRET_FILE: "/run/secrets/auth" },
      () => "secret-value\n",
    );
    expect(result).toMatchObject({ AUTH_SECRET: "secret-value" });
    expect(result.AUTH_SECRET_FILE).toBeUndefined();
  });

  it("fails closed for conflicting, empty, and unreadable files", () => {
    expect(() => resolveSecretFileEnvironment(
      { AUTH_SECRET: "direct", AUTH_SECRET_FILE: "/run/secrets/auth" },
      () => "file",
    )).toThrow();
    expect(() => resolveSecretFileEnvironment(
      { AUTH_SECRET_FILE: "/run/secrets/auth" },
      () => "",
    )).toThrow();
    expect(() => resolveSecretFileEnvironment(
      { AUTH_SECRET_FILE: "/run/secrets/auth" },
      (): string => { throw new Error("EACCES"); },
    )).toThrow();
  });
});
