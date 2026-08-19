import { describe, expect, it } from "vitest";
import {
  ArcGisImportError,
  buildBrnoPrecinctQueryUrl,
  fetchBrnoPrecinctSnapshot,
  mapBrnoPrecinctFeature,
} from "@/server/imports/arcgis/brno-precincts";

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
    expect(
      mapBrnoPrecinctFeature({
        attributes: {
          objectid: 3,
          vok: "12",
          voc: "3005",
          nazev: " Škola ",
          adr: " Adresa 1 (Test) ",
          datum_aktualizace: 1_700_000_000_000,
        },
      }),
    ).toMatchObject({
      sourceFeatureId: "3",
      precinctNumber: "3005",
      pollingPlaceName: "Škola",
      pollingPlaceAddress: "Adresa 1 (Test)",
    });
    expect(() =>
      mapBrnoPrecinctFeature({
        attributes: { objectid: "x", vok: "12", voc: "4", adr: "A (Test)" },
      }),
    ).toThrow(ArcGisImportError);
    try {
      mapBrnoPrecinctFeature({
        attributes: {
          objectid: 3,
          vok: 12,
          voc: "4",
          nazev: "ZŠ",
          adr: "A (Test)",
          datum_aktualizace: "not-a-date",
        },
      });
      throw new Error("Expected malformed source date to fail.");
    } catch (error) {
      expect(error).toMatchObject({ code: "source_validation_failed" });
    }
  });

  it("rejects a real-format precinct whose municipal part and locality disagree", () => {
    expect(() =>
      mapBrnoPrecinctFeature({
        attributes: {
          objectid: 3,
          vok: 30001,
          voc: "06001",
          nazev: "ZŠ",
          adr: "A (Židenice)",
          datum_aktualizace: null,
        },
      }),
    ).toThrow(ArcGisImportError);
  });

  it("paginates, retries transient failures, and rejects ArcGIS error payloads", async () => {
    let calls = 0;
    const snapshot = await fetchBrnoPrecinctSnapshot({
      fetchFn: async () => {
        calls += 1;
        if (calls === 1) return new Response("", { status: 503 });
        return Response.json({
          features: [
            {
              attributes: {
                objectid: 1,
                vok: 1,
                voc: 1,
                nazev: "ZŠ",
                adr: "A (Test)",
                datum_aktualizace: null,
              },
            },
          ],
        });
      },
      sleep: async () => undefined,
    });
    expect(snapshot).toHaveLength(1);
    await expect(
      fetchBrnoPrecinctSnapshot({
        fetchFn: async () => Response.json({ error: { message: "no" } }),
      }),
    ).rejects.toMatchObject({ code: "arcgis_invalid_response" });
  });

  it("retries network and timeout failures exactly three times", async () => {
    let calls = 0;
    await expect(
      fetchBrnoPrecinctSnapshot({
        fetchFn: async () => {
          calls += 1;
          throw new Error("network timeout");
        },
        sleep: async () => undefined,
      }),
    ).rejects.toMatchObject({ code: "arcgis_unavailable" });
    expect(calls).toBe(3);
  });

  it("paginates through a full page and rejects a repeated source page", async () => {
    const fullPage = Array.from({ length: 1_000 }, (_, index) => ({
      attributes: {
        objectid: index + 1,
        vok: index + 1,
        voc: index + 10_000,
        nazev: "ZŠ",
        adr: "Adresa (Test)",
        datum_aktualizace: null,
      },
    }));
    const offsets: string[] = [];
    const snapshot = await fetchBrnoPrecinctSnapshot({
      fetchFn: async (input) => {
        const url = new URL(String(input));
        offsets.push(url.searchParams.get("resultOffset") ?? "");
        return Response.json({
          features: offsets.length === 1 ? fullPage : [],
        });
      },
      sleep: async () => undefined,
    });
    expect(snapshot).toHaveLength(1_000);
    expect(offsets).toEqual(["0", "1000"]);

    await expect(
      fetchBrnoPrecinctSnapshot({
        fetchFn: async () => Response.json({ features: fullPage }),
        sleep: async () => undefined,
      }),
    ).rejects.toMatchObject({ code: "source_validation_failed" });
  });

  it("classifies exhausted transient HTTP failures as unavailable", async () => {
    await expect(
      fetchBrnoPrecinctSnapshot({
        fetchFn: async () => new Response("busy", { status: 503 }),
        sleep: async () => undefined,
      }),
    ).rejects.toMatchObject({ code: "arcgis_unavailable" });
  });
});
