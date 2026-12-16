import { describe, it, expect } from "vitest";
await import("../extension/lib/deals.js");
await import("../extension/lib/verdict.js");

const { decide } = window.GOGPlusVerdict;
const DAY = 86400000;
const NOW = Date.parse("2026-12-16T12:00:00Z");
const day = (n) => new Date(NOW - n * DAY).toISOString().slice(0, 10);
/** history from [daysAgo, price] pairs */
const H = (...pairs) => pairs.map(([n, p, c = "USD"]) => ({ d: day(n), p, c }));
// 40 → 20 → 40 → 10 → 40 over a year: two sales, lowest 10
const YEAR = H([350, 40], [300, 20], [290, 40], [120, 10], [110, 40], [20, 40]);
const FLAT = [{ d: day(200), p: 40, c: "USD" }, { d: day(100), p: 40, c: "USD" }, { d: day(5), p: 40, c: "USD" }];
const ask = (o) => decide({ currency: "USD", now: NOW, history: YEAR, ...o });

// [name, input, level, reason keys]
const CASES = [
  ["no history", { price: 10, history: [] }, "unknown", ["need"]],
  ["two prices", { price: 10, history: H([200, 40], [5, 10]) }, "unknown", ["need"]],
  ["three prices in ten days", { price: 10, history: H([10, 40], [5, 30], [1, 10]) }, "unknown", ["need"]],
  ["29 days", { price: 10, history: H([29, 40], [5, 30], [0, 10]) }, "unknown", ["need"]],
  ["exactly 30 days", { price: 10, history: H([30, 40], [5, 30], [0, 10]) }, "buy", ["low"]],
  ["history only in another currency", { price: 10, history: H([300, 40, "ILS"], [200, 20, "ILS"], [5, 40, "ILS"]) }, "unknown", ["need"]],
  ["a huge claimed discount does not replace history", { price: 1, base: 100, history: [] }, "unknown", ["need"]],
  ["unknown still reports the 30-day figure", { price: 12, lowest30: 10, history: [] }, "unknown", ["need", "worse30"]],
  ["unknown, ending soon", { price: 12, history: [], offerEndsAt: NOW + DAY }, "unknown", ["need", "ends"]],
  ["at the low", { price: 10 }, "buy", ["low"]],
  ["below every seen price", { price: 8 }, "buy", ["low"]],
  ["4% above the low", { price: 10.4 }, "buy", ["near"]],
  ["5% above the low", { price: 10.5 }, "buy", ["near"]],
  ["at the low and below the 30-day low", { price: 10, base: 40, lowest30: 20 }, "buy", ["low", "better30"]],
  ["at the low, same as the 30-day low", { price: 10, base: 40, lowest30: 10 }, "buy", ["low", "same30"]],
  ["at the low, ending tomorrow", { price: 10, offerEndsAt: NOW + DAY }, "buy", ["low", "ends"]],
  ["at the low, ending next month", { price: 10, offerEndsAt: NOW + 30 * DAY }, "buy", ["low"]],
  ["at the low, offer already over", { price: 10, offerEndsAt: NOW - DAY }, "buy", ["low"]],
  ["at the low but above the 30-day low", { price: 10, base: 40, lowest30: 8 }, "wait", ["worse30", "low"]],
  ["near the low but above the 30-day low", { price: 10.4, base: 40, lowest30: 8 }, "wait", ["worse30", "near"]],
  ["10% above the low", { price: 11, base: 40 }, "fair", ["above", "cheaperOnce"]],
  ["20% above the low, real drop", { price: 12, base: 40, lowest30: 20 }, "fair", ["above", "better30", "cheaperOnce"]],
  ["24% above", { price: 12.4, base: 40 }, "fair", ["above", "cheaperOnce"]],
  ["25% above", { price: 12.5, base: 40 }, "wait", ["above", "cheaperOnce"]],
  ["on sale, but twice cheaper this year", { price: 30, base: 40 }, "wait", ["above", "cheaperTimes"]],
  ["full price", { price: 40 }, "wait", ["above", "cheaperTimes", "usual"]],
  ["full price, dearer than 30 days ago", { price: 40, lowest30: 20 }, "wait", ["worse30", "above", "cheaperTimes"]],
  ["the sales were over a year ago", { price: 40, history: H([900, 40], [800, 10], [790, 40], [5, 40]) }, "wait", ["above", "usual"]],
  ["a price that never moved", { price: 40, history: FLAT }, "fair", ["steady"]],
  ["never moved, yet above the 30-day low", { price: 40, lowest30: 30, history: FLAT }, "wait", ["worse30", "steady"]],
];

describe("verdict", () => {
  it.each(CASES)("%s", (_name, input, level, keys) => {
    const v = ask(input);
    expect(v.level).toBe(level);
    expect(v.reasons.map((r) => r.key)).toEqual(keys);
  });
  it("covers at least 30 situations", () => expect(CASES.length).toBeGreaterThanOrEqual(30));

  it("never says buy above GOG's 30-day low, whatever the history", () => {
    for (let price = 1; price <= 45; price += 0.5) {
      for (const history of [YEAR, FLAT]) expect(ask({ price, history, lowest30: price * 0.9 }).level).not.toBe("buy");
    }
  });
  it("is only as confident as the history is long", () => {
    expect(ask({ price: 10 }).confidence).toBe("high");
    expect(ask({ price: 10, history: H([100, 40], [60, 20], [50, 40], [1, 10]) }).confidence).toBe("medium");
    expect(ask({ price: 10, history: H([40, 40], [20, 20], [1, 10]) }).confidence).toBe("low");
    expect(ask({ price: 10, history: [] }).confidence).toBe(null);
  });
  it("has nothing to say about a free game or a missing price", () => {
    expect(ask({ price: 0 })).toBe(null);
    expect(ask({ price: NaN })).toBe(null);
  });
  it("gives the figures behind a reason", () => {
    expect(ask({ price: 12.5, base: 40 }).reasons).toEqual([{ key: "above", price: 10, n: 25 }, { key: "cheaperOnce", n: 1 }]);
  });
});
