import { describe, it, expect } from "vitest";

await import("../extension/lib/watch-tools.js");
const T = window.GOGPlusWatchTools;
const row = (o) => ({ slug: "a", title: "A", price: null, currency: null, base: null, lowest: null, reached: false, muted: false, sources: ["wishlist"], ...o });

describe("watch tools", () => {
  it("adds up what the games cost now and at the lowest you saw, per currency only", () => {
    const rows = [
      row({ slug: "a", price: 10, currency: "USD", lowest: 6 }),
      row({ slug: "b", price: 20.005, currency: "USD", lowest: 25 }), // a lowest above today counts as today
      row({ slug: "c", price: 30, currency: "EUR", lowest: 15 }),
      row({ slug: "d" }), // no price
      row({ slug: "e", price: 99, currency: "USD", muted: true }),
    ];
    expect(T.totals(rows)).toEqual([
      { currency: "USD", count: 2, now: 30.01, low: 26.01 },
      { currency: "EUR", count: 1, now: 30, low: 15 },
    ]);
  });

  it("orders by best deal: furthest under the list price, then nearest the lowest, unknown prices last", () => {
    const rows = [
      row({ slug: "x", title: "X" }),
      row({ slug: "half", title: "Half", price: 10, base: 20, lowest: 10, currency: "USD" }),
      row({ slug: "full", title: "Full", price: 20, base: 20, lowest: 10, currency: "USD" }),
      row({ slug: "third", title: "Third", price: 20, base: 30, lowest: 20, currency: "USD" }),
    ];
    expect(T.sortRows(rows, "deal").map((r) => r.slug)).toEqual(["half", "third", "full", "x"]);
    expect(T.sortRows(rows, "price").map((r) => r.slug)).toEqual(["half", "full", "third", "x"]);
    expect(T.sortRows(rows, "name").map((r) => r.slug)).toEqual(["full", "half", "third", "x"]);
  });

  it("puts a target a percentage under each game's own price, in its own currency", () => {
    const rows = [row({ slug: "a", price: 19.99, currency: "EUR" }), row({ slug: "b" }), row({ slug: "c", price: 0.01, currency: "USD" })];
    expect(T.percentTargets(rows, 25)).toEqual([{ slug: "a", threshold: 14.99, currency: "EUR" }, { slug: "c", threshold: 0.01, currency: "USD" }]);
    expect(T.percentTargets(rows, 0)).toEqual([]);
    expect(T.percentTargets(rows, 96)).toEqual([]);
  });

  it("writes a watch list that reads back the same", () => {
    const text = T.toJson({ hades: { threshold: 9.5, currency: "USD", createdAt: 1 } }, { fez: "2026-01-02" }, 0);
    expect(T.parse(text)).toEqual({ ok: true, targets: { hades: { threshold: 9.5, currency: "USD" } }, muted: { fez: "2026-01-02" }, skipped: 0 });
  });

  it("refuses what is not a watch list and skips bad entries", () => {
    expect(T.parse("nope").ok).toBe(false);
    expect(T.parse(JSON.stringify({ format: "other", targets: {} })).ok).toBe(false);
    expect(T.parse(JSON.stringify({ format: "gog-enhancer-watchlist", version: 2, targets: {} }))).toEqual({ ok: false, error: "This watch list comes from a newer version of the extension." });
    const got = T.parse(JSON.stringify({
      format: "gog-enhancer-watchlist", version: 1,
      targets: { ok_game: { threshold: "5", currency: "PLN" }, "../x": { threshold: 1, currency: "USD" }, neg: { threshold: -1, currency: "USD" }, cur: { threshold: 1, currency: "usd" } },
      muted: { m: "yesterday", n: "2026-01-01" },
    }));
    expect(got).toEqual({ ok: true, targets: { ok_game: { threshold: 5, currency: "PLN" } }, muted: { n: "2026-01-01" }, skipped: 4 });
  });

  it("writes CSV a spreadsheet will not run", () => {
    const csv = T.toCsv([row({ slug: "a", title: '=HYPERLINK("x")', price: 5, currency: "USD", lowest: 4 })], { a: { threshold: 3, currency: "USD" } });
    expect(csv.split("\r\n")[1]).toBe(`"'=HYPERLINK(""x"")",a,5.00,USD,4.00,3.00,USD,wishlist`);
  });
});
