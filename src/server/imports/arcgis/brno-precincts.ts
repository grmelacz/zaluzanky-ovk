const BRNO_VOTING_PLACES_LAYER_URL =
  "https://gis.brno.cz/ags1/rest/services/ODAE/g_volebni_mistnosti_b/FeatureServer/0";

export const brnoPrecinctImportConfig = {
  sourceKey: "brno-arcgis-g_volebni_mistnosti_b",
  layerUrl: BRNO_VOTING_PLACES_LAYER_URL,
  fieldMap: {
    sourceFeatureId: "objectid",
    precinctNumber: "vok",
    districtName: "voc",
    pollingPlaceName: "nazev",
    pollingPlaceAddress: "adr",
    sourceUpdatedAt: "datum_aktualizace",
  },
} as const;

export function buildBrnoPrecinctQueryUrl() {
  const url = new URL(`${brnoPrecinctImportConfig.layerUrl}/query`);

  url.searchParams.set("where", "1=1");
  url.searchParams.set(
    "outFields",
    [
      brnoPrecinctImportConfig.fieldMap.sourceFeatureId,
      brnoPrecinctImportConfig.fieldMap.precinctNumber,
      brnoPrecinctImportConfig.fieldMap.districtName,
      brnoPrecinctImportConfig.fieldMap.pollingPlaceName,
      brnoPrecinctImportConfig.fieldMap.pollingPlaceAddress,
      brnoPrecinctImportConfig.fieldMap.sourceUpdatedAt,
    ].join(","),
  );
  url.searchParams.set("returnGeometry", "false");
  url.searchParams.set("f", "json");

  return url;
}
