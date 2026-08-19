import { describe, expect, it } from "vitest";
import { brnoMunicipalPartMetadata } from "@/lib/brno-municipal-parts";
import {
  ELECTION_2026_FACTS,
  HIGHLIGHTED_MUNICIPAL_PART_NOTE,
  isHighlightedMunicipalPart,
  senateDistrict60MunicipalParts,
} from "@/lib/election-2026";

describe("2026 election information", () => {
  it("keeps the official dates and opening hours in one server-owned module", () => {
    expect(ELECTION_2026_FACTS.municipalElectionDates).toEqual([
      "2026-10-09",
      "2026-10-10",
    ]);
    expect(ELECTION_2026_FACTS.possibleSenateSecondRoundDates).toEqual([
      "2026-10-16",
      "2026-10-17",
    ]);
    expect(ELECTION_2026_FACTS.fridayHours).toBe("14:00–22:00");
    expect(ELECTION_2026_FACTS.saturdayHours).toBe("08:00–14:00");
    expect(ELECTION_2026_FACTS.sources).toHaveLength(5);
  });
  it("uses existing 29-part metadata for the Senate boundary and campaign emphasis", () => {
    expect(brnoMunicipalPartMetadata.municipalParts).toHaveLength(29);
    expect(
      senateDistrict60MunicipalParts().every(
        (part) => part.senateDistrict2026 === 60,
      ),
    ).toBe(true);
    expect(
      [
        "Brno-střed",
        "Brno-Královo Pole",
        "Brno-Žabovřesky",
        "Brno-Starý Lískovec",
        "Brno-Řečkovice a Mokrá Hora",
      ].every((name) =>
        isHighlightedMunicipalPart(
          brnoMunicipalPartMetadata.municipalParts.find(
            (part) => part.name === name,
          )!.code,
        ),
      ),
    ).toBe(true);
    expect(HIGHLIGHTED_MUNICIPAL_PART_NOTE).toBe(
      "V městských částech označených ★ kandidujeme nebo podporujeme místní nezávislou kandidátku.",
    );
  });
});
