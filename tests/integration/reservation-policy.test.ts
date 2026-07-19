import { describe, expect, it } from "vitest";
import { evaluateReservationCandidate } from "@/server/registration/reservation-policy";

describe("evaluateReservationCandidate", () => {
  it("accepts a reservation when precinct and lookups are free", () => {
    const result = evaluateReservationCandidate(
      {
        activePrecinctIds: new Set(["precinct-1"]),
        emailHashes: new Set(["email-a"]),
        phoneHashes: new Set(["phone-a"]),
      },
      {
        precinctId: "precinct-2",
        emailHash: "email-b",
        phoneHash: "phone-b",
      },
    );

    expect(result).toEqual({ ok: true });
  });

  it("rejects duplicate precinct claims", () => {
    const result = evaluateReservationCandidate(
      {
        activePrecinctIds: new Set(["precinct-9"]),
        emailHashes: new Set(),
        phoneHashes: new Set(),
      },
      {
        precinctId: "precinct-9",
        emailHash: "email-x",
        phoneHash: "phone-x",
      },
    );

    expect(result).toEqual({
      ok: false,
      reason: "PRECINCT_ALREADY_TAKEN",
    });
  });

  it("rejects duplicate e-mail", () => {
    const result = evaluateReservationCandidate(
      {
        activePrecinctIds: new Set(),
        emailHashes: new Set(["email-x"]),
        phoneHashes: new Set(),
      },
      {
        precinctId: "precinct-1",
        emailHash: "email-x",
        phoneHash: "phone-y",
      },
    );

    expect(result).toEqual({
      ok: false,
      reason: "DUPLICATE_EMAIL",
    });
  });

  it("rejects duplicate phone", () => {
    const result = evaluateReservationCandidate(
      {
        activePrecinctIds: new Set(),
        emailHashes: new Set(),
        phoneHashes: new Set(["phone-x"]),
      },
      {
        precinctId: "precinct-1",
        emailHash: "email-y",
        phoneHash: "phone-x",
      },
    );

    expect(result).toEqual({
      ok: false,
      reason: "DUPLICATE_PHONE",
    });
  });
});
