import { describe, expect, it } from "vitest";
import { ArcGisImportError, buildBrnoPrecinctQueryUrl, fetchBrnoPrecinctSnapshot, mapBrnoPrecinctFeature } from "@/server/imports/arcgis/brno-precincts";

describe("buildBrnoPrecinctQueryUrl", () => {
  it("builds a query URL without geometry and with explicit fields", () => {
    const url = buildBrnoPrecinctQueryUrl();

    expect(url.pathname.endsWith("/query")).toBe(true);
    expect(url.searchParams.get("returnGeometry")).toBe("false");
    expect(url.searchParams.get("outFields")).toContain("vok");
    expect(url.searchParams.get("outFields")).toContain("datum_aktualizace");
    expect(url.searchParams.get("resultRecordCount")).toBe("1000");
    expect(url.searchParams.get("orderByFields")).toBe("objectid ASC");
  });

  it("canonicalizes the explicit allow-listed fields and rejects malformed source identifiers", () => {
    expect(mapBrnoPrecinctFeature({ attributes: { objectid: 3, vok: "12", voc: "3005", nazev: " Škola ", adr: " Adresa 1 ", datum_aktualizace: 1_700_000_000_000 } })).toMatchObject({ sourceFeatureId: "3", precinctNumber: "3005", pollingPlaceName: "Škola", pollingPlaceAddress: "Adresa 1" });
    expect(() => mapBrnoPrecinctFeature({ attributes: { objectid: "x", vok: "12", voc: "4", adr: "A" } })).toThrow(ArcGisImportError);
  });

  it("paginates, retries transient failures, and rejects ArcGIS error payloads", async () => {
    let calls = 0;
    const snapshot = await fetchBrnoPrecinctSnapshot({ fetchFn: async () => { calls += 1; if (calls === 1) return new Response("", { status: 503 }); return Response.json({ features: [{ attributes: { objectid: 1, vok: 1, voc: 1, nazev: "ZŠ", adr: "A", datum_aktualizace: null } }] }); }, sleep: async () => undefined });
    expect(snapshot).toHaveLength(1);
    await expect(fetchBrnoPrecinctSnapshot({ fetchFn: async () => Response.json({ error: { message: "no" } }) })).rejects.toMatchObject({ code: "arcgis_invalid_response" });
  });

  it("retries network and timeout failures exactly three times", async () => {
    let calls = 0;
    await expect(fetchBrnoPrecinctSnapshot({ fetchFn: async () => { calls += 1; throw new Error("network timeout"); }, sleep: async () => undefined })).rejects.toMatchObject({ code: "arcgis_unavailable" });
    expect(calls).toBe(3);
  });
});
