import { describe, expect, it } from "vitest";
import { parseRegistrationDeadline } from "@/server/config/env";
import { isPublicRegistrationOpen } from "@/server/registration/deadline";
import {
  czechCardinal,
  formatRegistrationDeadline,
  formatRegistrationCountdown,
  getServerAdjustedNow,
  isRegistrationWindowClosed,
} from "@/components/public-registration-window";

describe("public registration deadline", () => {
  const deadline = new Date("2026-09-07T23:59:59.999+02:00");

  it("requires an unambiguous ISO instant and has an inclusive final millisecond", () => {
    expect(() => parseRegistrationDeadline("2026-09-07T23:59:59.999")).toThrow(
      "explicit UTC offset",
    );
    expect(() =>
      parseRegistrationDeadline("2026-09-07 23:59:59.999+02:00"),
    ).toThrow("explicit UTC offset");
    expect(() =>
      parseRegistrationDeadline("2026-02-30T23:59:59.999+02:00"),
    ).toThrow("valid ISO 8601 instant");
    expect(parseRegistrationDeadline("2026-09-07T23:59:59.999+02:00")).toEqual(
      deadline,
    );
    expect(isPublicRegistrationOpen(deadline, deadline)).toBe(true);
    expect(
      isPublicRegistrationOpen(deadline, new Date(deadline.getTime() + 1)),
    ).toBe(false);
  });

  it("uses Czech cardinal forms including the teen exception", () => {
    expect(
      [0, 1, 2, 4, 5, 11, 14, 21, 22, 24].map(
        (value) => `${value} ${czechCardinal(value, ["den", "dny", "dní"])}`,
      ),
    ).toEqual([
      "0 dní",
      "1 den",
      "2 dny",
      "4 dny",
      "5 dní",
      "11 dní",
      "14 dní",
      "21 den",
      "22 dny",
      "24 dny",
    ]);
    expect(
      formatRegistrationCountdown((1 * 1_440 + 2 * 60 + 13) * 60_000),
    ).toBe("1 den, 2 hodiny, 13 minut");
    expect(formatRegistrationCountdown(0)).toBe("0 minut");
    expect(
      [1, 2, 4, 5, 11, 14, 21, 22, 24].map(
        (value) =>
          `${value} ${czechCardinal(value, ["hodina", "hodiny", "hodin"])}`,
      ),
    ).toEqual([
      "1 hodina",
      "2 hodiny",
      "4 hodiny",
      "5 hodin",
      "11 hodin",
      "14 hodin",
      "21 hodina",
      "22 hodiny",
      "24 hodiny",
    ]);
    expect(
      [1, 2, 4, 5, 11, 14, 21, 22, 24].map(
        (value) =>
          `${value} ${czechCardinal(value, ["minuta", "minuty", "minut"])}`,
      ),
    ).toEqual([
      "1 minuta",
      "2 minuty",
      "4 minuty",
      "5 minut",
      "11 minut",
      "14 minut",
      "21 minuta",
      "22 minuty",
      "24 minuty",
    ]);
  });

  it("formats the public deadline in Czech time independently of the browser zone", () => {
    expect(formatRegistrationDeadline("2026-04-26T23:59:59.999+02:00")).toBe(
      "26.4.2026 23:59",
    );
  });

  it("uses the server clock offset and transitions to closed after the deadline", () => {
    const browserStartedAtMs = 9_000_000;
    const serverNowMs = 1_000;
    const deadlineMs = serverNowMs + 60_000;

    expect(
      getServerAdjustedNow(serverNowMs, browserStartedAtMs, browserStartedAtMs),
    ).toBe(serverNowMs);
    expect(
      getServerAdjustedNow(
        serverNowMs,
        browserStartedAtMs,
        browserStartedAtMs + 60_000,
      ),
    ).toBe(deadlineMs);
    expect(isRegistrationWindowClosed(deadlineMs, deadlineMs)).toBe(false);
    expect(isRegistrationWindowClosed(deadlineMs, deadlineMs + 1)).toBe(true);
  });
});
