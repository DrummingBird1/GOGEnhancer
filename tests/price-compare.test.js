import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";

await import("../extension/lib/defaults.js");
await import("../extension/lib/storage.js");
await import("../extension/lib/net.js");
await import("../extension/lib/price-compare.js");

const { fetchDeals, fetchLowestEver, normalizeTitle, titlesMatch, STORE_NAMES, _clearCache } = window.GOGPlusPriceCompare;

function mockFetch(payload, ok = true) {
  globalThis.fetch = vi.fn(async () => ({
    ok,
    json: async () => payload,
  }));
}

describe("normalizeTitle / titlesMatch", () => {
  it("strips trademark symbols and punctuation, lowercases", () => {
    expect(normalizeTitle("Cyberpunk 2077™: Ultimate Edition")).toBe("cyberpunk 2077 ultimate edition");
  });

  it("matches titles that are equal after normalization", () => {
    expect(titlesMatch("Hades", "hades")).toBe(true);
  });

  it("matches the same game in another edition, but never a sequel or spin-off", () => {
    expect(titlesMatch("Cyberpunk 2077", "Cyberpunk 2077: Ultimate Edition")).toBe(true);
    expect(titlesMatch("The Witcher 3: Wild Hunt", "The Witcher 3: Wild Hunt - Game of the Year Edition")).toBe(true);
    expect(titlesMatch("Hades", "Hades II")).toBe(false);
    expect(titlesMatch("Portal", "Portal 2")).toBe(false);
  });

  it("does not match unrelated titles", () => {
    expect(titlesMatch("Hades", "Stardew Valley")).toBe(false);
  });

  it("does not match on two empty/blank titles", () => {
    expect(titlesMatch("", "")).toBe(false);
  });
});

describe("fetchDeals", () => {
  const origFetch = globalThis.fetch;
  beforeEach(() => _clearCache());
  afterEach(() => {
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
  });

  it("returns [] for an empty title without calling fetch", async () => {
    globalThis.fetch = vi.fn();
    expect(await fetchDeals("")).toEqual([]);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("keeps only recognized stores, parses numeric fields, and sorts ascending by price", async () => {
    mockFetch([
      { storeID: "1", title: "Hades", dealID: "d1", salePrice: "12.50", normalPrice: "25.00", isOnSale: "1", savings: "50.0" },
      { storeID: "7", title: "Hades", dealID: "d2", salePrice: "9.99", normalPrice: "9.99", isOnSale: "0", savings: "0" }, // GOG itself — excluded
      { storeID: "25", title: "Hades", dealID: "d3", salePrice: "8.99", normalPrice: "24.99", isOnSale: "1", savings: "64.0" },
      { storeID: "999", title: "Hades", dealID: "d4", salePrice: "1.00", normalPrice: "1.00", isOnSale: "0", savings: "0" }, // unrecognized store
    ]);
    const deals = await fetchDeals("Hades");
    expect(deals.map((d) => d.storeId)).toEqual([25, 1]); // cheapest first, GOG(7) and unknown(999) excluded
    expect(deals[0].storeName).toBe(STORE_NAMES[25]);
    expect(deals[0].price).toBe(8.99);
    expect(deals[0].savingsPct).toBe(64);
    expect(deals[0].url).toContain("dealID=d3");
  });

  it("filters out results whose title doesn't match the requested game", async () => {
    mockFetch([
      { storeID: "1", title: "Some Unrelated Game", dealID: "d1", salePrice: "5.00", normalPrice: "5.00", isOnSale: "0", savings: "0" },
    ]);
    const deals = await fetchDeals("Hades");
    expect(deals).toEqual([]);
  });

  it("de-dupes to the cheapest listing per store", async () => {
    mockFetch([
      { storeID: "1", title: "Hades", dealID: "d1", salePrice: "15.00", normalPrice: "20.00", isOnSale: "1", savings: "25" },
      { storeID: "1", title: "Hades", dealID: "d2", salePrice: "10.00", normalPrice: "20.00", isOnSale: "1", savings: "50" },
    ]);
    const deals = await fetchDeals("Hades");
    expect(deals).toHaveLength(1);
    expect(deals[0].price).toBe(10);
  });

  it("fails soft to [] on a non-ok response", async () => {
    mockFetch([], false);
    expect(await fetchDeals("Hades")).toEqual([]);
  });

  it("fails soft to [] when fetch itself rejects", async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new Error("network down");
    });
    expect(await fetchDeals("Hades")).toEqual([]);
  });

  it("fails soft to [] on malformed JSON", async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => {
        throw new Error("bad json");
      },
    }));
    expect(await fetchDeals("Hades")).toEqual([]);
  });

  it("fails soft to [] when the response body isn't an array", async () => {
    mockFetch({ error: "Missing or generic User-Agent header detected." });
    expect(await fetchDeals("Hades")).toEqual([]);
  });

  it("skips entries with a non-numeric sale price", async () => {
    mockFetch([
      { storeID: "1", title: "Hades", dealID: "d1", salePrice: "not-a-number", normalPrice: "20.00", isOnSale: "0", savings: "0" },
    ]);
    expect(await fetchDeals("Hades")).toEqual([]);
  });
});

describe("fetchDeals cache", () => {
  beforeEach(() => _clearCache());
  it("asks CheapShark once per title, however often the panel is rebuilt", async () => {
    mockFetch([{ storeID: "1", title: "Hades", dealID: "d1", salePrice: "12.50", normalPrice: "25.00", isOnSale: "1", savings: "50.0" }]);
    await fetchDeals("Hades");
    await fetchDeals("hades");
    await fetchDeals("Hades");
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });
});

describe("fetchLowestEver", () => {
  const DEALS = [{ storeID: "1", gameID: "612", title: "Hades", dealID: "d1", salePrice: "12.50", normalPrice: "25.00", isOnSale: "1", savings: "50" }];
  const DATE = Date.parse("2025-06-26T00:00:00Z") / 1000;
  /** @param {any} game what the games endpoint answers */
  function mockApi(game, deals = DEALS) {
    globalThis.fetch = vi.fn(async (url) => ({ ok: true, status: 200, json: async () => (String(url).includes("/games?") ? game : deals) }));
  }
  const calls = (part) => globalThis.fetch.mock.calls.filter((c) => String(c[0]).includes(part)).length;
  beforeEach(async () => {
    _clearCache();
    await window.GOGPlusStorage.set({ storeLows: {} });
  });
  afterEach(() => vi.useRealTimers());

  it("gives the price and its date, and shares the deals request with the table", async () => {
    mockApi({ cheapestPriceEver: { price: "4.99", date: DATE } });
    const [, low] = await Promise.all([fetchDeals("Hades"), fetchLowestEver("hades", "Hades")]);
    expect(low).toEqual({ price: 4.99, at: DATE * 1000 });
    expect(calls("/deals?")).toBe(1);
    expect(globalThis.fetch.mock.calls.some((c) => c[0] === "https://www.cheapshark.com/api/1.0/games?id=612")).toBe(true);
  });

  it("asks again only after a week", async () => {
    mockApi({ cheapestPriceEver: { price: "4.99", date: DATE } });
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    await fetchLowestEver("hades", "Hades");
    _clearCache();
    clock.mockReturnValue(now + 6 * 86400000);
    expect((await fetchLowestEver("hades", "Hades")).price).toBe(4.99);
    expect(calls("/games?")).toBe(1);
    clock.mockReturnValue(now + 8 * 86400000);
    await fetchLowestEver("hades", "Hades");
    expect(calls("/games?")).toBe(2);
  });

  it("does not use another edition's low", async () => {
    mockApi({ cheapestPriceEver: { price: "4.99", date: DATE } }, [{ ...DEALS[0], title: "Hades Deluxe Edition" }]);
    expect(await fetchLowestEver("hades", "Hades")).toBeNull();
    expect(calls("/games?")).toBe(0);
  });

  it("is null, and remembers nothing, when the answer makes no sense", async () => {
    for (const game of [{}, null, { cheapestPriceEver: { price: "0", date: DATE } }, { cheapestPriceEver: { price: "5" } }]) {
      mockApi(game);
      expect(await fetchLowestEver("hades", "Hades")).toBeNull();
    }
    expect((await window.GOGPlusStorage.get({ storeLows: {} })).storeLows).toEqual({});
  });
});
