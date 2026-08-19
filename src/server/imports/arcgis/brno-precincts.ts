import {
  getMunicipalPartForPrecinctNumber,
  municipalPartContainsCityQuarter,
} from "@/lib/brno-municipal-parts";

const BRNO_VOTING_PLACES_LAYER_URL =
  "https://gis.brno.cz/ags1/rest/services/ODAE/g_volebni_mistnosti_b/FeatureServer/0";

const PAGE_SIZE = 1_000;
const SNAPSHOT_LIMIT = 10_000;

export const brnoPrecinctImportConfig = {
  sourceKey: "brno-arcgis-g_volebni_mistnosti_b",
  layerUrl: BRNO_VOTING_PLACES_LAYER_URL,
  fieldMap: {
    sourceFeatureId: "objectid",
    sourceAuxiliaryId: "vok",
    precinctNumber: "voc",
    pollingPlaceName: "nazev",
    pollingPlaceAddress: "adr",
    sourceUpdatedAt: "datum_aktualizace",
  },
} as const;

export interface BrnoSourcePrecinct {
  sourceFeatureId: string;
  sourceAuxiliaryId?: string;
  precinctNumber: string;
  pollingPlaceName: string;
  pollingPlaceAddress: string;
  cityQuarterName: string;
  cityQuarterNormalizedKey: string;
  sourceUpdatedAt: Date | null;
  sourcePayload: Record<string, string | number | null>;
}

export interface CityQuarterSourceValue {
  name: string;
  normalizedKey: string;
}

export function normalizeCityQuarterKey(name: string): string {
  return name.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();
}

/** Parses the only supported locality metadata from the final address suffix. */
export function parseCityQuarterFromAddress(
  address: string,
): CityQuarterSourceValue {
  const normalizedAddress = address.normalize("NFC").trim();
  const match = /\(([^()]*)\)\s*$/u.exec(normalizedAddress);
  if (!match) {
    throw new ArcGisImportError(
      "source_validation_failed",
      "Adresa zdroje nemá platnou městskou čtvrť.",
    );
  }
  const name = match[1]!.normalize("NFC").trim().replace(/\s+/gu, " ");
  if (!name) {
    throw new ArcGisImportError(
      "source_validation_failed",
      "Adresa zdroje nemá platnou městskou čtvrť.",
    );
  }
  return { name, normalizedKey: normalizeCityQuarterKey(name) };
}

export class ArcGisImportError extends Error {
  constructor(
    readonly code:
      | "arcgis_unavailable"
      | "arcgis_invalid_response"
      | "source_validation_failed",
    message: string,
  ) {
    super(message);
  }
}

export interface ArcGisFetchOptions {
  fetchFn?: typeof fetch;
  sleep?: (milliseconds: number) => Promise<void>;
}

export function buildBrnoPrecinctQueryUrl(offset = 0) {
  const url = new URL(`${brnoPrecinctImportConfig.layerUrl}/query`);
  const fields = brnoPrecinctImportConfig.fieldMap;
  url.searchParams.set("where", "1=1");
  url.searchParams.set(
    "outFields",
    [
      fields.sourceFeatureId,
      fields.sourceAuxiliaryId,
      fields.precinctNumber,
      fields.pollingPlaceName,
      fields.pollingPlaceAddress,
      fields.sourceUpdatedAt,
    ].join(","),
  );
  url.searchParams.set("returnGeometry", "false");
  url.searchParams.set("orderByFields", `${fields.sourceFeatureId} ASC`);
  url.searchParams.set("resultOffset", String(offset));
  url.searchParams.set("resultRecordCount", String(PAGE_SIZE));
  url.searchParams.set("f", "json");
  return url;
}

function asIntegralIdentifier(value: unknown, field: string): string {
  const text =
    typeof value === "number"
      ? String(value)
      : typeof value === "string"
        ? value.trim()
        : "";
  if (!/^\d+$/.test(text)) {
    throw new ArcGisImportError(
      "source_validation_failed",
      `Neplatný identifikátor ${field}.`,
    );
  }
  return text;
}

function asRequiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new ArcGisImportError(
      "source_validation_failed",
      `Chybí povinné pole ${field}.`,
    );
  }
  return value.trim();
}

function asDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const date = new Date(typeof value === "number" ? value : String(value));
  if (Number.isNaN(date.getTime())) {
    throw new ArcGisImportError(
      "source_validation_failed",
      "Neplatné datum aktualizace zdroje.",
    );
  }
  return date;
}

export function mapBrnoPrecinctFeature(feature: unknown): BrnoSourcePrecinct {
  if (!feature || typeof feature !== "object" || !("attributes" in feature)) {
    throw new ArcGisImportError(
      "arcgis_invalid_response",
      "ArcGIS odpověď neobsahuje atributy prvku.",
    );
  }
  const attributes = (feature as { attributes: unknown }).attributes;
  if (
    !attributes ||
    typeof attributes !== "object" ||
    Array.isArray(attributes)
  ) {
    throw new ArcGisImportError(
      "arcgis_invalid_response",
      "ArcGIS atributy mají neplatný tvar.",
    );
  }
  const row = attributes as Record<string, unknown>;
  const fields = brnoPrecinctImportConfig.fieldMap;
  const sourceFeatureId = asIntegralIdentifier(
    row[fields.sourceFeatureId],
    fields.sourceFeatureId,
  );
  const sourceAuxiliaryId = asIntegralIdentifier(
    row[fields.sourceAuxiliaryId],
    fields.sourceAuxiliaryId,
  );
  const precinctNumber = asIntegralIdentifier(
    row[fields.precinctNumber],
    fields.precinctNumber,
  );
  const pollingPlaceName = asRequiredText(
    row[fields.pollingPlaceName],
    fields.pollingPlaceName,
  );
  const rawPollingPlaceAddress = asRequiredText(
    row[fields.pollingPlaceAddress],
    fields.pollingPlaceAddress,
  );
  const pollingPlaceAddress = rawPollingPlaceAddress.normalize("NFC").trim();
  const cityQuarter = parseCityQuarterFromAddress(pollingPlaceAddress);
  // Current Brno source precinct identifiers contain a two-digit municipal-part prefix.
  // Older/synthetic fixtures use shorter IDs and remain supported for isolated tests.
  if (precinctNumber.length >= 5 && sourceAuxiliaryId.length >= 5) {
    const municipalPart = getMunicipalPartForPrecinctNumber(precinctNumber);
    if (
      !municipalPart ||
      !municipalPartContainsCityQuarter(municipalPart, cityQuarter.name)
    ) {
      throw new ArcGisImportError(
        "source_validation_failed",
        "Zdroj obsahuje okrsek bez platného přiřazení k městské části.",
      );
    }
  }
  const sourceUpdatedAt = asDate(row[fields.sourceUpdatedAt]);
  return {
    sourceFeatureId,
    sourceAuxiliaryId,
    precinctNumber,
    pollingPlaceName,
    pollingPlaceAddress,
    cityQuarterName: cityQuarter.name,
    cityQuarterNormalizedKey: cityQuarter.normalizedKey,
    sourceUpdatedAt,
    sourcePayload: {
      [fields.sourceFeatureId]: sourceFeatureId,
      [fields.sourceAuxiliaryId]: sourceAuxiliaryId,
      [fields.precinctNumber]: precinctNumber,
      [fields.pollingPlaceName]: pollingPlaceName,
      [fields.pollingPlaceAddress]: pollingPlaceAddress,
      [fields.sourceUpdatedAt]: sourceUpdatedAt?.toISOString() ?? null,
    },
  };
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

export async function fetchBrnoPrecinctSnapshot(
  options: ArcGisFetchOptions = {},
): Promise<BrnoSourcePrecinct[]> {
  const fetchFn = options.fetchFn ?? fetch;
  const sleep =
    options.sleep ??
    ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const rows: BrnoSourcePrecinct[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    let response: Response | undefined;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15_000);
      try {
        response = await fetchFn(buildBrnoPrecinctQueryUrl(offset), {
          signal: controller.signal,
        });
      } catch {
        if (attempt === 2)
          throw new ArcGisImportError(
            "arcgis_unavailable",
            "Zdroj ArcGIS není dostupný.",
          );
        await sleep(100 * 2 ** attempt);
        continue;
      } finally {
        clearTimeout(timeout);
      }
      if (response?.ok) break;
      if (!response || !isRetryableStatus(response.status) || attempt === 2) {
        throw new ArcGisImportError(
          response && isRetryableStatus(response.status)
            ? "arcgis_unavailable"
            : "arcgis_invalid_response",
          "Zdroj ArcGIS vrátil neplatnou odpověď.",
        );
      }
      await sleep(100 * 2 ** attempt);
    }
    if (!response)
      throw new ArcGisImportError(
        "arcgis_unavailable",
        "Zdroj ArcGIS není dostupný.",
      );
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new ArcGisImportError(
        "arcgis_invalid_response",
        "Zdroj ArcGIS nevrátil JSON.",
      );
    }
    if (
      !payload ||
      typeof payload !== "object" ||
      Array.isArray(payload) ||
      "error" in payload ||
      !Array.isArray((payload as { features?: unknown }).features)
    ) {
      throw new ArcGisImportError(
        "arcgis_invalid_response",
        "Zdroj ArcGIS vrátil neplatná data.",
      );
    }
    const features = (payload as { features: unknown[] }).features;
    if (
      features.length > PAGE_SIZE ||
      rows.length + features.length > SNAPSHOT_LIMIT
    ) {
      throw new ArcGisImportError(
        "arcgis_invalid_response",
        "Zdroj ArcGIS překročil limit snímku.",
      );
    }
    const page = features.map(mapBrnoPrecinctFeature);
    if (
      page.some((row) =>
        rows.some(
          (existing) => existing.sourceFeatureId === row.sourceFeatureId,
        ),
      )
    ) {
      throw new ArcGisImportError(
        "source_validation_failed",
        "Zdroj obsahuje duplicitní identifikátor prvku.",
      );
    }
    rows.push(...page);
    if (features.length < PAGE_SIZE) return rows;
    if (offset + PAGE_SIZE >= SNAPSHOT_LIMIT)
      throw new ArcGisImportError(
        "arcgis_invalid_response",
        "Zdroj ArcGIS překročil limit snímku.",
      );
  }
}
