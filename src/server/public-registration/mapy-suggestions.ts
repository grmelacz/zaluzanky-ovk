import { z } from "zod";
import { getServerEnv } from "@/server/config/env";

const mapySuggestionItemSchema = z
  .object({
    name: z.string(),
    label: z.string().optional(),
    location: z.string().optional(),
    type: z.string().optional(),
    zip: z.string().optional(),
    regionalStructure: z
      .array(
        z
          .object({
            name: z.string(),
            type: z.string(),
            isoCode: z.string().optional(),
          })
          .passthrough(),
      )
      .optional(),
  })
  .passthrough();

const mapySuggestionResponseSchema = z
  .object({
    items: z.array(mapySuggestionItemSchema).default([]),
    locality: z.array(z.unknown()).default([]),
  })
  .passthrough();

export interface PublicAddressSuggestion {
  id: string;
  value: string;
  title: string;
  description: string;
}

export interface MapySuggestionFetchOptions {
  apiKey: string;
  fetchImpl?: typeof fetch;
}

export async function searchMapyAddressSuggestions(
  query: string,
  options: MapySuggestionFetchOptions,
): Promise<PublicAddressSuggestion[]> {
  const trimmedQuery = query.trim();

  if (trimmedQuery.length < 3) {
    return [];
  }

  const url = new URL("https://api.mapy.com/v1/suggest");
  url.searchParams.set("query", trimmedQuery);
  url.searchParams.set("type", "regional");
  url.searchParams.set("lang", "cs");
  url.searchParams.set("locality", "cz");

  const response = await (options.fetchImpl ?? fetch)(url, {
    headers: {
      "X-MAPY-API-KEY": options.apiKey,
      Accept: "application/json",
    },
    cache: "no-store",
  });

  if (!response.ok) {
    return [];
  }

  const payload = mapySuggestionResponseSchema.safeParse(await response.json());

  if (!payload.success) {
    return [];
  }

  return mapSuggestions(payload.data).slice(0, 6);
}

export async function searchMapyAddressSuggestionsFromEnv(
  query: string,
  fetchImpl?: typeof fetch,
) {
  const env = getServerEnv();
  return searchMapyAddressSuggestions(query, {
    apiKey: env.MAPY_API_KEY,
    ...(fetchImpl ? { fetchImpl } : {}),
  });
}

function mapSuggestions(
  payload: z.infer<typeof mapySuggestionResponseSchema>,
): PublicAddressSuggestion[] {
  const combined = payload.items;
  const deduplicated = new Map<string, PublicAddressSuggestion>();

  for (const item of combined) {
    const value = formatSuggestionValue(item);
    const suggestion: PublicAddressSuggestion = {
      id: [item.type ?? "suggestion", item.name, item.location ?? ""].join(":"),
      value,
      title: value,
      description: item.label ?? "",
    };

    if (!deduplicated.has(value)) {
      deduplicated.set(value, suggestion);
    }
  }

  return [...deduplicated.values()];
}

function formatSuggestionValue(
  item: z.infer<typeof mapySuggestionItemSchema>,
): string {
  const streetName = findRegionalStructureName(
    item.regionalStructure,
    "regional.street",
  );
  const streetNumber = findRegionalStructureName(
    item.regionalStructure,
    "regional.address",
  );
  const cityDistrict = findRegionalStructureName(
    item.regionalStructure,
    "regional.municipality_part",
  );
  const city =
    findRegionalStructureName(
      item.regionalStructure,
      "regional.municipality",
    ) ?? findRegionalStructureName(item.regionalStructure, "regional.city");
  const street = [streetName, streetNumber].filter(Boolean).join(" ");
  const streetPart = street || item.name;
  const zip = item.zip?.trim();

  return [streetPart, zip, cityDistrict, city].filter(Boolean).join(", ");
}

function findRegionalStructureName(
  regionalStructure: ReadonlyArray<{ name: string; type: string }> | undefined,
  type: string,
): string | undefined {
  return (
    regionalStructure?.find((entry) => entry.type === type)?.name.trim() ||
    undefined
  );
}
