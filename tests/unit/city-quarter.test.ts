import { describe, expect, it } from "vitest";
import {
  parseCityQuarterFromAddress,
  normalizeCityQuarterKey,
} from "@/server/imports/arcgis/brno-precincts";
import {
  comparePrecinctNumbers,
  mapAvailableCityQuarters,
  mapAvailableMunicipalParts,
} from "@/server/public-registration/availability";
import {
  brnoMunicipalPartMetadata,
  getMunicipalPartForPrecinctNumber,
} from "@/lib/brno-municipal-parts";

describe("city-quarter source parsing", () => {
  it("preserves an address and parses normalized Czech suffixes", () => {
    expect(
      parseCityQuarterFromAddress(" Horova 28, Brno (Žabovřesky) "),
    ).toEqual({ name: "Žabovřesky", normalizedKey: "žabovřesky" });
    expect(
      parseCityQuarterFromAddress("Obvodní 23, Brno ( Staré   Brno )").name,
    ).toBe("Staré Brno");
    expect(normalizeCityQuarterKey("  ŽABOVŘESKY ")).toBe("žabovřesky");
  });
  it("rejects missing, empty, nested, and trailing suffixes", () => {
    for (const value of [
      "Horova 28",
      "Horova 28 ()",
      "Horova (Br(no))",
      "Horova (Bystrc) x",
    ])
      expect(() => parseCityQuarterFromAddress(value)).toThrow();
  });
});

describe("municipal-part metadata", () => {
  it("contains every Brno municipal part and identifies Senate district 60", () => {
    expect(brnoMunicipalPartMetadata.municipalParts).toHaveLength(29);
    expect(getMunicipalPartForPrecinctNumber("06001")?.name).toBe(
      "Brno-Ivanovice",
    );
    expect(getMunicipalPartForPrecinctNumber("29001")?.name).toBe(
      "Brno-Židenice",
    );
    expect(
      brnoMunicipalPartMetadata.municipalParts.filter(
        (part) => part.senateDistrict2026 === 60,
      ),
    ).toHaveLength(11);
  });

  it("groups available precincts by source municipal-part code", () => {
    const groups = mapAvailableMunicipalParts([
      {
        id: "q",
        name: "Židenice",
        pollingPlaces: [
          {
            id: "p",
            name: "ZŠ",
            address: "A",
            precincts: [
              {
                id: "a",
                precinctNumber: "26001",
                sourcePayload: { voc: "26001" },
              },
              {
                id: "b",
                precinctNumber: "29001",
                sourcePayload: { voc: "29001" },
              },
            ],
          },
        ],
      },
    ]);
    expect(groups.map((group) => group.name)).toEqual([
      "Brno-Vinohrady",
      "Brno-Židenice",
    ]);
    expect(
      groups
        .flatMap((group) => group.pollingPlaces)
        .flatMap((place) => place.precincts)
        .map((precinct) => precinct.id)
        .sort(),
    ).toEqual(["a", "b"]);
  });
});

describe("city-quarter availability view model", () => {
  it("keeps empty availability branches and orders quarters and decimal precincts deterministically", () => {
    const rows = mapAvailableCityQuarters([
      {
        id: "b",
        name: "Žabovřesky",
        pollingPlaces: [
          {
            id: "p",
            name: "ZŠ",
            address: "A",
            precincts: [
              { id: "x", precinctNumber: "10" },
              { id: "y", precinctNumber: "2" },
            ],
          },
        ],
      },
      { id: "a", name: "Bystrc", pollingPlaces: [] },
    ]);
    expect(rows.map((row) => row.name)).toEqual(["Bystrc", "Žabovřesky"]);
    expect(
      rows[1]?.pollingPlaces[0]?.precincts.map((row) => row.precinctNumber),
    ).toEqual(["2", "10"]);
    expect(
      comparePrecinctNumbers(
        { id: "a", precinctNumber: "x", label: "x", available: true },
        { id: "b", precinctNumber: "10", label: "10", available: true },
      ),
    ).toBeGreaterThan(0);
  });
});
