import { brnoMunicipalPartMetadata } from "@/lib/brno-municipal-parts";

export const ELECTION_2026_FACTS = {
  verifiedAt: "2026-08-18",
  municipalElectionDates: ["2026-10-09", "2026-10-10"],
  possibleSenateSecondRoundDates: ["2026-10-16", "2026-10-17"],
  fridayHours: "14:00–22:00",
  saturdayHours: "08:00–14:00",
  senateDistrict: 60,
  sources: [
    "https://mv.gov.cz/volby/clanek/volby-do-zastupitelstev-obci-a-senatu-2026.aspx",
    "https://mv.gov.cz/clanek/ViewFile.aspx?docid=22560185",
    "https://mv.gov.cz/SCRIPT/ViewFile.aspx?docid=22560189",
    "https://www.senat.cz/senat/volby/hledani/o_obvodu.php?O=4&ke_dni=27.06.2026&kod=60",
    "https://www.brno.cz/w/volby",
  ],
} as const;

/** Campaign emphasis is deliberately independent of Senate district membership. */
export const HIGHLIGHTED_MUNICIPAL_PART_CODES = new Set([
  "13",
  "19",
  "22",
  "23",
  "27",
]);

export const HIGHLIGHTED_MUNICIPAL_PART_NOTE =
  "V městských částech označených ★ kandidujeme nebo podporujeme místní nezávislou kandidátku.";

export function isHighlightedMunicipalPart(code: string): boolean {
  return HIGHLIGHTED_MUNICIPAL_PART_CODES.has(code);
}

export function senateDistrict60MunicipalParts() {
  return brnoMunicipalPartMetadata.municipalParts.filter(
    (part) => part.senateDistrict2026 === ELECTION_2026_FACTS.senateDistrict,
  );
}
