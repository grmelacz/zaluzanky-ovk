import { describe, expect, it } from "vitest";
import {
  mapAvailablePollingPlace,
  mapAvailablePrecinct,
} from "@/server/public-registration/availability";

describe("public registration view-model mapping", () => {
  it("maps a precinct as its voc identifier only", () => {
    expect(
      mapAvailablePrecinct({ id: "precinct-1", precinctNumber: "3005" }),
    ).toEqual({
      id: "precinct-1",
      precinctNumber: "3005",
      label: "3005",
      available: true,
    });
  });

  it("marks an active reservation as unavailable without hiding it", () => {
    expect(
      mapAvailablePrecinct({ id: "precinct-1", precinctNumber: "23035", activeApplicationCount: 1 }),
    ).toMatchObject({ available: false, label: "23035 (nelze vybrat, již obsazen)" });
  });

  it("maps a polling place from name/address with its available precincts", () => {
    const pollingPlace = mapAvailablePollingPlace({
      id: "place-1",
      name: "Společenské centrum",
      address: "Odbojářská 1127/2, Brno (Bystrc)",
      precincts: [
        { id: "precinct-1", precinctNumber: "3005" },
        { id: "precinct-2", precinctNumber: "3006" },
      ],
    });

    expect(pollingPlace.label).toBe(
      "Společenské centrum — Odbojářská 1127/2, Brno (Bystrc)",
    );
    expect(pollingPlace.availablePrecinctCount).toBe(2);
  });
});
