import { describe, expect, it, vi } from "vitest";
import { searchMapyAddressSuggestions } from "@/server/public-registration/mapy-suggestions";

describe("searchMapyAddressSuggestions", () => {
  it("maps the Mapy suggester payload into form-friendly suggestions", async () => {
    const fetchImpl = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          items: [
            {
              name: "Janáčkovo náměstí 780/1",
              label: "Adresa",
              location: "Krnov - Pod Bezručovým vrchem, Česko",
              type: "regional.address",
              zip: "794 01",
              regionalStructure: [
                {
                  name: "780/1",
                  type: "regional.address",
                },
                {
                  name: "Janáčkovo náměstí",
                  type: "regional.street",
                },
                {
                  name: "Pod Bezručovým vrchem",
                  type: "regional.municipality_part",
                },
                {
                  name: "Krnov",
                  type: "regional.municipality",
                },
              ],
            },
          ],
          locality: [],
        }),
        {
          status: 200,
          headers: {
            "content-type": "application/json",
          },
        },
      );
    });

    const suggestions = await searchMapyAddressSuggestions(
      "Janackovo namesti 1",
      {
        apiKey: "test-api-key",
        fetchImpl,
      },
    );

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(suggestions).toEqual([
      {
        id: "regional.address:Janáčkovo náměstí 780/1:Krnov - Pod Bezručovým vrchem, Česko",
        value: "Janáčkovo náměstí 780/1, 794 01, Pod Bezručovým vrchem, Krnov",
        title: "Janáčkovo náměstí 780/1, 794 01, Pod Bezručovým vrchem, Krnov",
        description: "Adresa",
      },
    ]);

    const firstCall = fetchImpl.mock.calls[0] as
      [RequestInfo | URL, RequestInit?] | undefined;

    if (!firstCall) {
      throw new Error("Fetch was not called.");
    }

    const [calledUrlArg, requestInit] = firstCall;
    const calledUrl = new URL(String(calledUrlArg));
    expect(calledUrl.pathname).toBe("/v1/suggest");
    expect(calledUrl.searchParams.get("type")).toBe("regional");
    expect(calledUrl.searchParams.get("locality")).toBe("cz");
    expect(calledUrl.searchParams.get("query")).toBe("Janackovo namesti 1");
    expect(requestInit).toMatchObject({
      headers: {
        "X-MAPY-API-KEY": "test-api-key",
      },
    });
  });
});
