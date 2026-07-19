import { describe, expect, it } from "vitest";
import { buildBrnoPrecinctQueryUrl } from "@/server/imports/arcgis/brno-precincts";

describe("buildBrnoPrecinctQueryUrl", () => {
  it("builds a query URL without geometry and with explicit fields", () => {
    const url = buildBrnoPrecinctQueryUrl();

    expect(url.pathname.endsWith("/query")).toBe(true);
    expect(url.searchParams.get("returnGeometry")).toBe("false");
    expect(url.searchParams.get("outFields")).toContain("vok");
    expect(url.searchParams.get("outFields")).toContain("datum_aktualizace");
  });
});
