import { describe, it, expect } from "vitest";

await import("../extension/lib/history-core.js");
const { saleStats } = window.GOGPlusHistoryCore;
const h = (...ps) => ps.map((p, i) => ({ d: `2026-01-${String(i + 1).padStart(2, "0")}`, p }));

describe("saleStats", () => {
  it("finds runs at least 15% under the highest price", () => {
    const s = saleStats(h(40, 30, 28, 40, 35, 20, 40));
    expect(s.regular).toBe(40);
    expect(s.runs).toEqual([{ from: 1, to: 2, low: 28 }, { from: 5, to: 5, low: 20 }]);
    expect(s.usual).toBe(24); // the median of 28 and 20
  });
  it("takes the middle low of an odd number of sales", () => {
    expect(saleStats(h(40, 10, 40, 30, 40, 25)).usual).toBe(25);
  });
  it("has no sale and no usual price for a steady price", () => {
    expect(saleStats(h(40, 38, 40))).toEqual({ regular: 40, runs: [], usual: null });
    expect(saleStats([])).toEqual({ regular: 0, runs: [], usual: null });
  });
  it("measures a sale against the price before it, so a price rise is not a sale", () => {
    expect(saleStats(h(19.99, 19.99, 9.99, 19.99, 29.99, 29.99)).runs).toEqual([{ from: 2, to: 2, low: 9.99 }]);
  });
  it("calls a cut that lasts more than two months a new price, and finds the sales under it", () => {
    const at = (d, p, l) => ({ d, p, ...(l ? { l } : {}) });
    const cut = [at("2026-01-01", 39.99), at("2026-02-01", 19.99), at("2026-03-01", 19.99), at("2026-04-15", 19.99), at("2026-05-01", 9.99), at("2026-05-10", 19.99)];
    const s = saleStats(cut);
    expect(s.runs).toEqual([{ from: 4, to: 4, low: 9.99 }]);
    expect(s.usual).toBe(9.99);
    // Seen down again and again on one entry: its last-seen day counts too.
    expect(saleStats([at("2026-01-01", 40), at("2026-01-02", 20, "2026-06-01")]).runs).toEqual([]);
    // A sale still running, and short, is a sale.
    expect(saleStats([at("2026-01-01", 40), at("2026-01-02", 20, "2026-01-12")]).runs).toEqual([{ from: 1, to: 1, low: 20 }]);
  });
  it("ignores a price that is not a price", () => {
    expect(saleStats([{ p: 40 }, { p: NaN }, { p: 20 }]).runs).toEqual([{ from: 2, to: 2, low: 20 }]);
  });
});
