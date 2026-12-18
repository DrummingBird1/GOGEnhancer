import { describe, it, expect, beforeEach } from "vitest";

// Loads the storage stack first so price-history can use GOGPlusStorage.
await import("../extension/lib/defaults.js");
await import("../extension/lib/storage.js");
await import("../extension/lib/validate.js");
await import("../extension/lib/history-core.js");
await import("../extension/content/price-history.js");
import { installHistoryWriter } from "./helpers/history-writer.js";

const History = window.GOGPlusPriceHistory;
const { evictLeastRecentlyUpdated, TOTAL_BUDGET_BYTES } = window.GOGPlusHistoryCore;

beforeEach(() => {
  globalThis.__resetChromeStores();
  installHistoryWriter();
});

describe("GOGPlusPriceHistory.record", () => {
  it("creates the slug entry on first record", async () => {
    await History.record("witcher_3", 29.99, "USD");
    const entries = await History.get("witcher_3");
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ p: 29.99, c: "USD" });
    expect(entries[0].d).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("dedupes when the same price is recorded the same day", async () => {
    await History.record("witcher_3", 29.99, "USD");
    await History.record("witcher_3", 29.99, "USD");
    const entries = await History.get("witcher_3");
    expect(entries).toHaveLength(1);
  });

  it("appends a new entry when the price changes", async () => {
    await History.record("witcher_3", 29.99, "USD");
    await History.record("witcher_3", 19.99, "USD");
    const entries = await History.get("witcher_3");
    expect(entries).toHaveLength(2);
    expect(entries.map((e) => e.p)).toEqual([29.99, 19.99]);
  });

  it("ignores invalid inputs (no slug, non-positive price)", async () => {
    await History.record("", 10, "USD");
    await History.record("g", 0, "USD");
    await History.record("g", -5, "USD");
    expect(await History.get("g")).toEqual([]);
  });

  it("trims history to MAX_ENTRIES (100) by dropping oldest", async () => {
    // 110 distinct prices so each call creates a new entry
    for (let i = 1; i <= 110; i++) {
      await History.record("g", i, "USD");
    }
    const entries = await History.get("g");
    expect(entries.length).toBe(100);
    // Oldest 10 were dropped: first entry should be price 11, last should be 110
    expect(entries[0].p).toBe(11);
    expect(entries[entries.length - 1].p).toBe(110);
  });
});

describe("GOGPlusPriceHistory.get", () => {
  it("returns an empty array for an unknown slug", async () => {
    const entries = await History.get("never_seen");
    expect(entries).toEqual([]);
  });
});

describe("GOGPlusPriceHistory.lowest", () => {
  it("returns null when no snapshots exist", async () => {
    expect(await History.lowest("never_seen")).toBe(null);
  });

  it("finds the lowest price across snapshots", async () => {
    await History.record("g", 29.99, "USD");
    await History.record("g", 9.99, "USD");
    await History.record("g", 19.99, "USD");
    const low = await History.lowest("g");
    expect(low).toMatchObject({ price: 9.99, currency: "USD" });
    expect(low.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("GOGPlusPriceHistory.stats", () => {
  it("returns null with no snapshots", async () => {
    expect(await History.stats("nothing_here")).toBe(null);
  });

  it("computes count / min / max / avg / first / latest / currency", async () => {
    await History.record("g", 20, "USD");
    await History.record("g", 10, "USD");
    await History.record("g", 30, "USD");
    const s = await History.stats("g");
    expect(s.count).toBe(3);
    expect(s.min.price).toBe(10);
    expect(s.max.price).toBe(30);
    expect(s.avg).toBe(20);
    expect(s.first.p).toBe(20);
    expect(s.latest.p).toBe(30);
    expect(s.currency).toBe("USD");
  });
});

// STOR-2: historyMaxEntries caps entries PER game, but nothing capped the
// number of GAMES tracked. A long-time user visiting hundreds of titles had
// no eviction path before storage.local's ~5MB ceiling.
describe("price-history total-size eviction (evictLeastRecentlyUpdated)", () => {
  it("leaves a small history untouched", () => {
    const history = { a: [{ d: "2024-01-01", p: 10, c: "USD" }] };
    const before = JSON.stringify(history);
    evictLeastRecentlyUpdated(history);
    expect(JSON.stringify(history)).toBe(before);
  });

  // ~19KB per fully-populated (500-entry) game, so ~111 games clears the
  // 4MB budget at about twice that — 240 gives headroom without the test getting too slow.
  const GAMES_TO_EXCEED_BUDGET = 240;
  const bigEntries = (lastDate) =>
    Array.from({ length: 500 }, (_, i) => ({
      d: i === 499 ? lastDate : "2020-01-01",
      p: 9.99,
      c: "USD",
    }));

  it("evicts the least-recently-updated games first when over budget, keeping the newest", () => {
    const history = {};
    for (let g = 0; g < GAMES_TO_EXCEED_BUDGET; g++) {
      // Ascending dates: game_0 is the stalest, the last one is the newest.
      const year = 1990 + g;
      history[`game_${g}`] = bigEntries(`${year}-01-01`);
    }
    expect(JSON.stringify(history).length).toBeGreaterThan(TOTAL_BUDGET_BYTES);

    evictLeastRecentlyUpdated(history);

    expect(history.game_0).toBeUndefined();
    expect(history[`game_${GAMES_TO_EXCEED_BUDGET - 1}`]).toBeDefined();
    expect(JSON.stringify(history).length).toBeLessThanOrEqual(TOTAL_BUDGET_BYTES);
  });

  it("keeps watched and noted games while there is anything else to evict", () => {
    const history = {};
    for (let g = 0; g < GAMES_TO_EXCEED_BUDGET; g++) history[`game_${g}`] = bigEntries(`${1990 + g}-01-01`);
    evictLeastRecentlyUpdated(history, new Set(["game_0"]));
    expect(history.game_0).toBeDefined(); // the stalest of all, but watched
    expect(history.game_1).toBeUndefined();
    expect(JSON.stringify(history).length).toBeLessThanOrEqual(TOTAL_BUDGET_BYTES);
  });

  it("the writer keeps the games in the user's alerts, wishlist and notes", async () => {
    const priceHistory = {};
    for (let g = 0; g < GAMES_TO_EXCEED_BUDGET; g++) priceHistory[`game_${g}`] = bigEntries(`${1990 + g}-01-01`);
    await new Promise((r) => chrome.storage.local.set({ priceHistory, wishlistSlugs: ["game_0"], priceAlerts: { game_1: { threshold: 5, currency: "USD" } }, notes: { game_2: "gift" } }, r));
    await History.record("fresh_game", 9.99, "USD");
    const after = (await new Promise((r) => chrome.storage.local.get(["priceHistory"], r))).priceHistory;
    expect(Object.keys(after)).toEqual(expect.arrayContaining(["game_0", "game_1", "game_2", "fresh_game"]));
    expect(after.game_3).toBeUndefined();
  });

  it("never evicts every game if evicting fewer already fits the budget", () => {
    const history = {
      oldest: bigEntries("2021-01-01"),
      newest: bigEntries("2024-12-31"),
    };
    evictLeastRecentlyUpdated(history);
    // Well under budget already — nothing should be evicted.
    expect(history.oldest).toBeDefined();
    expect(history.newest).toBeDefined();
  });

  it("is wired into record(): recording for a fresh slug can evict stale games once over budget", async () => {
    // Seed storage directly with an over-budget history, bypassing record()'s
    // own per-call trimming, then confirm a real record() call triggers
    // eviction as a side effect.
    const seeded = {};
    for (let g = 0; g < GAMES_TO_EXCEED_BUDGET; g++) {
      seeded[`stale_game_${g}`] = bigEntries("2019-01-01");
    }
    expect(JSON.stringify(seeded).length).toBeGreaterThan(TOTAL_BUDGET_BYTES);
    await window.GOGPlusStorage.set({ priceHistory: seeded });

    await History.record("brand_new_game", 19.99, "USD");

    const after = await window.GOGPlusStorage.get({ priceHistory: {} });
    expect(after.priceHistory.brand_new_game).toBeDefined();
    expect(JSON.stringify(after.priceHistory).length).toBeLessThanOrEqual(TOTAL_BUDGET_BYTES);
  });
});

describe("list price (b)", () => {
  const get = () => new Promise((r) => chrome.storage.local.get("priceHistory", (v) => r(v.priceHistory)));

  it("records the struck-through price only when it is above the price being asked", async () => {
    globalThis.__resetChromeStores();
    await window.GOGPlusPriceHistory.record("a", 5, "USD", 10);
    await window.GOGPlusPriceHistory.record("b", 5, "USD", 5);
    await window.GOGPlusPriceHistory.record("c", 5, "USD", undefined);
    const h = await get();
    expect(h.a[0]).toMatchObject({ p: 5, c: "USD", b: 10 });
    expect(h.b[0].b).toBeUndefined();
    expect(h.c[0].b).toBeUndefined();
  });

  it("back-fills a list price seen later on the same day and for an unchanged price", async () => {
    globalThis.__resetChromeStores();
    await window.GOGPlusPriceHistory.record("a", 5, "USD");
    await window.GOGPlusPriceHistory.record("a", 5, "USD", 10);
    expect((await get()).a).toHaveLength(1);
    expect((await get()).a[0].b).toBe(10);
    await window.GOGPlusPriceHistory.record("a", 5, "USD", 12);
    expect((await get()).a[0].b).toBe(10); // same day: first list price kept
    const hist = await get();
    hist.a[0].d = "2020-01-01";
    await new Promise((r) => chrome.storage.local.set({ priceHistory: hist }, r));
    await window.GOGPlusPriceHistory.record("a", 5, "USD", 12);
    expect((await get()).a[0].b).toBe(12); // a later visit refreshes it
  });
});

describe("price points that don't fit", () => {
  const H = () => window.GOGPlusHistoryCore;
  const e = (d, p) => ({ d: `2026-01-0${d}`, p, c: "ILS" });
  it("lists a point far below the usual price, and one read 100 times too high", () => {
    const odd = H().oddPoints({ low: [e(1, 60), e(2, 2), e(3, 60)], high: [e(1, 55.8), e(2, 5580), e(3, 55.8)] });
    expect(odd.map((o) => [o.slug, o.p])).toEqual([["low", 2], ["high", 5580]]);
  });
  it("leaves a normal sale and a normal price rise alone", () => {
    expect(H().oddPoints({ sale: [e(1, 60), e(2, 15), e(3, 60)], rise: [e(1, 20), e(2, 40), e(3, 40)] })).toEqual([]);
  });
});
