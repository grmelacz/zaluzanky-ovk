import { describe, expect, it } from "vitest";
import {
  PUBLIC_REGISTRATION_BIRTH_DATE_REFERENCE,
  isAllowedBirthDate,
  parsePublicDateOfBirth,
  publicApplicationSchema,
  validatePublicApplicationForm,
} from "@/lib/validation/public-application";

describe("publicApplicationSchema", () => {
  it("accepts a valid Czech/Slovak registration payload", () => {
    const parsed = publicApplicationSchema.parse({
      firstName: "Eva",
      lastName: "Nováková",
      dateOfBirth: "9. 10. 2008",
      residenceAddress: "Brno, Janáčkovo náměstí 1",
      phoneCountryCode: "+420",
      phoneNationalNumber: "777 888 999",
      email: "eva@example.com",
      pollingPlaceId: "pollingPlace-1",
      precinctId: "precinct-1",
      gdprConsent: true,
      recaptchaToken: "",
    });

    expect(parsed.phoneCountryCode).toBe("+420");
  });

  it("rejects applicants younger than 18 on 9 October 2026", () => {
    expect(() =>
      publicApplicationSchema.parse({
        firstName: "Eva",
        lastName: "Nováková",
        dateOfBirth: "10. 10. 2008",
        residenceAddress: "Brno, Janáčkovo náměstí 1",
        phoneCountryCode: "+420",
        phoneNationalNumber: "777 888 999",
        email: "eva@example.com",
        pollingPlaceId: "pollingPlace-1",
        precinctId: "precinct-1",
        gdprConsent: true,
        recaptchaToken: "",
      }),
    ).toThrowError(/18 let/);
  });

  it("returns Czech field errors for invalid phone numbers", () => {
    const errors = validatePublicApplicationForm({
      firstName: "Eva",
      lastName: "Nováková",
      dateOfBirth: "9. 10. 2008",
      residenceAddress: "Brno, Janáčkovo náměstí 1",
      phoneCountryCode: "+420",
      phoneNationalNumber: "123",
      email: "eva@example.com",
      pollingPlaceId: "pollingPlace-1",
      precinctId: "precinct-1",
      gdprConsent: true,
      recaptchaToken: "",
    });

    expect(errors.phoneNationalNumber).toContain("telefonní číslo");
  });

  it("does not surface a client-side reCAPTCHA field error", () => {
    const errors = validatePublicApplicationForm({
      firstName: "Eva",
      lastName: "Nováková",
      dateOfBirth: "9. 10. 2008",
      residenceAddress: "Brno, Janáčkovo náměstí 1",
      phoneCountryCode: "+420",
      phoneNationalNumber: "777 888 999",
      email: "eva@example.com",
      pollingPlaceId: "pollingPlace-1",
      precinctId: "precinct-1",
      gdprConsent: true,
      recaptchaToken: "",
    });

    expect(errors.recaptchaToken).toBeUndefined();
  });
});

describe("date of birth helpers", () => {
  it("parses Czech and ISO birth date inputs", () => {
    expect(parsePublicDateOfBirth("9. 10. 2008")).toBeInstanceOf(Date);
    expect(parsePublicDateOfBirth("2008-10-09")).toBeInstanceOf(Date);
  });

  it("uses the legal age reference date from the project contract", () => {
    expect(
      PUBLIC_REGISTRATION_BIRTH_DATE_REFERENCE.toISOString().slice(0, 10),
    ).toBe("2026-10-09");
    expect(isAllowedBirthDate(new Date(Date.UTC(2008, 9, 9)))).toBe(true);
    expect(isAllowedBirthDate(new Date(Date.UTC(2008, 9, 10)))).toBe(false);
  });
});
