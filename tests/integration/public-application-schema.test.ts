import { describe, expect, it } from "vitest";
import { publicApplicationSchema } from "@/lib/validation/public-application";

describe("publicApplicationSchema", () => {
  it("accepts the minimal valid payload", () => {
    const parsed = publicApplicationSchema.parse({
      firstName: "Eva",
      lastName: "Novakova",
      dateOfBirth: "1990-05-20",
      residenceAddress: "Brno, Janackovo namesti 1",
      phone: "+420777888999",
      email: "eva@example.com",
      districtId: "district-1",
      precinctId: "precinct-1",
      gdprConsent: true,
      recaptchaToken: "token",
    });

    expect(parsed.email).toBe("eva@example.com");
  });

  it("rejects missing GDPR consent", () => {
    expect(() =>
      publicApplicationSchema.parse({
        firstName: "Eva",
        lastName: "Novakova",
        dateOfBirth: "1990-05-20",
        residenceAddress: "Brno, Janackovo namesti 1",
        phone: "+420777888999",
        email: "eva@example.com",
        districtId: "district-1",
        precinctId: "precinct-1",
        gdprConsent: false,
        recaptchaToken: "token",
      }),
    ).toThrow();
  });
});
