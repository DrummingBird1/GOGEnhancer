import { describe, it, expect } from "vitest";

for (const m of ["defaults", "validate", "history-core", "deals", "purchases", "verdict", "watch-view"]) await import(`../extension/lib/${m}.js`);
const W = window.GOGPlusWatchView;

const NOW = new Date(2026, 11, 16, 12).getTime();
/** A local day `n` days before NOW. */
const day = (n) => window.GOGPlusHistoryCore.dayOf(new Date(2026, 11, 16 - n));
/** Enough history for a verdict: 20 for months, then `price` today. */
const hist = (price, seen = 0) => [
  { d: day(200), p: 20, c: "USD" }, { d: day(150), p: 12, c: "USD" }, { d: day(140), p: 20, c: "USD" }, { d: day(seen), p: price, c: "USD" },
];
const base = (over = {}) => ({ ...W.KEYS, rates: { EUR: 0.5 }, ...over });

describe("which games are watched", () => {
  it("the wishlist, games with an alert and games with an alerted tag, each once, with the reasons", () => {
    const list = W.rows(base({
      wishlistSlugs: ["hades", "celeste"], priceAlerts: { hades: { threshold: 10, currency: "USD" } },
      tags: { fez: ["soon"], other: ["later"] }, tagAlerts: { soon: { threshold: 5, currency: "USD" } },
    }), { now: NOW });
    expect(list.map((r) => [r.slug, r.sources])).toEqual([["hades", ["wishlist", "alert"]], ["celeste", ["wishlist"]], ["fez", ["tag"]]]);
    expect(list[2].target).toEqual({ threshold: 5, currency: "USD", tag: "soon" });
  });
  it("shows the target that was met, whichever tag or alert it belongs to", () => {
    const s = (over) => base({
      tags: { a: ["strict", "loose"] }, tagAlerts: { strict: { threshold: 5, currency: "USD" }, loose: { threshold: 20, currency: "USD" } },
      priceHistory: { a: hist(10) }, ...over,
    });
    for (const over of [{}, { priceAlerts: { a: { threshold: 5, currency: "USD" } } }]) {
      const [r] = W.rows(s(over), { now: NOW });
      expect([r.reached, r.target.tag]).toEqual([true, "loose"]);
    }
  });
  it("leaves out games that are owned, bought or muted; muted ones come back on request", () => {
    const s = base({ wishlistSlugs: ["a", "b", "c", "d"], ownedSlugs: { a: true }, purchaseLog: { b: { date: day(90) } }, watchMuted: { c: day(1) } });
    expect(W.rows(s, { now: NOW }).map((r) => r.slug)).toEqual(["d"]);
    expect(W.rows(s, { now: NOW, muted: true }).map((r) => [r.slug, r.muted])).toEqual([["c", true], ["d", false]]);
  });
  it("uses the title the game page showed, or one made from the address", () => {
    const list = W.rows(base({ wishlistSlugs: ["a_b", "x"], gameFacts: { x: { title: "The X" } } }), { now: NOW });
    expect(list.map((r) => r.title)).toEqual(["A B", "The X"]);
  });
  it("survives damaged data", () => {
    expect(W.rows({ wishlistSlugs: null, priceHistory: { a: "x" }, tags: { a: 3 }, priceAlerts: { a: {} } }, { now: NOW })).toHaveLength(1);
  });
});

describe("the three lists", () => {
  const run = (over) => { const s = base(over); return W.sections(W.rows(s, { now: NOW }), s, NOW); };

  it("Good now: only where the verdict is 'buy', the lowest seen first", () => {
    const { good } = run({ wishlistSlugs: ["low", "near", "dear"], priceHistory: { near: hist(12.5), low: hist(11), dear: hist(19) } });
    expect(good.map((r) => [r.slug, r.atLow])).toEqual([["low", true], ["near", false]]);
  });
  it("a price last seen more than a week ago is not 'now', for the verdict or for an alert", () => {
    const s = (seen) => ({ wishlistSlugs: ["a"], priceAlerts: { a: { threshold: 15, currency: "USD" } }, priceHistory: { a: hist(11, seen) } });
    expect(run(s(7)).good).toHaveLength(1);
    expect(run(s(7)).alerts).toHaveLength(1);
    expect(run(s(8)).good).toHaveLength(0);
    expect(run(s(8)).alerts).toHaveLength(0);
  });
  it("a day in the future (a changed clock) is not 'now' either", () => {
    expect(run({ wishlistSlugs: ["a"], priceHistory: { a: hist(11, -3) } }).good).toHaveLength(0);
  });
  it("Alerts compares in the alert's currency, and skips what it can't convert", () => {
    const over = (currency) => ({ priceAlerts: { a: { threshold: 6, currency } }, priceHistory: { a: hist(11) } });
    expect(run(over("EUR")).alerts.map((r) => r.slug)).toEqual(["a"]); // 11 USD = 5.5 EUR
    expect(run(over("USD")).alerts).toEqual([]);
    expect(run(over("XXX")).alerts).toEqual([]);
  });
  it("Ending soon: offers and refund windows within a week, the nearest first", () => {
    const { ending } = run({
      wishlistSlugs: ["soon", "later", "gone"],
      gameFacts: { soon: { pe: new Date(NOW + 3 * 864e5).toISOString() }, later: { pe: new Date(NOW + 20 * 864e5).toISOString() }, gone: { pe: new Date(NOW - 864e5).toISOString() } },
      purchaseLog: { bought: { date: day(28) }, old: { date: day(40) } },
    });
    expect(ending.map((e) => [e.slug, e.kind])).toEqual([["bought", "refund"], ["soon", "offer"]]);
  });
  it("handles 500 games with a full history quickly", () => {
    const slugs = Array.from({ length: 500 }, (_, i) => `game_${i}`);
    const long = Array.from({ length: 100 }, (_, i) => ({ d: day(300 - i * 3), p: 10 + (i % 7), c: "USD" }));
    const s = base({ wishlistSlugs: slugs, priceHistory: Object.fromEntries(slugs.map((x) => [x, long])) });
    const t = performance.now();
    expect(W.rows(s, { now: NOW })).toHaveLength(500);
    expect(performance.now() - t).toBeLessThan(1000); // the real limit is measured in the browser
  });
});
