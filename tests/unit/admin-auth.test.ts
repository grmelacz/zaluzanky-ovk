import { describe, expect, it } from "vitest";
import {
  ADMIN_PASSWORD_MIN_LENGTH,
  adminLoginSchema,
} from "@/lib/validation/admin-auth";
import { ADMIN_LOGIN_INVALID_MESSAGE } from "@/lib/admin/messages";
import { adminCreateSchema } from "@/lib/validation/admin-user";

describe("adminLoginSchema", () => {
  it("accepts an 8 character password", () => {
    const parsed = adminLoginSchema.parse({
      email: "ADMIN@EXAMPLE.COM",
      password: "12345678",
      recaptchaToken: "captcha-token",
    });

    expect(parsed.email).toBe("admin@example.com");
  });

  it("rejects passwords shorter than the configured minimum", () => {
    expect(() =>
      adminLoginSchema.parse({
        email: "admin@example.com",
        password: "1234567",
        recaptchaToken: "captcha-token",
      }),
    ).toThrow();
  });

  it("exports the shared minimum password length", () => {
    expect(ADMIN_PASSWORD_MIN_LENGTH).toBe(8);
  });

  it("exports the generic login failure message", () => {
    expect(ADMIN_LOGIN_INVALID_MESSAGE).toBe("Neplatné přihlašovací údaje.");
  });
});

it("requires an admin login CAPTCHA token", () => {
  expect(() =>
    adminLoginSchema.parse({
      email: "admin@example.com",
      password: "12345678",
    }),
  ).toThrow();
});

describe("adminCreateSchema", () => {
  it("requires matching passwords for new admin accounts", () => {
    expect(() =>
      adminCreateSchema.parse({
        email: "admin@example.com",
        password: "12345678",
        confirmPassword: "12345679",
      }),
    ).toThrowError(/Hesla se neshodují/);
  });
});
