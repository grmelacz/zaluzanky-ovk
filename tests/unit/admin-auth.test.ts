import { describe, expect, it } from "vitest";
import { ADMIN_PASSWORD_MIN_LENGTH, adminLoginSchema } from "@/lib/validation/admin-auth";

describe("adminLoginSchema", () => {
  it("accepts an 8 character password", () => {
    const parsed = adminLoginSchema.parse({
      email: "ADMIN@EXAMPLE.COM",
      password: "12345678",
    });

    expect(parsed.email).toBe("admin@example.com");
  });

  it("rejects passwords shorter than the configured minimum", () => {
    expect(() =>
      adminLoginSchema.parse({
        email: "admin@example.com",
        password: "1234567",
      }),
    ).toThrow();
  });

  it("exports the shared minimum password length", () => {
    expect(ADMIN_PASSWORD_MIN_LENGTH).toBe(8);
  });
});
