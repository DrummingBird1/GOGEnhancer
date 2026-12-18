/**
 * GOG+ game-page extras — the v4 sections of the "GOG Enhancer insights"
 * panel: Deal check (is the discount real, when does it end, price per hour,
 * other currencies, sale rhythm), At a glance (languages, ratings, what
 * changed), Your library (already owned, bundle overlap, similar games you
 * own, suggested tags) and Open in… (link-only buttons).
 *
 * Every renderer returns a `<section class="gog-plus-gp-section">` or null
 * when it has nothing honest to say; game-page.js adds the collapse / reorder
 * chrome and decides the order. All text goes through textContent — page
 * data (titles, language names, tags) is never put in innerHTML.
 */
// @ts-check

(() => {
  "use strict";

  const state = window.GOGPlusContentState;
  const Dom = window.GOGPlusGogDom;
  const { symbolFor, formatPrice } = window.GOGPlusCurrencyFormat;

  /**
   * @param {string} tag @param {string} [cls] @param {string} [text]
   * @returns {HTMLElement}
   */
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  /** @param {string} title @param {string} [since] */
  function sectionEl(title, since) {
    const wrap = el("section", "gog-plus-gp-section");
    const h3 = el("h3", "", `${title} `);
    if (since) h3.appendChild(el("span", "gog-plus-gp-since", since));
    wrap.appendChild(h3);
    return wrap;
  }

  /** @param {string} cls @param {string} text */
  const line = (cls, text) => el("p", `gog-plus-deal-line ${cls}`.trim(), text);

  /** @param {number} ms */
  const fmtDate = (ms) =>
    new Date(ms).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

  /* ============== Buy now or wait? ============== */

  /** @type {Record<string, { icon: string, text: string, tier: string }>} */
  const LEVELS = {
    buy: { icon: "🟢", text: "A good time to buy", tier: "good" },
    fair: { icon: "🟡", text: "A fair price", tier: "ok" },
    wait: { icon: "🔴", text: "Better to wait", tier: "wait" },
    unknown: { icon: "⚪", text: "Not enough history yet", tier: "unknown" },
  };
  /** @type {Record<string, string>} */
  const CONFIDENCE = { low: "Confidence: low", medium: "Confidence: medium", high: "Confidence: high" };

  /**
   * One reason of lib/verdict.js as a sentence.
   * @param {{ key: string, price?: number, n?: number, date?: string, ms?: number }} r
   * @param {{ prices: number, days: number }} v @param {string} cur
   */
  function reasonText(r, v, cur) {
    const money = `${symbolFor(cur)}${(r.price ?? 0).toFixed(2)}`;
    switch (r.key) {
      case "need": return `Prices seen so far: ${v.prices}, over ${v.days} days. A verdict needs at least 3 prices over 30 days.`;
      case "low": return `At the lowest price you have seen (${money}).`;
      case "near": return `Only ${r.n}% above the lowest price you have seen (${money}).`;
      case "above": return `${r.n}% above the lowest price you have seen (${money}).`;
      case "better30": return `Cheaper than GOG's lowest price of the last 30 days (${money}).`;
      case "same30": return `The same as GOG's lowest price of the last 30 days (${money}): an earlier sale price, back again.`;
      case "worse30": return `Higher than GOG's lowest price of the last 30 days (${money}).`;
      case "cheaperOnce": return "It was cheaper once in the last year.";
      case "cheaperTimes": return `It was cheaper ${r.n} times in the last year.`;
      case "usual": return "This is the usual price, without a discount.";
      case "steady": return `The price has not changed since ${r.date}.`;
      case "ends": return `The offer ends in ${window.GOGPlusDeals.offerEndsIn(Date.now() + (r.ms ?? 0))?.label}.`;
      default: return "";
    }
  }

  /** The one-line answer on top of the panel. @param {string} slug @returns {HTMLElement | null} */
  function renderVerdictSection(slug) {
    if (Dom.isGameOwned() === true) return null;
    const prices = Dom.readGamePrices();
    const cur = prices.currency || state.pageCurrency.code;
    const raw = Dom.promoEndRaw();
    const v = window.GOGPlusVerdict.decide({
      price: prices.final ?? Dom.askingPrice(),
      currency: cur,
      history: state.settings.priceHistory?.[slug] || [],
      base: prices.base,
      lowest30: prices.lowest30,
      offerEndsAt: raw ? window.GOGPlusDeals.parsePromoDate(raw) : null,
    });
    if (!v) return null;
    const level = LEVELS[v.level];
    const wrap = sectionEl("Buy now or wait?");
    const box = el("div", `gog-plus-verdict gog-plus-verdict--${level.tier}`);
    const head = el("p", "gog-plus-verdict-head");
    const icon = el("span", "", level.icon);
    icon.setAttribute("aria-hidden", "true");
    head.append(icon, el("strong", "", level.text));
    if (v.confidence) head.appendChild(el("span", "gog-plus-verdict-conf", CONFIDENCE[v.confidence]));
    const list = el("ul", "gog-plus-verdict-why");
    for (const r of v.reasons) list.appendChild(el("li", "", reasonText(r, v, cur)));
    box.append(head, list);
    wrap.appendChild(box);
    return wrap;
  }

  /* ============== Deal check ============== */

  /** @param {string} raw */
  function timerRow(raw) {
    const Deals = window.GOGPlusDeals;
    const info = Deals.offerEndsIn(raw);
    if (!info || info.expired) return null;
    const p = el("p", "gog-plus-deal-timer");
    const left = el("strong", "", info.label);
    p.append("⏳ Offer ends in ", left, " ");
    p.appendChild(el("span", "gog-plus-gp-muted", `(${fmtDate(info.endsAt)})`));
    const paint = () => {
      const now = Deals.offerEndsIn(raw);
      if (!now || now.expired) {
        left.textContent = "ended";
        p.className = "gog-plus-deal-timer is-ended";
        return false;
      }
      left.textContent = now.label;
      p.className = `gog-plus-deal-timer${now.urgent ? " is-urgent" : now.soon ? " is-soon" : ""}`;
      return true;
    };
    paint();
    trackTimer(p, paint);
    return p;
  }

  /**
   * Countdown rows that are on screen, repainted by ONE shared timer once a
   * minute. A row whose panel was rebuilt is dropped the moment the next one is
   * made (a per-row timer kept every old panel alive until its next tick).
   * @type {Set<{ p: HTMLElement, paint: () => boolean }>}
   */
  const liveTimers = new Set();
  /** @type {ReturnType<typeof setInterval> | null} */
  let timerHandle = null;
  /** Test hook: forget every countdown and the shared timer. */
  function stopTimers() {
    liveTimers.clear();
    if (timerHandle) clearInterval(timerHandle);
    timerHandle = null;
  }

  /** @param {HTMLElement} p @param {() => boolean} paint */
  function trackTimer(p, paint) {
    for (const t of liveTimers) if (!t.p.isConnected) liveTimers.delete(t);
    liveTimers.add({ p, paint });
    if (timerHandle) return;
    timerHandle = setInterval(() => {
      for (const t of liveTimers) if (!t.p.isConnected || !t.paint()) liveTimers.delete(t);
      if (!liveTimers.size && timerHandle) {
        clearInterval(timerHandle);
        timerHandle = null;
      }
    }, 60 * 1000);
  }

  /**
   * @param {{ final: number | null, base: number | null, lowest30: number | null }} prices
   * @param {string} slug @param {string} cur
   * @returns {HTMLElement[]}
   */
  function realDiscountRows(prices, slug, cur) {
    const Deals = window.GOGPlusDeals;
    const sym = symbolFor(cur);
    /** @param {number} n */
    const money = (n) => `${sym}${n.toFixed(2)}`;
    /** @type {HTMLElement[]} */
    const rows = [];
    const final = /** @type {number} */ (prices.final);

    if (prices.base && prices.base > final) {
      const rd = Deals.realDiscount({ base: prices.base, final, lowest30: prices.lowest30 });
      if (rd) {
        rows.push(line("", `Advertised: −${rd.advertisedPct}% off the list price of ${money(prices.base)}.`));
        if (rd.vs30 === "better") {
          rows.push(line("is-good", `✓ Cheaper than the lowest price of the last 30 days (${money(/** @type {number} */ (rd.lowest30))}) — a real ${rd.effectivePct}% drop.`));
        } else if (rd.vs30 === "same") {
          rows.push(line("is-ok", `≈ The same as the lowest price of the last 30 days (${money(/** @type {number} */ (rd.lowest30))}) — an earlier sale price, back again.`));
        } else if (rd.vs30 === "worse") {
          rows.push(line("is-bad", `✗ Higher than the 30-day low of ${money(/** @type {number} */ (rd.lowest30))}.`));
        }
        if (rd.vs30 !== "unknown" && rd.vs30 !== "same" && rd.inflationPts >= 10 && rd.lowest30) {
          rows.push(line("is-muted", `The “−${rd.advertisedPct}%” counts from ${money(prices.base)}, but the price was already ${money(rd.lowest30)} recently — the real saving is ${rd.effectivePct}%.`));
        }
      }
    }
    // The verdict on top already says where the price stands in the history.
    const pos = state.settings.priceHistoryTracking ? null : Deals.trackedPosition(final, state.settings.priceHistory?.[slug] || [], cur);
    if (pos && pos.count >= 2) {
      rows.push(
        line(
          pos.atLow ? "is-good" : "",
          pos.atLow
            ? `✓ At your tracked low (${money(pos.low)}, ${pos.count} snapshots).`
            : `Your tracked low is ${money(pos.low)} — this is ${pos.pctAboveLow}% above it.`
        )
      );
    }
    return rows;
  }

  /** A line made of separate pieces, so that each one finds its translation. @param {string[]} texts */
  function pieces(...texts) {
    const p = line("", "");
    p.append(...texts.map((t) => el("span", "", t)));
    return p;
  }

  const HOUR_LABELS = ["Main", "Main + Sides", "Completionist"];

  /**
   * @param {number} final @param {string} cur @param {string} slug
   * @returns {HTMLElement | null}
   */
  function pricePerHourRow(final, cur, slug) {
    const Deals = window.GOGPlusDeals;
    const table = Dom.readTimeToBeat() || state.settings.gameFacts?.[slug]?.hours;
    if (!table || !(final > 0)) return null;
    const sym = symbolFor(cur);
    const parts = [];
    for (const label of HOUR_LABELS) {
      const hours = Deals.parseHours(table[label]);
      const per = Deals.pricePerHour(final, hours);
      if (per !== null) parts.push(`${sym}${per.toFixed(2)} (${label}, ${table[label]})`);
    }
    return parts.length ? pieces("Per hour of play: ", ...parts.flatMap((t, i) => (i ? [" · ", t] : [t]))) : null;
  }

  /**
   * @param {number} final @param {string} cur
   * @returns {HTMLElement | null}
   */
  function currencyTable(final, cur) {
    const s = state.settings;
    const codes = [...new Set([s.targetCurrency, ...Object.keys(s.rates || {}), "USD"])].filter((c) => c && c !== "none");
    const rows = window.GOGPlusDeals.convertAll(final, cur, s.rates || {}, codes, {
      taxEstimator: s.taxEstimator,
      vatPercent: s.vatPercent,
      vatCurrencies: [s.targetCurrency],
    });
    if (!rows.length) return null;
    const details = el("details", "gog-plus-currencies");
    details.appendChild(el("summary", "", "Price in other currencies"));
    const table = el("table", "gog-plus-currencies-table");
    for (const r of rows) {
      const tr = el("tr");
      tr.append(el("th", "", r.code), el("td", "", formatPrice(r.value, r.code)));
      if (r.code === s.targetCurrency && s.taxEstimator && s.vatPercent > 0) {
        tr.appendChild(el("td", "gog-plus-gp-muted", `incl. ${s.vatPercent}% VAT`));
      }
      table.appendChild(tr);
    }
    details.appendChild(table);
    return details;
  }

  /** @param {string} slug @returns {HTMLElement | null} */
  function forecastRow(slug) {
    const hist = state.settings.priceHistory?.[slug] || [];
    if (hist.length < 2) return null;
    const st = window.GOGPlusDeals.saleStats(hist);
    if (!st.count) {
      return line("is-muted", "No sale seen yet in your tracked history — keep visiting to learn this game's rhythm.");
    }
    const text = [`On sale ${st.count}× in your tracked history${st.avgDepthPct ? `, typically −${st.avgDepthPct}%` : ""}`];
    if (st.medianGapDays) text.push(`, roughly every ${st.medianGapDays} days`);
    text.push(". ");
    if (st.nextExpected) {
      text.push(`Next one around ${new Date(`${st.nextExpected}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })} — a rough guess from your own visits.`);
    }
    return pieces(...text);
  }

  /**
   * @param {string} slug
   * @returns {HTMLElement | null}
   */
  function renderDealSection(slug) {
    const s = state.settings;
    if (!(s.realDiscountCheck || s.offerTimer || s.pricePerHour || s.currencyTable || s.saleForecast)) return null;
    const prices = Dom.readGamePrices();
    if (prices.final == null) return null;
    const cur = prices.currency || state.pageCurrency.code;
    const wrap = sectionEl("Deal check");
    const before = wrap.childNodes.length;

    if (s.offerTimer) {
      const raw = Dom.promoEndRaw();
      const row = raw ? timerRow(raw) : null;
      if (row) wrap.appendChild(row);
    }
    if (s.realDiscountCheck) realDiscountRows(prices, slug, cur).forEach((r) => wrap.appendChild(r));
    if (s.pricePerHour) {
      const row = pricePerHourRow(prices.final, cur, slug);
      if (row) wrap.appendChild(row);
    }
    if (s.saleForecast) {
      const row = forecastRow(slug);
      if (row) wrap.appendChild(row);
    }
    if (s.currencyTable) {
      const row = currencyTable(prices.final, cur);
      if (row) wrap.appendChild(row);
    }
    return wrap.childNodes.length > before ? wrap : null;
  }

  /* ============== At a glance ============== */

  /** @param {string} slug @returns {Record<string, {audio: boolean, text: boolean}> | null} */
  function languagesFor(slug) {
    const live = Dom.readLanguages();
    if (live) return live;
    const cached = state.settings.gameFacts?.[slug]?.langs;
    if (!cached) return null;
    /** @type {Record<string, {audio: boolean, text: boolean}>} */
    const out = {};
    for (const [k, v] of Object.entries(cached)) out[k] = { audio: !!v.a, text: !!v.t };
    return out;
  }

  /** @param {string} slug @returns {HTMLElement | null} */
  function languageRow(slug) {
    const table = languagesFor(slug);
    if (!table) return null;
    const Names = window.GOGPlusLangNames;
    const wanted = Names.preferredNames(state.settings.preferredLanguages, state.settings.uiLanguage);
    const p = el("p", "gog-plus-lang-row");
    p.appendChild(el("span", "gog-plus-lang-label", "Languages:"));
    for (const name of wanted) {
      const key = Names.findLanguage(table, name);
      const support = key ? table[key] : null;
      const chip = el("span", `gog-plus-lang-chip ${support ? "is-yes" : "is-no"}`);
      if (!support) chip.textContent = `${name}: not supported`;
      else {
        const how = [support.text ? "text" : "", support.audio ? "audio" : ""].filter(Boolean).join(" + ");
        chip.textContent = `${name}: ${how || "listed"} ✓`;
      }
      p.appendChild(chip);
    }
    p.appendChild(el("span", "gog-plus-gp-muted", `${Object.keys(table).length} in total`));
    return p;
  }

  /** @returns {HTMLElement | null} */
  function ratingRow() {
    const rating = Dom.readRating();
    const critics = Dom.readCriticsPct();
    if (!rating && critics == null) return null;
    const parts = [];
    if (rating) parts.push(`Reception: ${rating.score}/5 from ${rating.count.toLocaleString()} user reviews`);
    if (critics != null) parts.push(`${critics}% of critics recommend`);
    return pieces(...parts.flatMap((t, i) => (i ? [" · ", t] : [t])));
  }

  /** @param {string} slug @returns {HTMLElement | null} */
  function changesRow(slug) {
    const facts = state.settings.gameFacts?.[slug];
    if (!facts?.prev) return null;
    const changes = window.GOGPlusKnowledge.changesSince(facts);
    const when = new Date(facts.prev.t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    if (!changes.length) return line("is-muted", `Nothing has changed since your visit on ${when}.`);
    const p = el("div", "gog-plus-changes");
    p.appendChild(el("p", "gog-plus-deal-line", `Since your visit on ${when}:`));
    const ul = el("ul");
    for (const c of changes) ul.appendChild(el("li", "", c));
    p.appendChild(ul);
    return p;
  }

  const OS_NAMES = { windows: "Windows", mac: "macOS", linux: "Linux" };

  /** The system this browser runs on, as GOG names them, or null. @returns {"windows" | "mac" | "linux" | null} */
  function mySystem() {
    const nav = /** @type {any} */ (navigator);
    const p = String(nav.userAgentData?.platform || nav.platform || "");
    if (/android|cros|chrome os/i.test(p)) return null;
    return /win/i.test(p) ? "windows" : /mac/i.test(p) ? "mac" : /linux|x11/i.test(p) ? "linux" : null;
  }

  /** @returns {HTMLElement | null} */
  function systemRow() {
    const list = Dom.readSystems();
    if (!list.length) return null;
    const names = list.map((os) => OS_NAMES[os]).join(", ");
    const mine = mySystem();
    if (!mine) return line("", `Works on ${names}.`);
    return list.includes(mine)
      ? line("is-good", `Works on ${names}, including your ${OS_NAMES[mine]}.`)
      : line("is-bad", `Works on ${names}. GOG does not list ${OS_NAMES[mine]}, the system you are using.`);
  }

  /** @returns {HTMLElement | null} */
  function featuresRow() {
    const list = Dom.readFeatures();
    return list.length ? line("", `Features: ${list.map((f) => f.name).join(", ")}`) : null;
  }

  /** @returns {HTMLElement | null} */
  function goodiesRow() {
    const list = Dom.readGoodies();
    if (!list.length) return null;
    if (list.length === 1) return line("", `Comes with 1 goodie: ${list[0]}.`);
    const some = list.slice(0, 3).join(", ");
    return line("", list.length > 3 ? `Comes with ${list.length} goodies, such as ${some}.` : `Comes with ${list.length} goodies: ${some}.`);
  }

  /**
   * The other editions on sale, each with what it costs next to this one and
   * what it adds (the items it includes that this edition does not).
   * @returns {HTMLElement | null}
   */
  /**
   * A comparison key for an edition item, so the same item named a little
   * differently in two editions ("Digital Artbook" / "artbook", "Original
   * Soundtrack" / "OST", "Map (PDF)" / "map") is not shown as added.
   * Only wording is folded; "Game" and "Game: Expansion" stay different.
   * @param {string} s
   */
  function itemKey(s) {
    let k = String(s).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
    k = k.replace(/\([^)]*\)|\[[^\]]*\]/g, " ").replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ");
    const words = k.split(" ").filter((w) => w && !["the", "a", "an", "digital", "original", "official", "hd", "bonus"].includes(w));
    const out = words.map((w) => (w === "ost" ? "soundtrack" : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
    return out.join(" ") || String(s).toLowerCase().trim();
  }

  /**
   * What `other` includes that `here` does not, each named once (GOG repeats
   * an item once per language: "lorebooks, …, lorebooks").
   * @param {string[]} here @param {string[]} other @returns {string[]}
   */
  function editionAdds(here, other) {
    const have = new Set(here.map(itemKey));
    const seen = new Set();
    const adds = [];
    for (const item of other) {
      const k = itemKey(item);
      if (have.has(k) || seen.has(k)) continue;
      seen.add(k);
      adds.push(item);
    }
    return adds;
  }

  function editionsRow() {
    const list = Dom.readEditions();
    const here = list.find((e) => e.selected);
    if (!here) return null;
    const currency = Dom.readGamePrices().currency;
    const box = el("div", "gog-plus-editions");
    box.appendChild(line("", "Other editions:"));
    const ul = el("ul");
    for (const e of list.filter((x) => !x.selected)) {
      let t;
      if (e.price == null || here.price == null || !currency) t = e.name;
      else {
        const diff = Math.round((e.price - here.price) * 100) / 100;
        const amount = formatPrice(Math.abs(diff), currency);
        t = diff > 0 ? `${e.name}: ${amount} more than this edition` : diff < 0 ? `${e.name}: ${amount} less than this edition` : `${e.name}: the same price as this edition`;
      }
      const adds = editionAdds(here.includes, e.includes);
      const li = el("li");
      li.appendChild(el("span", "", t));
      if (adds.length) li.append(" · ", el("span", "", `adds ${adds.slice(0, 4).join(", ")}${adds.length > 4 ? "…" : ""}`));
      ul.appendChild(li);
    }
    box.appendChild(ul);
    return box;
  }

  /** @param {string} slug @returns {HTMLElement | null} */
  function renderFactsSection(slug) {
    const s = state.settings;
    if (!(s.languageMeter || s.changesSinceVisit)) return null;
    const wrap = sectionEl("At a glance");
    const before = wrap.childNodes.length;
    if (s.languageMeter) {
      const row = languageRow(slug);
      if (row) wrap.appendChild(row);
    }
    const rating = ratingRow();
    if (rating) wrap.appendChild(rating);
    for (const row of [systemRow(), featuresRow(), goodiesRow(), editionsRow()]) if (row) wrap.appendChild(row);
    if (Dom.readSystems().length && !Dom.isGameOwned()) {
      // The page knows best: when it says part of the game needs a connection,
      // point there instead of promising a fully offline game.
      wrap.appendChild(
        Dom.readOfflineCaveats().length
          ? line("is-ok", "See the notes on this page before buying: part of this game needs an online connection, an account or GOG GALAXY.")
          : line("is-muted", "Sold DRM-free: after buying, offline installers are in your library on gog.com, no launcher needed.")
      );
    }
    if (s.changesSinceVisit) {
      const row = changesRow(slug);
      if (row) wrap.appendChild(row);
    }
    return wrap.childNodes.length > before ? wrap : null;
  }

  /* ============== Your library ============== */

  /** @param {string} slug @param {string} tag */
  async function addTag(slug, tag) {
    const { tags: cur = {} } = await window.GOGPlusStorage.get({ tags: {} });
    cur[slug] = cur[slug] || [];
    if (!cur[slug].includes(tag)) cur[slug].push(tag);
    state.settings.tags = cur;
    await window.GOGPlusStorage.set({ tags: cur });
  }

  /**
   * What this game's pack structure means for your library: for a pack, which
   * of its games you already own (from GOG's product API, cached); for a game,
   * whether a pack you own already contains it. Falls back to the page-text
   * heuristic when the lookup is off or hasn't answered yet.
   * @param {HTMLElement} wrap @param {string} slug @param {Record<string, any>} ownedMap
   */
  function packSection(wrap, slug, ownedMap) {
    const s = state.settings;
    const Deals = window.GOGPlusDeals;
    const info = s.packInfo?.[slug];
    const known = Deals.packInfoFresh(info);
    if (!known && s.packContents) {
      // Asks once, then the panel is rebuilt when the answer is stored.
      void window.GOGPlusKnowledge.ensurePackInfo(slug).catch(() => {});
    }

    /** @type {Array<{ slug: string, title: string }>} */
    let children = known ? info.children : [];
    if (!known) {
      children = Dom.bundleSlugs(slug).map((x) => ({ slug: x, title: s.gameFacts?.[x]?.title || window.GOGPlusLibraryTools.titleFromSlug(x) }));
    }
    if (children.length) {
      const ov = Deals.packOverlap(children, ownedMap);
      const names = (list) => list.slice(0, 5).map((c) => c.title).join(", ") + (list.length > 5 ? "…" : "");
      if (ov.allOwned) {
        wrap.appendChild(line("is-bad", `⚠ You already own all ${ov.total} games in this pack.`));
      } else if (ov.owned.length) {
        wrap.appendChild(line("is-bad", `⚠ You already own ${ov.owned.length} of the ${ov.total} games in this pack: ${names(ov.owned)}.`));
      } else if (known) {
        wrap.appendChild(line("is-good", `This pack has ${ov.total} games — none of them are in your library yet.`));
      }
      if (known) {
        const p = el("p", "gog-plus-pack-list");
        p.appendChild(el("span", "gog-plus-lang-label", "In this pack:"));
        for (const c of children) {
          const a = /** @type {HTMLAnchorElement} */ (el("a", "gog-plus-similar-link", `${ownedMap[c.slug] ? "✓ " : ""}${c.title}`));
          a.href = `/en/game/${encodeURIComponent(c.slug)}`;
          p.appendChild(a);
        }
        wrap.appendChild(p);
      }
    }

    if (!ownedMap[slug]) {
      const via = Deals.ownedPacksContaining(slug, s.packInfo, ownedMap);
      if (via.length) {
        const names = via.map((x) => s.gameFacts?.[x]?.title || window.GOGPlusLibraryTools.titleFromSlug(x)).join(", ");
        wrap.appendChild(line("is-good", `✓ Already in your library through ${names}.`));
      }
    }
  }

  /**
   * @param {string} slug
   * @returns {HTMLElement | null}
   */
  function renderLibrarySection(slug) {
    const s = state.settings;
    const wrap = sectionEl("Your library");
    const before = wrap.childNodes.length;
    const ownedMap = s.ownedSlugs || {};

    if (Dom.isGameOwned() === true || ownedMap[slug]) {
      wrap.appendChild(line("is-good", "✓ This game is already in your library."));
    }

    packSection(wrap, slug, ownedMap);

    if (s.similarOwned) {
      const similar = window.GOGPlusLibraryTools.similarOwned(slug, {
        ownedSlugs: ownedMap,
        gameFacts: s.gameFacts,
        tags: s.tags,
      });
      if (similar.length) {
        const p = el("p", "gog-plus-similar");
        p.appendChild(el("span", "gog-plus-lang-label", "Similar games you own:"));
        for (const g of similar) {
          const a = /** @type {HTMLAnchorElement} */ (el("a", "gog-plus-similar-link", g.title));
          a.href = `/en/game/${encodeURIComponent(g.slug)}`;
          a.title = `Shared tags: ${g.shared.join(", ")}`;
          p.appendChild(a);
        }
        wrap.appendChild(p);
      }
    }

    // Suggested tags: GOG's own tags for this game, minus what is already applied.
    if (s.customTags) {
      const mine = new Set((s.tags?.[slug] || []).map((t) => t.toLowerCase()));
      const suggestions = (s.gameFacts?.[slug]?.tags || Dom.readProductTags()).filter((t) => !mine.has(t.toLowerCase())).slice(0, 8);
      if (suggestions.length) {
        const p = el("p", "gog-plus-suggest");
        p.appendChild(el("span", "gog-plus-lang-label", "Suggested tags:"));
        for (const t of suggestions) {
          const b = /** @type {HTMLButtonElement} */ (el("button", "gog-plus-suggest-chip", `+ ${t}`));
          b.type = "button";
          b.addEventListener("click", async () => {
            await addTag(slug, t);
            b.remove();
            window.GOGPlusToasts?.show(`Tag added: ${t}`);
          });
          p.appendChild(b);
        }
        wrap.appendChild(p);
      }
    }
    return wrap.childNodes.length > before ? wrap : null;
  }

  /* ============== Open in… ============== */

  /**
   * @param {string} slug
   * @returns {HTMLElement | null}
   */
  function renderLinksSection(slug) {
    const title = Dom.gameTitle() || slug.replace(/_/g, " ");
    const links = window.GOGPlusLinks.openInLinks(title, slug);
    if (!links.length) return null;
    const wrap = sectionEl("Compare & look up", "links only — nothing is sent until you click");
    const copyRow = el("div", "gog-plus-open-links");
    /** @param {string} label @param {() => Promise<string> | string} make @param {string} done */
    const copyBtn = (label, make, done) => {
      const b = /** @type {HTMLButtonElement} */ (el("button", "gog-plus-itad-btn", label));
      b.type = "button";
      b.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(await make());
          window.GOGPlusToasts?.show(done);
        } catch (_) {
          window.GOGPlusToasts?.show("Couldn't reach the clipboard", { variant: "muted" });
        }
      });
      copyRow.appendChild(b);
    };
    const cleanUrl = () => `${location.origin}${location.pathname}`;
    copyBtn("Copy clean link", cleanUrl, "Link copied");
    copyBtn(
      "Copy summary",
      async () => {
        const p = Dom.readGamePrices?.() || {};
        const s = state.settings;
        const fmt = (v) => (typeof v === "number" ? window.GOGPlusCurrencyFormat.formatPrice(v, p.currency || s.targetCurrency) : null);
        const bits = [title];
        if (p.final != null) {
          const off = p.base && p.base > p.final ? ` (−${Math.round((1 - p.final / p.base) * 100)}%)` : "";
          bits.push(`${fmt(p.final)}${off}`);
        }
        const low = await window.GOGPlusPriceHistory?.lowest?.(slug);
        if (low && low.price) {
          bits.push(`lowest seen ${window.GOGPlusCurrencyFormat.formatPrice(low.price, low.currency || p.currency)}`);
        }
        return `${bits.join(" — ")}\n${cleanUrl()}`;
      },
      "Summary copied"
    );
    wrap.appendChild(copyRow);
    const row = el("div", "gog-plus-open-links");
    for (const l of links) {
      const a = /** @type {HTMLAnchorElement} */ (el("a", "gog-plus-itad-btn", `${l.label} →`));
      a.href = l.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      row.appendChild(a);
    }
    wrap.appendChild(row);
    return wrap;
  }

  window.GOGPlusGameExtras = { renderVerdictSection,
    renderDealSection,
    renderFactsSection,
    renderLibrarySection,
    renderLinksSection,
    _internals: { stopTimers, timerRow, realDiscountRows, pricePerHourRow, currencyTable, forecastRow, languageRow, ratingRow, changesRow, editionAdds },
  };
})();
