/**
 * GOG+ site adapter, part 2 — readers for the facts v4 features need: what a
 * game page says beyond its price (languages, ratings, offer end, time to
 * beat, ownership), what a catalog tile or wishlist row means, and where the
 * review list lives.
 *
 * Same rule as content/gog-dom.js (which this extends — it MUST load after it):
 * nothing outside the adapter hard-codes a gog.com selector. Everything here
 * is shaped by what the live site looked like on 2026-10-02:
 *
 *   • Game page: `selenium-id` hooks (`DetailsLanguages`, `ProductTags`,
 *     `LowestPriceBeforeDiscount`, `PromoEndDate`, `CriticsReviews`,
 *     `HowLongToBeatSection`), an `.owned-status` label when the game is in
 *     the user's library, and `timer="2026-10-07 09:59:59.000000+03:00"` on
 *     the promo end (the visible text is a locale-formatted, ambiguous date).
 *   • Catalog: `product-tile` custom elements in a CSS grid; an owned game
 *     carries `.product-label--owned` ("IN LIBRARY") inside the tile.
 *   • Wishlist (still the legacy AngularJS page): `.product-row--wishlist`
 *     rows whose state flags (`.product-state__is-owned` / `-is-tba` /
 *     `-is-free`) are ALWAYS in the DOM and shown or hidden with CSS, and
 *     whose price is a bare number with a CSS-printed currency symbol.
 *     The site's header also contains wishlist-looking `a[href*="/game/"]`
 *     tiles (`.menu-v3__games-tile`) that must never be counted as rows.
 *
 * Nothing here touches storage or the network — it only reads the page.
 */
// @ts-check

(() => {
  "use strict";

  const G = window.GOGPlusGogDom;

  /** @param {Element | null | undefined} el */
  const text = (el) => (el?.textContent || "").replace(/\s+/g, " ").trim();

  /** True when `el` exists, is a site element and is actually on screen. */
  const shown = (/** @type {Element | null | undefined} */ el) => !!el && G.isSiteElement(el) && G.isRendered(el);

  /* ---------------- numbers ---------------- */

  /**
   * A number out of text that may or may not carry a currency symbol.
   * @param {string} s
   * @param {string | null} [code]
   * @returns {number | null}
   */
  function numberFromText(s, code = null) {
    if (!s) return null;
    const Cur = window.GOGPlusCurrency;
    const withSymbol = Cur?.parsePrice(s, code && Cur.CODE_TO_SYMBOL[code] ? code : null);
    if (withSymbol != null) return withSymbol;
    // A bare number (no symbol), in any of the site's formats: "1,299.00",
    // "1 299,00" (spaces or NBSP group thousands), "1.299,00", "26 069", "4'499".
    const m = s.match(/\d(?:[\d.,'\s  ]*\d)?/);
    if (!m) return null;
    let raw = m[0].replace(/['\s  ]/g, "");
    const lastDot = raw.lastIndexOf(".");
    const lastComma = raw.lastIndexOf(",");
    if (lastDot >= 0 && lastComma >= 0) {
      // Both: the later one is the decimal mark.
      raw = lastComma > lastDot ? raw.replace(/\./g, "").replace(",", ".") : raw.replace(/,/g, "");
    } else if (lastComma >= 0) {
      raw = /^\d+,\d{1,2}$/.test(raw) ? raw.replace(",", ".") : raw.replace(/,/g, "");
    } else if (lastDot >= 0) {
      // "1.299" or "1.299.000" group thousands; "12.99" is a decimal.
      if (!/^\d+\.\d{1,2}$/.test(raw)) raw = raw.replace(/\./g, "");
    }
    const v = parseFloat(raw);
    return Number.isFinite(v) ? v : null;
  }

  /**
   * The price of a price element AS DISPLAYED (see displayText) plus its
   * currency, taken from the symbol when there is one.
   * @param {Element | null | undefined} el
   * @param {string | null} fallbackCode
   * @returns {{ value: number, currency: string | null } | null}
   */
  function priceOf(el, fallbackCode) {
    if (!el) return null;
    const t = G.displayText(el);
    const Cur = window.GOGPlusCurrency;
    let currency = fallbackCode;
    if (Cur?.SYMBOL_TO_CODE) {
      // Longest symbol first so "R$" is not read as "$".
      const sym = Object.keys(Cur.SYMBOL_TO_CODE)
        .sort((a, b) => b.length - a.length)
        .find((s) => t.includes(s));
      if (sym) currency = Cur.SYMBOL_TO_CODE[sym];
    }
    const value = numberFromText(t, currency);
    return value == null ? null : { value, currency };
  }

  function pageCurrencyCode() {
    return G.currencyHint() || window.GOGPlusContentState?.pageCurrency?.code || null;
  }

  /* ---------------- login / ownership ---------------- */

  /** The game page puts `user-logged-in` on <body>; other pages don't. */
  function isLoggedIn() {
    return document.body?.classList.contains("user-logged-in") || false;
  }

  /**
   * Is the game on this page in the user's library? `true`/`false` only when
   * the page proves it (logged in); `null` when we can't tell (logged out).
   * @returns {boolean | null}
   */
  function isGameOwned() {
    const label = document.querySelector(".owned-status");
    if (label && shown(label) && /library/i.test(text(label))) return true;
    const goTo = document.querySelector(".go-to-library-button");
    if (goTo && shown(goTo)) return true;
    return isLoggedIn() ? false : null;
  }

  /* ---------------- game page ---------------- */

  /**
   * The three prices on a game page, in one currency: what's asked now, the
   * struck-through list price (only when discounted), and GOG's own "lowest
   * price in the last 30 days before the discount".
   * @returns {{ final: number | null, base: number | null, lowest30: number | null, currency: string | null }}
   */
  function readGamePrices() {
    const code = pageCurrencyCode();
    const final = priceOf(G.findFinalPrice(), code);
    const baseEl = document.querySelector('[selenium-id="ProductBasePrice"]');
    const base = baseEl && shown(baseEl) ? priceOf(baseEl, code) : null;
    const lowestHost = document.querySelector('[selenium-id="LowestPriceBeforeDiscount"]');
    /** @type {{ value: number, currency: string | null } | null} */
    let lowest = null;
    if (lowestHost && G.isSiteElement(lowestHost)) {
      lowest = priceOf(lowestHost.querySelector("._price"), code);
      if (!lowest) {
        const n = numberFromText(text(lowestHost).replace(/^.*?:/, ""), code);
        if (n != null) lowest = { value: n, currency: code };
      }
    }
    return {
      final: final ? final.value : null,
      base: base ? base.value : null,
      lowest30: lowest ? lowest.value : null,
      currency: final?.currency || code,
    };
  }

  const BUY_AREA_SEL = '[class*="product-actions"], [class*="ProductActions"], [selenium-id*="ProductActions"]';
  const LIST_PRICE_SEL = 's, del, strike, [selenium-id="ProductBasePrice"], [class*="base-amount"], [selenium-id="LowestPriceBeforeDiscount"]';

  /**
   * The price in the page's own structured data (JSON-LD `offers`): the same
   * figure the page shows, in the visitor's currency, "0" for a free game.
   * Games that can't be bought yet have no offer.
   * @returns {{ value: number, currency: string } | null}
   */
  function offerPrice() {
    for (const item of ldItems()) {
      const offer = Array.isArray(item?.offers) ? item.offers[0] : item?.offers;
      const value = parseFloat(offer?.price);
      if (Number.isFinite(value) && value >= 0 && /^[A-Z]{3}$/.test(offer?.priceCurrency)) return { value, currency: offer.priceCurrency };
    }
    return null;
  }

  /**
   * What this game costs now, or null when the page does not say so clearly:
   * the price it shows, or else the one in its structured data. Never a price
   * from elsewhere on the page — recommendations and add-ons show prices of
   * OTHER games.
   * @returns {number | null}
   */
  function askingPrice() {
    const seen = shownPrice();
    if (seen !== null) return seen;
    const offer = offerPrice();
    return offer && offer.value > 0 && offer.currency === pageCurrencyCode() ? offer.value : null;
  }

  /**
   * The price as the page shows it: the site's own "final price" hook, or else
   * the one price that stands in the buy area.
   * @returns {number | null}
   */
  function shownPrice() {
    const code = pageCurrencyCode();
    const final = priceOf(G.findFinalPrice(), code);
    if (final) return final.value;
    /** @type {Set<number>} */
    const found = new Set();
    for (const area of document.querySelectorAll(BUY_AREA_SEL)) {
      for (const el of G.findPriceNodes(area).nodes) {
        if (el.closest(LIST_PRICE_SEL) || el.querySelector(LIST_PRICE_SEL) || !shown(el)) continue;
        const p = priceOf(el, code);
        if (p) found.add(p.value);
      }
    }
    return found.size === 1 ? [...found][0] : null;
  }

  /**
   * The offer's end as the page's machine-readable `timer` attribute (an ISO
   * date-time with an offset), or null. The visible text is ambiguous
   * ("07/10/2026 09:59 EEST") and is deliberately not parsed.
   * @returns {string | null}
   */
  function promoEndRaw() {
    const el = document.querySelector('[selenium-id="PromoEndDate"]');
    if (!el || !G.isSiteElement(el)) return null;
    return el.getAttribute("timer") || null;
  }

  /**
   * Languages from the details table: { English: { audio: true, text: true } }.
   * @returns {Record<string, { audio: boolean, text: boolean }> | null}
   */
  function readLanguages() {
    // The live page has one such row per language, all in the page from the start
    // (the ones behind "show more" are only hidden).
    const hosts = [...document.querySelectorAll('[selenium-id="DetailsLanguages"]')].filter(G.isSiteElement);
    /** @type {Record<string, { audio: boolean, text: boolean }>} */
    const out = {};
    for (const nameEl of hosts.flatMap((h) => [...h.querySelectorAll(".details__languages-row--language-name")])) {
      const name = text(nameEl);
      if (!name) continue;
      // The audio / text cells are the siblings that follow the name cell, up to
      // the next language's name cell — correct whether each language sits in
      // its own row container or all share one.
      let audio = false;
      let hasText = false;
      for (let n = nameEl.nextElementSibling; n && !n.classList.contains("details__languages-row--language-name"); n = n.nextElementSibling) {
        const ticked = !!n.querySelector('[class*="tick"]');
        if (n.classList.contains("details__languages-row--audio-support")) audio = ticked;
        else if (n.classList.contains("details__languages-row--text-support")) hasText = ticked;
      }
      out[name] = { audio, text: hasText };
    }
    return Object.keys(out).length ? out : null;
  }

  /** @returns {{ score: number, count: number } | null} */
  function readRating() {
    const root = document.querySelector(".productcard-rating") || document;
    const scoreEl = root.querySelector(".productcard-rating__score--version-a, .productcard-rating__score");
    const detailsEl = root.querySelector(".productcard-rating__details");
    const score = scoreEl ? text(scoreEl).match(/(\d(?:[.,]\d+)?)\s*\/\s*5/) : null;
    const count = detailsEl ? text(detailsEl).match(/(\d[\d,.]*)\s*review/i) : null;
    if (!score) return null;
    return {
      score: parseFloat(score[1].replace(",", ".")),
      count: count ? parseInt(count[1].replace(/[,.]/g, ""), 10) : 0,
    };
  }

  /** The critics' "% recommend" figure, or null. */
  function readCriticsPct() {
    const host = document.querySelector('[selenium-id="CriticsReviews"]');
    const m = host ? text(host.querySelector(".circle-score__text")).match(/(\d{1,3})/) : null;
    return m ? Math.min(100, parseInt(m[1], 10)) : null;
  }

  /**
   * GOG's own HowLongToBeat figures: { Main: "108 h", "Main + Sides": "154.5 h", … }.
   * @returns {Record<string, string> | null}
   */
  function readTimeToBeat() {
    const host = document.querySelector('[selenium-id="HowLongToBeatSection"], #HowLongToBeatSection');
    if (!host || !G.isSiteElement(host)) return null;
    /** @type {Record<string, string>} */
    const out = {};
    for (const box of host.querySelectorAll(".howlongtobeat-box")) {
      const name = text(box.querySelector(".howlongtobeat-box__name"));
      const time = text(box.querySelector(".howlongtobeat-box__time"));
      if (name && time) out[name] = time;
    }
    return Object.keys(out).length ? out : null;
  }

  /** The game's own GOG tags, in page order. */
  function readProductTags() {
    const host = document.querySelector('[selenium-id="ProductTags"]');
    if (!host || !G.isSiteElement(host)) return [];
    const seen = new Set();
    for (const a of host.querySelectorAll("a.details__link--tag, a[href*='/games/']")) {
      // The anchor also holds the ", " separator after the name.
      const t = text(a.querySelector(".details__link-text") || a);
      if (t) seen.add(t);
    }
    return [...seen];
  }

  /** Every object of the page's JSON-LD. @returns {any[]} */
  function ldItems() {
    /** @type {any[]} */
    const out = [];
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        out.push(...[JSON.parse(s.textContent || "")].flat());
      } catch {
        // Malformed JSON-LD is the page's problem.
      }
    }
    return out;
  }

  /**
   * The page's schema.org Product (JSON-LD), or null. It carries the product id
   * (`sku`) and the release date, both far more stable than any class name.
   * @returns {any | null}
   */
  function ldProduct() {
    return ldItems().find((item) => item && (item.sku || item.releaseDate)) || null;
  }

  /** Release year from the page's JSON-LD, or null. */
  function readReleaseYear() {
    const d = ldProduct()?.releaseDate;
    const m = typeof d === "string" ? d.match(/^(\d{4})/) : null;
    return m ? parseInt(m[1], 10) : null;
  }

  /**
   * The release date GOG's store page gives ("2011-11-15"), or "". For a game
   * not out yet this is the planned date. It is the date on GOG, which for an
   * old game can be later than the original release.
   * @returns {string}
   */
  function readReleaseDate() {
    const d = ldProduct()?.releaseDate;
    const m = typeof d === "string" ? d.match(/^(\d{4}-\d{2}-\d{2})/) : null;
    return m ? m[1] : "";
  }

  /**
   * GOG's numeric product id for this page — the `card-product` attribute the
   * page puts on its product card, or the JSON-LD `sku`. null when neither is
   * there (which is also what a non-game page gives).
   * @returns {string | null}
   */
  function readProductId() {
    const attr = document.querySelector("[card-product]")?.getAttribute("card-product")?.trim();
    if (attr && /^\d{3,12}$/.test(attr)) return attr;
    const sku = String(ldProduct()?.sku ?? "").trim();
    return /^\d{3,12}$/.test(sku) ? sku : null;
  }

  /** Everything a game page says about the game, for the facts cache and the panel. */
  /**
   * The systems the page lists, from the icons in `[selenium-id="SupportedOperatingSystems"]`
   * (`productcard-os-support__system--windows|osx|linux`, live page 2026-12-18).
   * @returns {Array<"windows" | "mac" | "linux">}
   */
  function readSystems() {
    const host = document.querySelector('[selenium-id="SupportedOperatingSystems"]');
    if (!host || !G.isSiteElement(host)) return [];
    /** @type {Array<"windows" | "mac" | "linux">} */
    const out = [];
    for (const [cls, os] of /** @type {const} */ ([["windows", "windows"], ["osx", "mac"], ["linux", "linux"]])) {
      if (host.querySelector(`.productcard-os-support__system--${cls}`)) out.push(os);
    }
    return out;
  }

  /**
   * The "Game features" rows: one link per feature, `a.details__feature` with
   * `href="/games?features=<key>"` and the feature's name as text.
   * @returns {Array<{ key: string, name: string }>}
   */
  function readFeatures() {
    const out = [];
    for (const a of document.querySelectorAll("a.details__feature")) {
      if (!G.isSiteElement(a)) continue;
      const key = /features=([a-z0-9_-]+)/i.exec(a.getAttribute("href") || "")?.[1];
      const name = text(a);
      if (key && name && !out.some((f) => f.key === key)) out.push({ key, name });
    }
    return out;
  }

  /** The names of the goodies (soundtrack, artbook…), from `.goodies__item .goodies__description-text`. @returns {string[]} */
  function readGoodies() {
    const out = [];
    for (const t of document.querySelectorAll(".goodies__item .goodies__description-text")) {
      if (!G.isSiteElement(t)) continue;
      const name = text(t);
      if (name && !out.includes(name)) out.push(name);
    }
    return out;
  }

  /**
   * The editions GOG sells this game in, from the edition picker (checked on the
   * live Cyberpunk 2077 and Divinity: Original Sin 2 pages, 2026-12-18):
   * `a.edition-picker-list__item[href="/en/game/<slug>"]`, the current one with
   * `.is-selected`, holding `__edition-name`, `__includes` ("Includes: a, b, c")
   * and `__price-final` (a bare number in the page's currency). Empty when the
   * page has one edition only.
   * @returns {Array<{ name: string, slug: string | null, selected: boolean, includes: string[], price: number | null }>}
   */
  function readEditions() {
    const code = pageCurrencyCode();
    const out = [];
    for (const a of document.querySelectorAll("a.edition-picker-list__item")) {
      if (!G.isSiteElement(a)) continue;
      const name = text(a.querySelector(".edition-picker-list__edition-name"));
      if (!name) continue;
      const inc = text(a.querySelector(".edition-picker-list__includes")).replace(/^[^:]*:\s*/, "");
      out.push({
        name,
        slug: G.slugFromHref(a.getAttribute("href")) || null,
        selected: a.classList.contains("is-selected"),
        includes: inc ? inc.split(/,\s+/).filter(Boolean) : [],
        price: numberFromText(text(a.querySelector(".edition-picker-list__price-final")), code),
      });
    }
    return out.length > 1 ? out : [];
  }

  /**
   * Does the page itself warn that the game is not fully offline? Two places say
   * so on the live site (2026-12-18): the "Online-only" tag
   * (`a.details__link--tag[href=".../tags/online-only"]`, Gwent) and the extra
   * notes under the system requirements (`.system-requrements__additional-requirements`
   * — GOG's spelling — e.g. "GOG GALAXY is required to access online features",
   * No Man's Sky). Other notes there (a seizure warning) are not caveats.
   * @returns {Array<"online-only" | "online-parts">}
   */
  function readOfflineCaveats() {
    /** @type {Array<"online-only" | "online-parts">} */
    const out = [];
    const tag = [...document.querySelectorAll("a.details__link--tag")].some((a) => G.isSiteElement(a) && /\/online-only\/?$/i.test(a.getAttribute("href") || ""));
    if (tag) out.push("online-only");
    const notes = [...document.querySelectorAll(".system-requrements__additional-requirements")].filter((e) => G.isSiteElement(e)).map(text).join(" ");
    if (notesSayOnline(notes)) out.push("online-parts");
    return out;
  }

  // The notes are translated with the site (checked live on /de, /fr, /pl,
  // /ru and /zh, 2026-12-18); "GOG GALAXY" stays as it is in every language.
  const ONLINE_NOTE = new RegExp(
    [
      "GOG\\s*GALAXY", "launcher", "third[- ]party account", "account is required", "requires an? (?:\\p{L}+ )?account",
      "online", "internet", "en ligne", "en línea", "sieci", "sieciow", "онлайн", "интернет", "сетев", "在线", "联网", "線上", "網路",
    ].map((w) => (/^\p{Script=Han}/u.test(w) ? w : `(?<![\\p{L}])${w}`)).join("|"),
    "iu"
  );
  // A sentence that says something is NOT needed ("LAN does not require GOG
  // GALAXY", "Il n'est pas nécessaire d'utiliser GOG GALAXY") is no caveat.
  const NOT_NEEDED = /\b(?:not|no|without)\b[^.]*\b(?:requir|need)|doesn['’]t (?:requir|need)|n['’]est pas (?:nécessaire|obligatoire|requis)|nicht (?:erforderlich|benötigt|notwendig|nötig)|ohne |no es necesari|no se requiere|nie jest (?:wymagan|potrzebn)|не (?:требуется|нужен|нужно|обязател)|无需|不需要|無需|不需/iu;

  /** @param {string} notes @returns {boolean} */
  function notesSayOnline(notes) {
    return String(notes)
      .split(/(?<=[.!?。！？])\s*/u)
      .some((s) => ONLINE_NOTE.test(s) && !NOT_NEEDED.test(s));
  }

  function readGameFacts() {
    return {
      title: G.gameTitle(),
      languages: readLanguages(),
      rating: readRating(),
      criticsPct: readCriticsPct(),
      timeToBeat: readTimeToBeat(),
      tags: readProductTags(),
      releaseYear: readReleaseYear(),
      releaseDate: readReleaseDate(),
      promoEnd: promoEndRaw(),
      owned: isGameOwned(),
    };
  }

  /* ---------------- bundles ---------------- */

  /**
   * The games a BUNDLE page shows as its covers, from the site's own hook:
   * `<a selenium-id="BundleCoverItem" href="/en/game/<slug>" title="<title>">`
   * (inspected on the live Prince of Persia Bundle page, 2026-10-03). This is a
   * stable hook and costs no request; other kinds of pack have no such block
   * (they are asked of GOG's product API instead — see knowledge.ensurePackInfo).
   * @param {string} [currentSlug] left out of the result
   * @returns {Array<{ slug: string, title: string }>}
   */
  function readBundleItems(currentSlug = "") {
    const out = [];
    const seen = new Set();
    for (const a of document.querySelectorAll('[selenium-id="BundleCoverItem"]')) {
      if (!G.isSiteElement(a)) continue;
      const slug = G.slugFromHref(a.getAttribute("href"));
      if (!slug || slug === currentSlug || seen.has(slug)) continue;
      seen.add(slug);
      out.push({ slug, title: (a.getAttribute("title") || "").trim().slice(0, 140) || slug.replace(/_/g, " ") });
    }
    return out;
  }

  const INCLUDES_RE = /^(?:this (?:pack|bundle|collection) )?(?:includes|contains)\b|^(?:pack|bundle|collection) contents?\b/i;

  /**
   * The games a pack / bundle page says it contains, by slug (never the
   * current game). Heuristic — found by the heading ("Includes", "Contains…")
   * rather than a stable hook, because the pack layout has not been
   * inspected on the live site. Returns [] when no such section is found.
   * @param {string} [currentSlug]
   * @returns {string[]}
   */
  function bundleSlugs(currentSlug = "") {
    const covers = readBundleItems(currentSlug);
    if (covers.length) return covers.map((c) => c.slug);
    for (const h of document.querySelectorAll("h2, h3, h4, .title__underline-text, [class*='title']")) {
      if (h.children.length || !G.isSiteElement(h)) continue;
      const t = text(h);
      if (t.length > 60 || !INCLUDES_RE.test(t)) continue;
      const box = h.closest("section, [class*='layout-container'], [class*='content-summary-item']") || h.parentElement?.parentElement;
      if (!box) continue;
      const slugs = new Set();
      for (const a of box.querySelectorAll('a[href*="/game/"]')) {
        const slug = G.slugFromHref(a.getAttribute("href"));
        if (slug && slug !== currentSlug) slugs.add(slug);
      }
      if (slugs.size) return [...slugs];
    }
    return [];
  }

  /* ---------------- reviews ---------------- */

  /** @returns {Array<{ el: Element, stars: number, verified: boolean }>} */
  function readReviews() {
    return Array.from(document.querySelectorAll('[selenium-id="ReviewsList"] article.review__item'))
      .filter(G.isSiteElement)
      .map((el) => ({
        el,
        stars: el.querySelectorAll(".review__stars .rati__star.is-full").length,
        verified: !!el.querySelector(".review__profile-verified-owner"),
      }));
  }

  /** Where the review filter bar goes: just above the first review. */
  function reviewsMount() {
    const first = document.querySelector('[selenium-id="ReviewsList"] article.review__item');
    return first?.parentElement || null;
  }

  /* ---------------- catalog ---------------- */

  /**
   * Catalog / home tiles. `el` is the grid item (the <product-tile> element
   * when there is one) — the thing CSS `order`/`display` should act on.
   * @param {ParentNode} [root]
   * @returns {Array<{ el: HTMLElement, anchor: HTMLAnchorElement, slug: string }>}
   */
  function catalogTiles(root = document) {
    /** @type {Array<{ el: HTMLElement, anchor: HTMLAnchorElement, slug: string }>} */
    const out = [];
    const seen = new Set();
    for (const a of root.querySelectorAll('a.product-tile[href*="/game/"], product-tile a[href*="/game/"]')) {
      if (!G.isSiteElement(a) || a.closest(".menu-v3, header")) continue;
      const slug = G.slugFromHref(a.getAttribute("href"));
      if (!slug || seen.has(a)) continue;
      seen.add(a);
      out.push({
        el: /** @type {HTMLElement} */ (a.closest("product-tile") || a),
        anchor: /** @type {HTMLAnchorElement} */ (a),
        slug,
      });
    }
    return out;
  }

  /**
   * How many links to games the page's own content has, whatever they look
   * like. What tells "the tiles were renamed" from "nothing to show".
   */
  function gameLinkCount() {
    const root = G.pageType() === "wishlist" ? document.querySelector(".account__products") : document;
    if (!root) return 0;
    return G.findCards(root, { includeProcessed: true }).filter((a) => !a.closest(".menu-v3, header, footer")).length;
  }

  /** The grid that holds the catalog tiles, or null. */
  function catalogGrid() {
    const sel = document.querySelector(".paginated-products-grid");
    if (sel) return /** @type {HTMLElement} */ (sel);
    const first = catalogTiles()[0];
    return first?.el.parentElement || null;
  }

  /**
   * @param {{ el: Element, anchor: Element, slug: string }} tile
   * @returns {{ slug: string, title: string, discountPct: number, price: number | null, basePrice: number | null, currency: string | null, owned: boolean }}
   */
  function readTile(tile) {
    const code = pageCurrencyCode();
    const t = tile.el;
    const discount = text(t.querySelector("price-discount")).match(/(\d{1,2})\s*%/);
    const final = priceOf(t.querySelector("price-value .final-value, .final-value"), code);
    const base = priceOf(t.querySelector("price-value .base-value, .base-value"), code);
    // <product-title> first: the #productTileGameTitle wrapper around it also holds
    // the tile's labels ("IN LIBRARY", "NEW"), which are not part of the name.
    const titleEl = t.querySelector("product-title") || t.querySelector("#productTileGameTitle, [selenium-id='productTileGameTitle']");
    return {
      slug: tile.slug,
      title: text(titleEl),
      discountPct: discount ? parseInt(discount[1], 10) : 0,
      price: final ? final.value : null,
      basePrice: base ? base.value : null,
      currency: final?.currency || code,
      owned: !!t.querySelector(".product-label--owned"),
    };
  }

  /* ---------------- wishlist ---------------- */

  /** Real wishlist rows only (never the header menu's tiles). */
  function wishlistRows() {
    return Array.from(document.querySelectorAll(".product-row--wishlist")).filter(G.isSiteElement);
  }

  /**
   * Is every game of the wishlist on the page right now? Only then may a game
   * that is missing be forgotten. A pager, a filter or page number in the
   * address, or text in any search box means there may be more; when in doubt
   * the answer is no, and nothing is forgotten.
   */
  function wishlistIsWhole() {
    return wishlistRows().length > 0 && nothingHidden();
  }

  /** The list was drawn and has no game in it (asked only after waiting for it to load). */
  function wishlistIsEmpty() {
    const list = document.querySelector(".account__products");
    return !!list && G.isSiteElement(list) && shown(list) && !wishlistRows().length && !list.querySelector('a[href*="/game/"], [class*="spinner"], [class*="loading"]') && nothingHidden();
  }

  function nothingHidden() {
    if (location.search || location.hash.length > 1) return false;
    const pager = Array.from(document.querySelectorAll('[class*="pagination"], [class*="pagin-"], [class*="load-more"]')).some((e) => G.isSiteElement(e) && shown(e));
    const search = Array.from(document.querySelectorAll('input[type="text"], input[type="search"], input:not([type])')).some(
      (e) => G.isSiteElement(e) && /** @type {HTMLInputElement} */ (e).value.trim() !== ""
    );
    return !pager && !search;
  }

  /** The list container the rows live in, or null. */
  function wishlistList() {
    const first = wishlistRows()[0];
    return (first?.closest(".list-inner") || document.querySelector(".account__products .list-inner")) ?? null;
  }

  /**
   * @param {Element} row
   * @returns {{
   *   slug: string | null, title: string, price: number | null, currency: string | null,
   *   discountPct: number, owned: boolean, tba: boolean, free: boolean, inCart: boolean,
   *   release: string, el: Element
   * }}
   */
  function readWishlistRow(row) {
    const code = pageCurrencyCode();
    const link = row.querySelector("a.product-row__link");
    const priceEl = row.querySelector(".product-state__price");
    const price = priceEl && shown(priceEl) ? priceOf(priceEl, code) : null;
    const discEl = row.querySelector(".product-state__discount");
    const disc = discEl && shown(discEl) ? text(discEl).match(/(\d{1,2})/) : null;
    return {
      el: row.closest(".product-row-wrapper") || row,
      slug: G.slugFromHref(link?.getAttribute("href")),
      title: text(row.querySelector(".product-row__title")),
      price: price ? price.value : null,
      currency: price?.currency || code,
      discountPct: disc ? parseInt(disc[1], 10) : 0,
      owned: shown(row.querySelector(".product-state__is-owned")),
      tba: shown(row.querySelector(".product-state__is-tba")),
      free: shown(row.querySelector(".product-state__is-free")),
      inCart: shown(row.querySelector(".product-status__in-cart")),
      release: text(row.querySelector(".product-row__date")),
    };
  }

  /* ---------------- home: big-sale banner ---------------- */

  const SALE_RE =
    /\b(?:(?:spring|summer|autumn|fall|winter|halloween|black friday|publisher|mega|lunar new year|christmas)\s+sale|festival)\b|\bdeals up to\s*-?\d+%/i;

  /**
   * Headline text of a store-wide sale, if the home page is advertising one
   * ("8000+ deals up to -95%", "Autumn Sale"). A heuristic — GOG has no
   * machine-readable "a sale is on" flag we know of.
   * @returns {string | null}
   */
  function homeSaleBanner() {
    for (const el of document.querySelectorAll("h1, h2, h3, [class*='hero'] *, [class*='banner'] *")) {
      if (el.children.length || !G.isSiteElement(el)) continue;
      const t = text(el);
      if (t.length >= 4 && t.length <= 80 && SALE_RE.test(t)) return t;
    }
    return null;
  }

  Object.assign(G, {
    numberFromText,
    priceOf,
    isLoggedIn,
    isGameOwned,
    readGamePrices,
    askingPrice,
    shownPrice,
    offerPrice,
    promoEndRaw,
    readLanguages,
    readRating,
    readCriticsPct,
    readTimeToBeat,
    readProductTags,
    readReleaseYear,
    readReleaseDate,
    readProductId,
    readGameFacts,
    readSystems,
    readFeatures,
    readGoodies,
    readEditions,
    readOfflineCaveats,
    notesSayOnline,
    bundleSlugs,
    readBundleItems,
    readReviews,
    reviewsMount,
    catalogTiles,
    gameLinkCount,
    catalogGrid,
    readTile,
    wishlistRows,
    wishlistIsWhole,
    wishlistIsEmpty,
    wishlistList,
    readWishlistRow,
    homeSaleBanner,
  });
})();
