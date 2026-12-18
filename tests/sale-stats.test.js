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
  it("ignores a price that is not a price", () => {
    expect(saleStats([{ p: 40 }, { p: NaN }, { p: 20 }]).runs).toEqual([{ from: 2, to: 2, low: 20 }]);
  });
});
