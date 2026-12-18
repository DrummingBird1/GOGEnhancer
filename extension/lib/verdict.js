/**
 * GOG+ verdict — "buy, fair price or wait?" for one game, with its reasons.
 *
 * Pure arithmetic over three things: the price on the page, GOG's own "lowest
 * price of the last 30 days", and the prices this browser has seen. No model
 * and no guess: with fewer than 3 prices or less than 30 days of history the
 * answer is "unknown", whatever the discount claims.
 *
 * Everything is in ONE currency, the page's: history in another currency is
 * left out, because an exchange rate that moved would look like a price change.
 */
// @ts-check

(() => {
  "use strict";

  const DAY_MS = 24 * 60 * 60 * 1000;
  const MIN_PRICES = 3;
  const MIN_DAYS = 30;
  /** Up to this far above the lowest seen price still counts as "at the low". */
  const NEAR_PCT = 5;
  /** From here on, waiting has paid off before by a margin worth mentioning. */
  const FAR_PCT = 25;

  /**
   * @typedef {{ key: string, price?: number, n?: number, date?: string, ms?: number }} Reason
   * @typedef {{
   *   level: "buy" | "fair" | "wait" | "unknown",
   *   confidence: "low" | "medium" | "high" | null,
   *   reasons: Reason[], prices: number, days: number,
   * }} Verdict
   */

  /** @param {string} day */
  const ms = (day) => Date.parse(`${day}T00:00:00Z`);

  /**
   * @param {{
   *   price: number, currency: string,
   *   history: Array<{ d: string, l?: string, p: number, c: string, b?: number }>,
   *   base?: number | null, lowest30?: number | null, offerEndsAt?: number | null, now?: number,
   * }} input
   * @returns {Verdict | null} null when there is no price to judge
   */
  function decide({ price, currency, history, base, lowest30, offerEndsAt, now = Date.now() }) {
    if (!(price > 0)) return null;
    const Deals = /** @type {any} */ (globalThis).GOGPlusDeals;
    const seen = (history || []).filter((e) => e && e.c === currency && e.p > 0 && Number.isFinite(ms(e.d)));
    const days = seen.length
      ? Math.round((Math.max(...seen.map((e) => ms(e.l || e.d) || ms(e.d))) - Math.min(...seen.map((e) => ms(e.d)))) / DAY_MS)
      : 0;

    const vs30 = Deals.realDiscount({ base: base && base >= price ? base : price, final: price, lowest30 })?.vs30;
    /** @type {Reason | null} */
    const thirty =
      vs30 === "better" ? { key: "better30", price: /** @type {number} */ (lowest30) }
      // Only next to a discount: at full price, "the same as last month" says nothing.
      : vs30 === "same" && base && base > price ? { key: "same30", price: /** @type {number} */ (lowest30) }
      : vs30 === "worse" ? { key: "worse30", price: /** @type {number} */ (lowest30) }
      : null;
    const left = offerEndsAt ? offerEndsAt - now : 0;
    /** @type {Reason | null} */
    const ends = left > 0 && left < 3 * DAY_MS ? { key: "ends", ms: left } : null;

    /** @param {Verdict["level"]} level @param {Array<Reason | null>} reasons @returns {Verdict} */
    const answer = (level, reasons) => ({
      level,
      confidence:
        level === "unknown" ? null
        : seen.length >= 6 && days >= 180 ? "high"
        : seen.length >= 4 && days >= 90 ? "medium"
        : "low",
      reasons: /** @type {Reason[]} */ (reasons.filter(Boolean)).slice(0, 3),
      prices: seen.length,
      days,
    });

    if (seen.length < MIN_PRICES || days < MIN_DAYS) return answer("unknown", [{ key: "need" }, thirty, ends]);

    const pos = Deals.trackedPosition(price, seen, currency);
    if (pos.high === pos.low) {
      return answer(vs30 === "worse" ? "wait" : "fair", [thirty, { key: "steady", date: seen[0].d }, ends]);
    }
    const cheaper = Deals.saleStats(seen).episodes.filter(
      (/** @type {{ start: string, minPrice: number }} */ e) => e.minPrice < price * 0.95 && now - ms(e.start) <= 365 * DAY_MS
    ).length;
    /** @type {Reason} */
    const place =
      pos.atLow ? { key: "low", price: pos.low }
      : { key: pos.pctAboveLow <= NEAR_PCT ? "near" : "above", price: pos.low, n: Math.max(1, Math.round(pos.pctAboveLow)) };
    /** @type {Reason | null} */
    const times = cheaper ? { key: cheaper === 1 ? "cheaperOnce" : "cheaperTimes", n: cheaper } : null;
    const usual = !(base && base > price) && price >= pos.high * 0.98;

    // Dearer than GOG's own 30-day low is never a reason to hurry.
    if (vs30 === "worse") return answer("wait", [thirty, place, times]);
    if (pos.pctAboveLow <= NEAR_PCT) return answer("buy", [place, thirty, ends]);
    if (usual || pos.pctAboveLow >= FAR_PCT) return answer("wait", [place, times, usual ? { key: "usual" } : ends]);
    return answer("fair", [place, thirty, times || ends]);
  }

  const api = { decide, MIN_PRICES, MIN_DAYS };
  if (typeof window !== "undefined") /** @type {any} */ (window).GOGPlusVerdict = api;
  if (typeof self !== "undefined") /** @type {any} */ (self).GOGPlusVerdict = api;
})();
