/**
 * GOG+ price-history core — the pure rules for one game's recorded prices, and
 * the single queued writer the service worker uses.
 *
 * Why one writer: every gog.com tab used to read the whole `priceHistory`
 * object, change it and write it back. Two tabs doing that at the same time
 * lost one of the two updates. Content scripts now send `price-observed` and
 * only the worker writes, one observation after the other.
 *
 * An entry is `{ d, p, c, b?, l? }`: `d` the local day this price was FIRST
 * seen, `l` the day it was last seen again, `b` the list price when discounted.
 */
// @ts-check

(() => {
  "use strict";

  /** @typedef {{ d: string, p: number, c: string, b?: number, l?: string }} Entry */

  // Total-size safety net across ALL games, next to the per-game cap. 4 MB
  // of the usual 10 leaves headroom for tags, notes and the other keys in storage.local;
  // Chrome before 114 allows 5 in all, so there it is 2.
  const QUOTA = /** @type {any} */ (globalThis).chrome?.storage?.local?.QUOTA_BYTES;
  const TOTAL_BUDGET_BYTES = QUOTA > 0 && QUOTA < 10e6 ? Math.floor(QUOTA * 0.4) : 4 * 1024 * 1024;

  /** How old a price may be and still be announced as "now". */
  const ALERT_MAX_DAYS = 1;
  /** The same for the weekly digest. */
  const DIGEST_MAX_DAYS = 7;
  /** Prices taken from one wishlist page. */
  const MAX_BATCH = 500;

  const limits = () => /** @type {any} */ (globalThis).GOGPlusValidate?.HISTORY_LIMITS || { min: 10, max: 500, default: 100 };
  /** @param {unknown} n */
  function clampMax(n) {
    const { min, max, default: def } = limits();
    return typeof n === "number" && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : def;
  }

  /** The LOCAL calendar day, like the streak and the monthly goals. @param {Date} date */
  function dayOf(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  /**
   * Was this price seen within the last `maxDays` calendar days? With the
   * default (today or yesterday) it is never more than 48 hours old. A day in
   * the future (a changed clock, a hand-edited backup) is not fresh.
   * @param {Entry | null | undefined} entry @param {Date} now @param {number} [maxDays]
   */
  function isFresh(entry, now, maxDays = ALERT_MAX_DAYS) {
    const seen = entry?.l || entry?.d;
    if (!seen) return false;
    const oldest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - maxDays);
    return seen >= dayOf(oldest) && seen <= dayOf(now);
  }

  /**
   * One price in another currency through the USD rate map, or null when there
   * is no rate for it.
   * @param {number} price @param {string} from @param {string} to @param {Record<string, number>} [rates]
   * @returns {number | null}
   */
  function convert(price, from, to, rates) {
    if (from === to) return price;
    const f = from === "USD" ? 1 : rates?.[from];
    const t = to === "USD" ? 1 : rates?.[to];
    return f && t && f > 0 && t > 0 ? (price / f) * t : null;
  }

  /**
   * The entries in the currency of the latest one: the only ones its number
   * can be compared with directly.
   * @param {Entry[] | null | undefined} entries @returns {Entry[]}
   */
  function comparable(entries) {
    if (!Array.isArray(entries) || !entries.length) return [];
    const cur = entries[entries.length - 1].c;
    return entries.filter((e) => e.c === cur);
  }

  /**
   * The lowest recorded price, in `currency` (default: the latest entry's).
   * Entries that cannot be converted are left out, never compared as they are.
   * @param {Entry[]} entries @param {string} [currency] @param {Record<string, number>} [rates]
   * @returns {{ price: number, date: string, currency: string } | null}
   */
  function lowest(entries, currency, rates) {
    if (!entries?.length) return null;
    const cur = currency || entries[entries.length - 1].c;
    /** @type {{ price: number, date: string, currency: string } | null} */
    let low = null;
    for (const e of entries) {
      const price = convert(e.p, e.c, cur, rates);
      if (price !== null && (!low || price < low.price)) low = { price, date: e.d, currency: cur };
    }
    return low;
  }

  /**
   * Evicts whole games (never single entries), least recently updated first,
   * until the object fits the budget. A game recorded today sorts last. Games
   * in `keep` (watched, or with a note) go only when nothing else is left.
   * @param {Record<string, Entry[]>} history changed in place
   * @param {Set<string>} [keep]
   */
  function evictLeastRecentlyUpdated(history, keep = new Set()) {
    let size = JSON.stringify(history).length;
    if (size <= TOTAL_BUDGET_BYTES) return;
    const seen = (/** @type {string} */ slug) => {
      const e = history[slug][history[slug].length - 1];
      return e?.l || e?.d || "";
    };
    for (const slug of Object.keys(history).sort((a, b) => Number(keep.has(a)) - Number(keep.has(b)) || seen(a).localeCompare(seen(b)))) {
      if (size <= TOTAL_BUDGET_BYTES) break;
      size -= JSON.stringify(history[slug]).length;
      delete history[slug];
    }
  }

  /**
   * Adds one observation to the history.
   * @param {Record<string, Entry[]>} history changed in place
   * @param {{ slug: string, price: number, currency: string, base?: number }} obs
   * @param {{ today: string, max: number }} opts
   * @returns {boolean} whether anything changed
   */
  function apply(history, obs, { today, max }) {
    const list = typeof obs.base === "number" && obs.base > obs.price ? obs.base : undefined;
    const entries = history[obs.slug] || (history[obs.slug] = []);
    const last = entries[entries.length - 1];
    if (last && last.p === obs.price && last.c === obs.currency) {
      // The same price again: only the last-seen day moves. `d` stays the day of
      // the event, or every revisit would look like a new drop to the digest.
      const seenToday = (last.l || last.d) === today;
      if (seenToday && (list === undefined || last.b !== undefined)) return false;
      if (!seenToday) last.l = today;
      if (list !== undefined) last.b = list;
    } else {
      entries.push({ d: today, p: obs.price, c: obs.currency, ...(list !== undefined ? { b: list } : {}) });
    }
    if (entries.length > max) entries.splice(0, entries.length - max);
    return true;
  }

  /** @param {any} o */
  function isObservation(o) {
    const V = /** @type {any} */ (globalThis).GOGPlusValidate;
    return !!o && V.isSlug(o.slug) && V.isCurrency(o.currency) && typeof o.price === "number" && Number.isFinite(o.price) && o.price > 0;
  }

  /** Games the user follows or wrote about. @param {{ get: (d: any) => Promise<any> }} Storage @returns {Promise<Set<string>>} */
  async function worthKeeping(Storage) {
    const s = await Storage.get({ wishlistSlugs: [], priceAlerts: {}, tagAlerts: {}, tags: {}, notes: {} });
    const tagged = Object.keys(s.tags || {}).filter((slug) => Array.isArray(s.tags[slug]) && s.tags[slug].some((/** @type {string} */ t) => s.tagAlerts?.[t]));
    return new Set([...(s.wishlistSlugs || []), ...Object.keys(s.priceAlerts || {}), ...tagged, ...Object.keys(s.notes || {})]);
  }

  /**
   * Price points that look like another game's price: far below the points just
   * before and after them, and a small fraction of the game's usual price. A
   * deep one-off sale looks the same, so this only suggests; the user decides.
   * @param {Record<string, Entry[]>} history
   * @returns {Array<{ slug: string, d: string, p: number, c: string, usual: number }>}
   */
  function oddPoints(history) {
    const out = [];
    for (const [slug, list] of Object.entries(history || {})) {
      if (!Array.isArray(list)) continue;
      /** @type {Record<string, Entry[]>} */
      const byCurrency = {};
      for (const e of list) (byCurrency[e.c] ||= []).push(e);
      for (const entries of Object.values(byCurrency)) {
        if (entries.length < 3) continue;
        const sorted = entries.map((e) => e.p).sort((a, b) => a - b);
        const usual = sorted[Math.floor(sorted.length / 2)];
        entries.forEach((e, i) => {
          const around = [entries[i - 1], entries[i + 1]].filter(Boolean);
          // Far below the usual price, or far above it: a price read 100 times too
          // high (a decimal comma taken for a thousands mark, before 5.0) is one.
          const low = e.p < usual * 0.15 && around.every((n) => n.p > e.p * 3);
          const high = e.p > usual * 20 && around.every((n) => n.p * 3 < e.p);
          if (low || high) out.push({ slug, d: e.d, p: e.p, c: e.c, usual });
        });
      }
    }
    return out;
  }

  /**
   * A queued writer: each observation reads what the previous one wrote.
   * @param {{ get: (d: any) => Promise<any>, set: (v: any) => Promise<any> }} Storage
   * @returns {((obs: any) => Promise<boolean>) & { remove: (points: any) => Promise<boolean> }} takes one observation
   *   or a list of them (written together); false when nothing in it was usable. `remove` deletes the
   *   `[slug, d, p, c]` points it is given, in the same queue.
   */
  function createWriter(Storage) {
    /** @type {Promise<any>} */
    let queue = Promise.resolve();
    /** @param {() => Promise<boolean>} work */
    const enqueue = (work) => {
      const safe = queue.then(work).catch((/** @type {any} */ err) => {
        console.error("[GOG+] price history write failed:", err);
        return false;
      });
      queue = safe;
      return safe;
    };
    const write = (/** @type {any} */ obs) => {
      const list = (Array.isArray(obs) ? obs.slice(0, MAX_BATCH) : [obs]).filter(isObservation);
      if (!list.length) return Promise.resolve(false);
      return enqueue(async () => {
        const { priceHistory, historyMaxEntries } = await Storage.get({ priceHistory: {}, historyMaxEntries: limits().default });
        const history = priceHistory || {};
        const opts = { today: dayOf(new Date()), max: clampMax(historyMaxEntries) };
        let changed = false;
        for (const o of list) changed = apply(history, o, opts) || changed;
        if (changed) {
          if (JSON.stringify(history).length > TOTAL_BUDGET_BYTES) evictLeastRecentlyUpdated(history, await worthKeeping(Storage));
          await Storage.set({ priceHistory: history });
        }
        return true;
      });
    };
    const remove = (/** @type {any} */ points) => {
      const gone = new Set((Array.isArray(points) ? points : []).map((p) => JSON.stringify(p)));
      return enqueue(async () => {
        const { priceHistory } = await Storage.get({ priceHistory: {} });
        for (const slug of Object.keys(priceHistory)) {
          priceHistory[slug] = priceHistory[slug].filter((/** @type {Entry} */ e) => !gone.has(JSON.stringify([slug, e.d, e.p, e.c])));
          if (!priceHistory[slug].length) delete priceHistory[slug];
        }
        await Storage.set({ priceHistory });
        return true;
      });
    };
    // Forget whole games ("all" = everything), in the same queue as the writes,
    // so a batch being written cannot bring a cleared history back.
    const forget = (/** @type {string[] | "all"} */ slugs) =>
      enqueue(async () => {
        if (slugs === "all") {
          await Storage.set({ priceHistory: {} });
          return true;
        }
        if (!Array.isArray(slugs)) return false;
        const { priceHistory } = await Storage.get({ priceHistory: {} });
        for (const slug of slugs) if (typeof slug === "string") delete priceHistory[slug];
        await Storage.set({ priceHistory });
        return true;
      });
    return Object.assign(write, { remove, forget });
  }

  /** Longest a price may stay down and still be a sale; past it, it is the game's new price. */
  const SALE_MAX_DAYS = 60;
  /** @param {unknown} d @returns {number | null} */
  const dayNumber = (d) => {
    const t = typeof d === "string" ? Date.parse(`${d}T00:00:00Z`) : NaN;
    return Number.isFinite(t) ? Math.round(t / 864e5) : null;
  };

  /**
   * The sales in one game's history (one currency): runs of prices at least 15%
   * under the price just before them, and the usual sale price, the median of each
   * run's lowest price. A price that stays down for more than SALE_MAX_DAYS is the
   * game's new price, not a sale, and a price rise is not a sale of the old price.
   * Only prices the user saw count, so it says "you saw".
   * @param {Array<{ p: number, d?: string, l?: string }>} entries oldest first
   * @returns {{ regular: number, runs: Array<{ from: number, to: number, low: number }>, usual: number | null }}
   */
  function saleStats(entries) {
    const ps = entries.map((e) => e.p).filter((p) => Number.isFinite(p) && p > 0);
    const regular = ps.length ? Math.max(...ps) : 0;
    /** @type {Array<{ from: number, to: number, low: number }>} */
    const runs = [];
    /** @type {{ from: number, to: number, low: number } | null} */
    let run = null;
    /** The price the current stretch is measured against: the last one that wasn't a sale. */
    let level = 0;
    /** @type {number | null} */
    let runStart = null;
    entries.forEach((e, i) => {
      if (!(Number.isFinite(e.p) && e.p > 0)) return;
      if (!level || e.p > level * 0.85) {
        run = null;
        level = e.p;
        return;
      }
      if (!run) runStart = dayNumber(e.d);
      const seen = dayNumber(e.l || e.d);
      if (runStart !== null && seen !== null && seen - runStart > SALE_MAX_DAYS) {
        // Down for too long to be a sale: the game simply costs less now.
        if (run) runs.pop();
        run = null;
        level = e.p;
        return;
      }
      if (run) {
        run.to = i;
        run.low = Math.min(run.low, e.p);
      } else runs.push((run = { from: i, to: i, low: e.p }));
    });
    const lows = runs.map((r) => r.low).sort((a, b) => a - b);
    const mid = lows.length >> 1;
    const usual = !lows.length ? null : lows.length % 2 ? lows[mid] : Math.round(((lows[mid - 1] + lows[mid]) / 2) * 100) / 100;
    return { regular, runs, usual };
  }

  const api = {
    saleStats,
    TOTAL_BUDGET_BYTES, ALERT_MAX_DAYS, DIGEST_MAX_DAYS, clampMax, dayOf, isFresh, convert, comparable, lowest,
    evictLeastRecentlyUpdated, oddPoints, apply, createWriter,
  };
  if (typeof window !== "undefined") /** @type {any} */ (window).GOGPlusHistoryCore = api;
  if (typeof self !== "undefined") /** @type {any} */ (self).GOGPlusHistoryCore = api;
})();
