import { describe, expect, it } from "vitest";
import {
  mapAvailableMunicipalParts,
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
      mapAvailablePrecinct({
        id: "precinct-1",
        precinctNumber: "23035",
        activeApplicationCount: 1,
      }),
    ).toMatchObject({
      available: false,
      label: "23035 (nelze vybrat, již obsazen)",
    });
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

  it("keeps occupied precincts in deterministically sorted public hierarchy branches", () => {
    const municipalParts = mapAvailableMunicipalParts([
      {
        id: "quarter-1",
        name: "Test",
        pollingPlaces: [
          {
            id: "place-z",
            name: "Základní škola Z",
            address: "Zkušební 2",
            precincts: [
              {
                id: "precinct-1005",
                precinctNumber: "1005",
                sourcePayload: { voc: "01005" },
                _count: { applications: 0 },
              },
              {
                id: "precinct-1002",
                precinctNumber: "1002",
                sourcePayload: { voc: "01002" },
                _count: { applications: 1 },
              },
            ],
          },
          {
            id: "place-a",
            name: "Základní škola A",
            address: "Zkušební 1",
            precincts: [
              {
                id: "precinct-1003",
                precinctNumber: "1003",
                sourcePayload: { voc: "01003" },
                _count: { applications: 0 },
              },
            ],
          },
        ],
      },
    ]);

    expect(municipalParts).toHaveLength(1);
    expect(municipalParts[0]?.pollingPlaces.map((place) => place.id)).toEqual([
      "place-a",
      "place-z",
    ]);
    expect(
      municipalParts[0]?.pollingPlaces[1]?.precincts.map(
        (precinct) => precinct.precinctNumber,
      ),
    ).toEqual(["1002", "1005"]);
    expect(municipalParts[0]?.pollingPlaces[1]?.precincts[0]).toMatchObject({
      available: false,
      label: "1002 (nelze vybrat, již obsazen)",
    });
  });
});
