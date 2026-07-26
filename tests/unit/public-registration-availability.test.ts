import { describe, expect, it } from "vitest";
import {
  formatPrecinctLabel,
  mapAvailableDistrict,
  mapAvailablePrecinct,
} from "@/server/public-registration/availability";

describe("public registration view-model mapping", () => {
  it("formats precinct labels with optional polling-place names", () => {
    expect(formatPrecinctLabel("1001", "Testovací škola")).toBe("1001 · Testovací škola");
    expect(formatPrecinctLabel("1002", null)).toBe("1002");
  });

  it("maps precinct rows into display options", () => {
    const precinct = mapAvailablePrecinct({
      id: "precinct-1",
      precinctNumber: "1001",
      pollingPlaceName: "Testovací škola",
      pollingPlaceAddress: "U Testu 1, Brno",
    });

    expect(precinct).toEqual({
      id: "precinct-1",
      precinctNumber: "1001",
      pollingPlaceName: "Testovací škola",
      pollingPlaceAddress: "U Testu 1, Brno",
      label: "1001 · Testovací škola",
    });
  });

  it("maps district rows with available precinct counts", () => {
    const district = mapAvailableDistrict({
      id: "district-1",
      name: "Brno-střed",
      slug: "brno-stred",
      precincts: [
        {
          id: "precinct-1",
          precinctNumber: "1001",
          pollingPlaceName: "Testovací škola",
          pollingPlaceAddress: "U Testu 1, Brno",
        },
        {
          id: "precinct-2",
          precinctNumber: "1002",
          pollingPlaceName: null,
          pollingPlaceAddress: "U Testu 2, Brno",
        },
      ],
    });

    expect(district.availablePrecinctCount).toBe(2);
    expect(district.label).toBe("Brno-střed · 2 volných okrsků");
    expect(district.precincts).toHaveLength(2);
  });
});
