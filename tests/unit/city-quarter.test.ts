import { describe, expect, it } from "vitest";
import { parseCityQuarterFromAddress, normalizeCityQuarterKey } from "@/server/imports/arcgis/brno-precincts";
import { comparePrecinctNumbers, mapAvailableCityQuarters } from "@/server/public-registration/availability";

describe("city-quarter source parsing", () => {
  it("preserves an address and parses normalized Czech suffixes", () => {
    expect(parseCityQuarterFromAddress(" Horova 28, Brno (Žabovřesky) ")).toEqual({ name: "Žabovřesky", normalizedKey: "žabovřesky" });
    expect(parseCityQuarterFromAddress("Obvodní 23, Brno ( Staré   Brno )").name).toBe("Staré Brno");
    expect(normalizeCityQuarterKey("  ŽABOVŘESKY ")).toBe("žabovřesky");
  });
  it("rejects missing, empty, nested, and trailing suffixes", () => {
    for (const value of ["Horova 28", "Horova 28 ()", "Horova (Br(no))", "Horova (Bystrc) x"]) expect(() => parseCityQuarterFromAddress(value)).toThrow();
  });
});

describe("city-quarter availability view model", () => {
  it("drops empty levels and orders quarters and decimal precincts deterministically", () => {
    const rows = mapAvailableCityQuarters([{ id: "b", name: "Žabovřesky", pollingPlaces: [{ id: "p", name: "ZŠ", address: "A", precincts: [{ id: "x", precinctNumber: "10" }, { id: "y", precinctNumber: "2" }] }] }, { id: "a", name: "Bystrc", pollingPlaces: [] }]);
    expect(rows.map((row) => row.name)).toEqual(["Žabovřesky"]);
    expect(rows[0]?.pollingPlaces[0]?.precincts.map((row) => row.precinctNumber)).toEqual(["2", "10"]);
    expect(comparePrecinctNumbers({ id: "a", precinctNumber: "x", label: "x" }, { id: "b", precinctNumber: "10", label: "10" })).toBeGreaterThan(0);
  });
});
