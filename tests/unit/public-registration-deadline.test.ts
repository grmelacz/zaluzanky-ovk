import { describe, expect, it } from "vitest";
import { parseRegistrationDeadline } from "@/server/config/env";
import { isPublicRegistrationOpen } from "@/server/registration/deadline";
import { czechCardinal, formatRegistrationCountdown } from "@/components/public-registration-window";

describe("public registration deadline", () => {
  const deadline = new Date("2026-09-07T23:59:59.999+02:00");

  it("requires an unambiguous ISO instant and has an inclusive final millisecond", () => {
    expect(() => parseRegistrationDeadline("2026-09-07T23:59:59.999")).toThrow("explicit UTC offset");
    expect(parseRegistrationDeadline("2026-09-07T23:59:59.999+02:00")).toEqual(deadline);
    expect(isPublicRegistrationOpen(deadline, deadline)).toBe(true);
    expect(isPublicRegistrationOpen(deadline, new Date(deadline.getTime() + 1))).toBe(false);
  });

  it("uses Czech cardinal forms including the teen exception", () => {
    expect([0, 1, 2, 4, 5, 11, 14, 21, 22, 24].map((value) => `${value} ${czechCardinal(value, ["den", "dny", "dní"])}`)).toEqual(["0 dní", "1 den", "2 dny", "4 dny", "5 dní", "11 dní", "14 dní", "21 den", "22 dny", "24 dny"]);
    expect(formatRegistrationCountdown((1 * 1_440 + 2 * 60 + 13) * 60_000)).toBe("1 den, 2 hodiny, 13 minut");
    expect(formatRegistrationCountdown(0)).toBe("0 minut");
  });
});
