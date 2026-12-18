/**
 * GOG+ price history, as the page sees it.
 *
 * Reading happens here; writing does not. `record()` reports an observation to
 * the service worker, the only writer (see lib/history-core.js for why).
 *
 * Exposes:
 *   await window.GOGPlusPriceHistory.record(slug, price, currency, base?)
 *   await window.GOGPlusPriceHistory.get(slug) → [{ d, p, c, b?, l? }, …]
 *   await window.GOGPlusPriceHistory.lowest(slug, currency?, rates?) → { price, date, currency } | null
 *   await window.GOGPlusPriceHistory.stats(slug)
 */
// @ts-check

(() => {
  "use strict";

  const Core = window.GOGPlusHistoryCore;

  /**
   * @param {string} slug
   * @param {number} price what is being asked now
   * @param {string} currency
   * @param {number} [base] the struck-through list price, when the page showed
   *   one — it is what lets the deal analysis tell a sale from a permanent price.
   * @returns {Promise<void>} resolves once the worker has written it
   */
  function record(slug, price, currency, base) {
    if (!slug || typeof price !== "number" || !(price > 0)) return Promise.resolve();
    return new Promise((done) => {
      try {
        const msg = { type: "price-observed", slug, price, currency, ...(typeof base === "number" ? { base } : {}) };
        chrome.runtime.sendMessage(msg, () => {
          void chrome.runtime.lastError; // the worker may be gone after an update; the next visit records it
          done();
        });
      } catch (_) {
        done(); // the extension was reloaded while this tab stayed open
      }
    });
  }

  async function get(slug) {
    const { priceHistory = {} } = await window.GOGPlusStorage.get({ priceHistory: {} });
    return priceHistory[slug] || [];
  }

  /** @param {string} slug @param {string} [currency] @param {Record<string, number>} [rates] */
  async function lowest(slug, currency, rates) {
    return Core.lowest(await get(slug), currency, rates);
  }

  /** Figures over the entries in the latest entry's currency. @param {string} slug */
  async function stats(slug) {
    const all = await get(slug);
    const entries = Core.comparable(all);
    if (!entries.length) return null;
    let min = entries[0];
    let max = entries[0];
    let sum = 0;
    for (const e of entries) {
      if (e.p < min.p) min = e;
      if (e.p > max.p) max = e;
      sum += e.p;
    }
    return {
      count: all.length,
      min: { price: min.p, date: min.d },
      max: { price: max.p, date: max.d },
      avg: sum / entries.length,
      first: all[0],
      latest: entries[entries.length - 1],
      currency: entries[entries.length - 1].c,
    };
  }

  window.GOGPlusPriceHistory = { record, get, lowest, stats };
})();
