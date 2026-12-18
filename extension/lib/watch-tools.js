/**
 * GOG+ watch tools — the sums, orders, bulk targets and files behind the
 * dashboard's Watching view. Pure: rows from lib/watch-view.js in, plain values out.
 *
 * Money is never added across currencies: every sum is per currency.
 */
// @ts-check

(() => {
  "use strict";

  const FORMAT = "gog-enhancer-watchlist";
  const CODE = /^[A-Z]{3}$/;
  /** A game key, without the names an object already has (constructor, __proto__…). */
  const isSlug = (/** @type {unknown} */ s) => window.GOGPlusValidate.isSlug(s);
  /** The most entries one watch-list file may hold, and its largest size. */
  const MAX_ENTRIES = 5000;
  const MAX_FILE_BYTES = 2 * 1024 * 1024;
  /** A price counts as "now" for this many days after it was seen (as in the digest). */
  const RECENT_DAYS = 7;
  /** @param {any} r */
  const recent = (r) =>
    !r.muted && r.price !== null && r.price > 0 && !!r.currency && Number.isFinite(r.age) && r.age >= 0 && r.age <= RECENT_DAYS;
  const MAX_PRICE = 1e6;
  const cents = (/** @type {number} */ n) => Math.round(n * 100) / 100;

  /**
   * What the games with a price seen in the last week cost now, and what they cost
   * at the lowest price you saw for each, one line per currency. An older price is
   * not "now", so it is left out.
   * @param {Array<any>} rows
   * @returns {Array<{ currency: string, count: number, now: number, low: number }>}
   */
  function totals(rows) {
    /** @type {Map<string, { currency: string, count: number, now: number, low: number }>} */
    const by = new Map();
    for (const r of rows) {
      if (!recent(r)) continue;
      const t = by.get(r.currency) || { currency: r.currency, count: 0, now: 0, low: 0 };
      t.count++;
      t.now += r.price;
      t.low += Math.min(r.price, r.lowest ?? r.price);
      by.set(r.currency, t);
    }
    return [...by.values()].map((t) => ({ ...t, now: cents(t.now), low: cents(t.low) })).sort((a, b) => b.count - a.count || a.currency.localeCompare(b.currency));
  }

  /** How far under its list price a game is now, 0..1. @param {any} r */
  const off = (r) => (r.price !== null && r.base && r.base > r.price ? 1 - r.price / r.base : 0);
  /** How close the price is to the lowest you saw, 1 = at it. @param {any} r */
  const nearLow = (r) => (r.price !== null && r.lowest ? r.lowest / r.price : 0);

  /**
   * @param {Array<any>} rows
   * @param {"reached" | "deal" | "name" | "price"} how
   */
  function sortRows(rows, how) {
    const name = (/** @type {any} */ a, /** @type {any} */ b) => a.title.localeCompare(b.title);
    const known = (/** @type {any} */ r) => (r.price === null ? 1 : 0);
    const by = {
      reached: (/** @type {any} */ a, /** @type {any} */ b) => Number(b.reached) - Number(a.reached) || name(a, b),
      deal: (/** @type {any} */ a, /** @type {any} */ b) => known(a) - known(b) || off(b) - off(a) || nearLow(b) - nearLow(a) || name(a, b),
      name,
      // Prices in different currencies can't be compared: one currency after another.
      price: (/** @type {any} */ a, /** @type {any} */ b) =>
        known(a) - known(b) || String(a.currency || "").localeCompare(String(b.currency || "")) || (a.price ?? 0) - (b.price ?? 0) || name(a, b),
    };
    return [...rows].sort(by[how] || by.reached);
  }

  /**
   * A target a percentage under each game's last seen price, in that price's currency.
   * Games without a price get none.
   * @param {Array<any>} rows
   * @param {number} pct 1..95
   * @returns {Array<{ slug: string, threshold: number, currency: string }>}
   */
  function percentTargets(rows, pct) {
    if (!(pct >= 1 && pct <= 95)) return [];
    return rows
      .filter(recent)
      .map((r) => ({ slug: r.slug, threshold: Math.max(0.01, cents(r.price * (1 - pct / 100))), currency: r.currency }));
  }

  /**
   * The watch list as a file: the targets you set and the games you stopped watching.
   * @param {Record<string, any>} alerts
   * @param {Record<string, string>} muted
   * @param {number} now
   */
  function toJson(alerts, muted, now) {
    /** @type {Record<string, { threshold: number, currency: string }>} */
    const targets = {};
    for (const [slug, a] of Object.entries(alerts || {})) {
      if (isSlug(slug) && a && Number.isFinite(a.threshold)) targets[slug] = { threshold: a.threshold, currency: a.currency };
    }
    return JSON.stringify({ format: FORMAT, version: 1, exported: new Date(now).toISOString(), targets, muted: { ...(muted || {}) } }, null, 2);
  }

  /**
   * Reads a watch-list file. Anything that is not a well-formed entry is skipped and counted.
   * @param {string} text
   * @returns {{ ok: true, targets: Record<string, { threshold: number, currency: string }>, muted: Record<string, string>, skipped: number } | { ok: false, error: string }}
   */
  function parse(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return { ok: false, error: "This file is not a watch list." };
    }
    if (!data || data.format !== FORMAT || typeof data.targets !== "object" || data.targets === null) {
      return { ok: false, error: "This file is not a watch list." };
    }
    if (data.version !== 1) return { ok: false, error: "This watch list comes from a newer version of the extension." };
    const mutedIn = data.muted && typeof data.muted === "object" ? data.muted : {};
    if (Object.keys(data.targets).length + Object.keys(mutedIn).length > MAX_ENTRIES) return { ok: false, error: "This watch list is too large." };
    /** @type {Record<string, { threshold: number, currency: string }>} */
    const targets = {};
    /** @type {Record<string, string>} */
    const muted = {};
    let skipped = 0;
    for (const [slug, t] of Object.entries(data.targets)) {
      const v = Number(t?.threshold);
      if (isSlug(slug) && Number.isFinite(v) && v > 0 && v < MAX_PRICE && CODE.test(String(t?.currency))) targets[slug] = { threshold: cents(v), currency: t.currency };
      else skipped++;
    }
    for (const [slug, day] of Object.entries(mutedIn)) {
      if (isSlug(slug) && /^\d{4}-\d{2}-\d{2}$/.test(String(day))) muted[slug] = String(day);
      else skipped++;
    }
    return { ok: true, targets, muted, skipped };
  }

  /** One CSV cell, safe from spreadsheet formulas (the shared rule of every export). @param {unknown} v */
  const cell = (v) => window.GOGPlusValidate.csvCell(v);

  /**
   * The table as CSV, one game per line.
   * @param {Array<any>} rows
   * @param {Record<string, any>} alerts
   */
  function toCsv(rows, alerts) {
    const head = ["Title", "Slug", "Last seen price", "Currency", "Lowest you saw", "Target", "Target currency", "Why"];
    const lines = [head.join(",")];
    for (const r of rows) {
      const a = alerts?.[r.slug];
      lines.push([
        cell(r.title), cell(r.slug), r.price === null ? "" : r.price.toFixed(2), cell(r.currency || ""),
        r.lowest === null ? "" : r.lowest.toFixed(2), a ? Number(a.threshold).toFixed(2) : "", cell(a?.currency || ""), cell(r.sources.join(" ")),
      ].join(","));
    }
    // The byte-order mark lets Excel read Hebrew, Cyrillic and Chinese titles.
    return window.GOGPlusValidate.CSV_BOM + lines.join("\r\n") + "\r\n";
  }

  const api = { totals, sortRows, percentTargets, toJson, parse, toCsv, MAX_FILE_BYTES, RECENT_DAYS };
  if (typeof window !== "undefined") /** @type {any} */ (window).GOGPlusWatchTools = api;
  if (typeof self !== "undefined") /** @type {any} */ (self).GOGPlusWatchTools = api;
})();
