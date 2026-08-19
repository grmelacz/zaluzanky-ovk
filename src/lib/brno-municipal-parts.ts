import { z } from "zod";
import source from "@/data/brno-municipal-parts.json";

const municipalPartSchema = z.object({
  code: z.string().regex(/^\d{2}$/u),
  slug: z.string().min(1),
  name: z.string().min(1),
  senateDistrict2026: z.literal(60).nullable(),
  cityQuarters: z.array(z.string().min(1)).min(1),
});

const metadataSchema = z
  .object({
    version: z.literal(1),
    verifiedAt: z.string().date(),
    sources: z.array(z.string().url()).min(1),
    municipalParts: z.array(municipalPartSchema).length(29),
  })
  .superRefine((value, context) => {
    const seenCodes = new Set<string>();
    const seenSlugs = new Set<string>();
    for (const part of value.municipalParts) {
      if (seenCodes.has(part.code))
        context.addIssue({
          code: "custom",
          message: `Duplicitní kód městské části: ${part.code}`,
        });
      if (seenSlugs.has(part.slug))
        context.addIssue({
          code: "custom",
          message: `Duplicitní slug městské části: ${part.slug}`,
        });
      seenCodes.add(part.code);
      seenSlugs.add(part.slug);
    }
  });

export const brnoMunicipalPartMetadata = metadataSchema.parse(source);
export type BrnoMunicipalPart =
  (typeof brnoMunicipalPartMetadata.municipalParts)[number];

export function normalizeBrnoLocalityKey(value: string): string {
  return value
    .normalize("NFC")
    .trim()
    .replace(/\s+/gu, " ")
    .toLocaleLowerCase("cs-CZ");
}

const partsByCode = new Map(
  brnoMunicipalPartMetadata.municipalParts.map((part) => [part.code, part]),
);

export function getMunicipalPartForPrecinctNumber(
  precinctNumber: string,
): BrnoMunicipalPart | null {
  const normalized = precinctNumber.trim();
  const code =
    normalized.length >= 4 ? normalized.slice(0, -3).padStart(2, "0") : "";
  return partsByCode.get(code) ?? null;
}

export function municipalPartContainsCityQuarter(
  part: BrnoMunicipalPart,
  cityQuarterName: string,
): boolean {
  const key = normalizeBrnoLocalityKey(cityQuarterName);
  return part.cityQuarters.some(
    (quarter) => normalizeBrnoLocalityKey(quarter) === key,
  );
}
