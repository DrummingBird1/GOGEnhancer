/**
 * GOG+ watch view — the games being watched, and what to say about them now.
 *
 * A game is watched when it is on the wishlist, has a price alert, or carries a
 * tag with an alert. Owned and muted games are left out. Everything comes from
 * prices already recorded on pages the user opened, so every row says how old
 * its price is, and a price older than a week never counts as "now".
 *
 * Pure: storage values in, rows out. Used by the popup and the dashboard.
 */
// @ts-check

(() => {
  "use strict";

  const DAY_MS = 24 * 60 * 60 * 1000;
  const SOON_MS = 7 * DAY_MS;
  const REFUND_MS = 30 * DAY_MS;
  const G = /** @type {any} */ (globalThis);

  /** The storage keys the view reads, with their defaults. */
  const KEYS = {
    wishlistSlugs: [], priceAlerts: {}, tagAlerts: {}, tags: {}, priceHistory: {}, gameFacts: {},
    ownedSlugs: {}, purchaseLog: {}, watchMuted: {}, rates: {},
  };

  /**
   * @typedef {{
   *   slug: string, title: string, sources: Array<"wishlist" | "alert" | "tag">, tags: string[],
   *   price: number | null, currency: string | null, base: number | null, age: number | null,
   *   lowest: number | null, target: { threshold: number, currency: string, tag?: string } | null,
   *   reached: boolean, endsAt: number | null, level: string | null, atLow: boolean, muted: boolean,
   * }} Row
   */

  /** @param {string} slug @param {any} [facts] */
  const titleOf = (slug, facts) =>
    facts?.title || slug.split("_").filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

  /** Whole calendar days between a "YYYY-MM-DD" day and now. @param {string} day @param {number} now */
  function ageInDays(day, now) {
    const then = Date.parse(`${day}T00:00:00Z`);
    const today = Date.parse(`${G.GOGPlusHistoryCore.dayOf(new Date(now))}T00:00:00Z`);
    return Number.isFinite(then) ? Math.round((today - then) / DAY_MS) : null;
  }

  /**
   * @param {Record<string, any>} s values of KEYS
   * @param {{ now?: number, muted?: boolean }} [opts] muted: include the games the user stopped watching
   * @returns {Row[]}
   */
  function rows(s, { now = Date.now(), muted = false } = {}) {
    const Core = G.GOGPlusHistoryCore;
    const wishlist = new Set(Array.isArray(s.wishlistSlugs) ? s.wishlistSlugs : []);
    const alerts = s.priceAlerts || {};
    const tagAlerts = s.tagAlerts || {};
    /** @type {Map<string, string[]>} slug -> its tags that have an alert */
    const byTag = new Map();
    if (Object.keys(tagAlerts).length) {
      for (const [slug, list] of Object.entries(s.tags || {})) {
        const alerted = (Array.isArray(list) ? list : []).filter((t) => tagAlerts[t]?.threshold > 0);
        if (alerted.length) byTag.set(slug, alerted);
      }
    }
    /** @type {Row[]} */
    const out = [];
    for (const slug of new Set([...wishlist, ...Object.keys(alerts), ...byTag.keys()])) {
      const isMuted = !!s.watchMuted?.[slug];
      if (typeof slug !== "string" || s.ownedSlugs?.[slug] || s.purchaseLog?.[slug] || (isMuted && !muted)) continue;
      const history = Array.isArray(s.priceHistory?.[slug]) ? s.priceHistory[slug] : [];
      const last = history[history.length - 1] || null;
      const facts = s.gameFacts?.[slug];
      const age = last ? ageInDays(last.l || last.d, now) : null;
      const alertedTags = byTag.get(slug) || [];
      const own = alerts[slug]?.threshold > 0 ? alerts[slug] : null;
      /** @type {Array<{ threshold: number, currency: string, tag?: string }>} */
      const targets = [...(own ? [{ threshold: own.threshold, currency: own.currency }] : []), ...alertedTags.map((tag) => ({ ...tagAlerts[tag], tag }))];
      // Each of them can notify on its own, so the one that is met is the one to show.
      const met = last && targets.find((t) => {
        const p = Core.convert(last.p, last.c, t.currency, s.rates);
        return p !== null && p <= t.threshold;
      });
      const target = met || targets[0] || null;
      const pe = G.GOGPlusDeals.parsePromoDate(facts?.pe);
      const endsAt = pe && pe > now ? pe : null;
      const fresh = age !== null && age >= 0 && age <= Core.DIGEST_MAX_DAYS;
      // GOG's own 30-day low is only worth something while it is recent too.
      const l30 = last && facts?.price?.c === last.c && now - (facts.t || 0) <= SOON_MS ? facts.price.l : null;
      const verdict = fresh
        ? G.GOGPlusVerdict.decide({ price: last.p, currency: last.c, history, base: last.b, lowest30: l30, offerEndsAt: endsAt, now })
        : null;
      const low = last ? Core.lowest(history.filter((/** @type {any} */ e) => e.c === last.c)) : null;
      out.push({
        slug,
        title: titleOf(slug, facts),
        sources: /** @type {Row["sources"]} */ ([wishlist.has(slug) && "wishlist", own && "alert", alertedTags.length && "tag"].filter(Boolean)),
        tags: Array.isArray(s.tags?.[slug]) ? s.tags[slug] : [],
        price: last ? last.p : null,
        currency: last ? last.c : null,
        base: last?.b ?? null,
        age,
        lowest: low ? low.price : null,
        target,
        reached: fresh && !!met,
        endsAt,
        level: verdict ? verdict.level : null,
        atLow: !!low && !!last && last.p <= low.price,
        muted: isMuted,
      });
    }
    return out;
  }

  /**
   * The popup's three lists.
   * @param {Row[]} list @param {Record<string, any>} s @param {number} [now]
   */
  function sections(list, s, now = Date.now()) {
    const name = (/** @type {{ title: string }} */ a, /** @type {{ title: string }} */ b) => a.title.localeCompare(b.title);
    const good = list
      .filter((r) => r.level === "buy")
      .sort((a, b) => Number(b.atLow) - Number(a.atLow) || (a.age ?? 0) - (b.age ?? 0) || name(a, b));
    /** @type {Array<{ slug: string, title: string, kind: "offer" | "refund", endsAt: number, row?: Row }>} */
    const ending = list
      .filter((r) => r.endsAt && r.endsAt - now <= SOON_MS)
      .map((r) => ({ slug: r.slug, title: r.title, kind: "offer", endsAt: /** @type {number} */ (r.endsAt), row: r }));
    for (const [slug, raw] of Object.entries(s.purchaseLog || {})) {
      const day = G.GOGPlusPurchases.purchaseDateOf(raw);
      const end = day ? new Date(`${day}T00:00:00`).getTime() + REFUND_MS : NaN;
      if (end > now && end - now <= SOON_MS) ending.push({ slug, title: titleOf(slug, s.gameFacts?.[slug]), kind: "refund", endsAt: end });
    }
    ending.sort((a, b) => a.endsAt - b.endsAt || name(a, b));
    const alerts = list.filter((r) => r.reached).sort((a, b) => (a.age ?? 0) - (b.age ?? 0) || name(a, b));
    return { good, ending, alerts };
  }

  const api = { KEYS, rows, sections, titleOf };
  if (typeof window !== "undefined") /** @type {any} */ (window).GOGPlusWatchView = api;
  if (typeof self !== "undefined") /** @type {any} */ (self).GOGPlusWatchView = api;
})();
