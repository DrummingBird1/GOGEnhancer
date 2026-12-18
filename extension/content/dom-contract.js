/**
 * GOG+ page contract — what each kind of gog.com page must offer for the
 * extension to work, so that a site change is noticed and said out loud.
 *
 * A selector that finds nothing doesn't throw: after a redesign a feature just
 * goes quiet. Here the page contradicts itself — its structured data names a
 * price but none can be read off the page, it links to games but has no game
 * tiles — and that is
 * what counts as broken. Anything a page may simply not have (a discount, an
 * end date, languages) is optional and never reported.
 *
 * One odd page proves little, so a problem is reported only after it was seen
 * on two different pages with no healthy page in between. It goes to the local
 * failure log, which the popup shows; nothing is sent anywhere.
 */
// @ts-check

(() => {
  "use strict";

  const KEY = "contractMisses";
  /** Pages needed before a problem is believed. */
  const NEEDED = 2;

  /**
   * @typedef {{ id: string, feature: string, message: string, ok: boolean }} Check
   */

  /**
   * The required parts of the current page that could be judged. A page whose
   * state can't be told (free, coming soon, an empty list) gives no checks.
   * @returns {Check[]}
   */
  function inspect() {
    const Dom = window.GOGPlusGogDom;
    const type = Dom.pageType();
    if (type === "game") {
      const offer = Dom.offerPrice();
      if (!offer || offer.value === 0) return [];
      return [{ id: "game-price", feature: "game price", message: "the price shown on the page could not be read", ok: Dom.shownPrice() !== null }];
    }
    if (type === "store") {
      if (Dom.gameLinkCount() < 5) return [];
      return [{ id: "catalog-tiles", feature: "catalog tools", message: "the game tiles of the catalog were not recognised", ok: Dom.catalogTiles().length > 0 }];
    }
    if (type === "wishlist") {
      if (Dom.gameLinkCount() < 1) return [];
      return [{ id: "wishlist-rows", feature: "wishlist tools", message: "the games of the wishlist were not recognised", ok: Dom.wishlistRows().length > 0 }];
    }
    return [];
  }

  /**
   * Folds one page's checks into what is remembered.
   * @param {Record<string, string[]>} misses check id → pages where it failed since it last worked
   * @param {Check[]} checks @param {string} page
   * @returns {{ misses: Record<string, string[]>, broken: Check[], changed: boolean }}
   */
  function fold(misses, checks, page) {
    const next = { ...misses };
    /** @type {Check[]} */
    const broken = [];
    let changed = false;
    for (const c of checks) {
      const seen = Array.isArray(next[c.id]) ? next[c.id] : [];
      if (c.ok) {
        if (seen.length) {
          delete next[c.id];
          changed = true;
        }
        continue;
      }
      if (seen.length < NEEDED && !seen.includes(page)) {
        next[c.id] = [...seen, page];
        changed = true;
      }
      if ((next[c.id] || []).length >= NEEDED) broken.push(c);
    }
    return { misses: next, broken, changed };
  }

  /** Judges the page as it is now. @returns {Promise<Check[]>} what is believed broken */
  async function run() {
    const checks = inspect();
    if (!checks.length) return [];
    const S = window.GOGPlusStorage;
    const { [KEY]: saved = {} } = await S.get({ [KEY]: {} });
    const r = fold(saved, checks, location.pathname);
    if (r.changed) await S.set({ [KEY]: r.misses });
    for (const c of r.broken) await window.GOGPlusFailureLog?.persist(c.feature, c.message, window.GOGPlusGogDom.pageType());
    return r.broken;
  }

  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;
  let judged = "";
  /**
   * Called on every page pass; judges each address once, when the page has been
   * quiet for a while (the store builds itself in steps).
   * @param {number} [wait]
   */
  function schedule(wait = 4000) {
    if (judged === location.pathname) return;
    if (timer) clearTimeout(timer);
    const path = location.pathname;
    timer = setTimeout(() => {
      timer = null;
      if (path !== location.pathname) return;
      judged = path;
      run().catch(() => {});
    }, wait);
  }

  window.GOGPlusDomContract = { KEY, NEEDED, inspect, fold, run, schedule };
})();
