import { describe, it, expect, beforeEach } from "vitest";
import { resetEnv, state } from "./helpers/content-env.js";
import { gamePageHtml } from "./helpers/fixtures.js";

const SLUG = "the_witcher_3";
// Ten days at 40, then 90 days at 20.
const HISTORY = [
  { d: "2026-01-01", l: "2026-01-10", p: 40, c: "USD" },
  { d: "2026-01-11", l: "2026-04-11", p: 20, c: "USD" },
];
const chart = async (history) => {
  await window.GOGPlusStorage.set({ priceHistory: { [SLUG]: history } });
  state.settings.priceHistory = { [SLUG]: history };
  return window.GOGPlusGamePage.renderPriceHistorySection(SLUG);
};
const line = (el) => el.querySelector('path[fill="none"]').getAttribute("d");

beforeEach(() => {
  resetEnv({ path: `/en/game/${SLUG}`, bodyClass: "productcard _prices-in-usd", settings: { targetCurrency: "none", taxEstimator: false } });
  document.body.innerHTML = gamePageHtml();
});

describe("price chart", () => {
  it("places a price by its date and holds it level until the next one", async () => {
    const d = line(await chart(HISTORY));
    // 10 of 100 days: x = 6 + 10% of 308. A level run, then a vertical drop, then level to the end.
    expect(d).toBe("M6.0,10.0 H36.8 V70.0 H314.0");
  });

  it("falls back to even spacing when a stored date isn't a date", async () => {
    const el = await chart([{ ...HISTORY[0], d: "soon" }, HISTORY[1], { d: "2026-05-01", p: 30, c: "USD" }]);
    expect(line(el)).not.toContain("NaN");
    expect(line(el)).toContain("H160.0");
  });

  it("says so when it is shown in another currency than the page", async () => {
    expect((await chart(HISTORY)).textContent).not.toContain("converted from");
    Object.assign(state.settings, { targetCurrency: "EUR", rates: { EUR: 0.5 } });
    const t = (await chart(HISTORY)).textContent;
    expect(t).toContain("Shown in EUR, converted from GOG's price at today's rate.");
    expect(t).toContain("€10.00");
  });

  it("shades each sale period and draws the usual sale price", async () => {
    const el = await chart([
      { d: "2026-01-01", p: 40, c: "USD" }, { d: "2026-02-01", p: 20, c: "USD" }, { d: "2026-02-10", p: 40, c: "USD" },
      { d: "2026-03-01", p: 16, c: "USD" }, { d: "2026-03-05", p: 40, c: "USD" }, { d: "2026-04-01", p: 24, c: "USD" },
    ]);
    expect(el.querySelectorAll(".gog-plus-spark-sale")).toHaveLength(3);
    expect(el.querySelector(".gog-plus-spark-usual")).not.toBeNull();
    expect(el.textContent).toContain("Usual sale price: $20.00, the typical low of the 3 sales you saw.");
  });

  it("draws no usual sale price without a sale", async () => {
    const el = await chart([{ d: "2026-01-01", p: 40, c: "USD" }, { d: "2026-02-01", p: 38, c: "USD" }]);
    expect(el.querySelector(".gog-plus-spark-sale, .gog-plus-spark-usual")).toBeNull();
    expect(el.textContent).not.toContain("Usual sale price");
  });

  it("lists the same prices in a table, newest first", async () => {
    const rows = [...(await chart(HISTORY)).querySelectorAll("tbody tr")].map((r) => r.textContent);
    expect(rows).toEqual(["2026-01-11$20.00", "2026-01-01$40.00"]);
  });
});
