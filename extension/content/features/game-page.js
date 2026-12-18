/**
 * GOG+ game-page feature: the "GOG Enhancer insights" panel on a game's own
 * page — price history + sparkline, refund-window timer, price alerts,
 * ITAD compare, tags/notes — plus the two things that only ever run on a
 * game page: recording a price-history snapshot and detecting the real
 * genre from the page's own "Genre:" field (see lib/genres.js's doc
 * comment for why only Horror/Role-playing/Strategy are trusted from it).
 * Pulled out of the former single-file content.js during the v2.8.0
 * module split.
 */
// @ts-check

(() => {
  "use strict";

  const state = window.GOGPlusContentState;
  const { escapeHtml } = window.GOGPlusDomSafety;
  const { symbolFor } = window.GOGPlusCurrencyFormat;
  const { mapGenreLabel } = window.GOGPlusGenres;
  const { debounce, gameTitleFromPage, slugFromLocation } = window.GOGPlusContentUtils;

  // Sample the dominant color from a cover image (downscaled for speed).
  // Returns null on CORS rejection or load failure — caller should fall back
  // to the theme accent. Pulls the AVERAGE of opaque pixels which works well
  // for game covers with unified palettes.
  function sampleDominantColor(url) {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const W = 40, H = 40;
          const canvas = document.createElement("canvas");
          canvas.width = W;
          canvas.height = H;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(img, 0, 0, W, H);
          const data = ctx.getImageData(0, 0, W, H).data;
          let r = 0, g = 0, b = 0, count = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] < 128) continue;
            r += data[i];
            g += data[i + 1];
            b += data[i + 2];
            count++;
          }
          if (!count) return resolve(null);
          resolve({
            r: Math.round(r / count),
            g: Math.round(g / count),
            b: Math.round(b / count),
          });
        } catch (_) {
          // Tainted canvas (CORS blocked) — bail silently.
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }

  // Session-scoped memoization keyed by cover URL (effectively per-slug,
  // since a game's og:image is stable) — avoids re-decoding + re-sampling
  // the same cover into a canvas every time its game panel is rebuilt (e.g.
  // navigating away and back to a game already visited this session).
  const dominantColorCache = new Map(); // url -> Promise<{r,g,b} | null>
  function sampleDominantColorCached(url) {
    if (!dominantColorCache.has(url)) {
      dominantColorCache.set(url, sampleDominantColor(url));
    }
    return dominantColorCache.get(url);
  }


  // Reads the real genre(s) for the CURRENT game page's "Genre:" row and maps
  // the first recognized one to a card-theming bucket via mapGenreLabel().
  // Class-name agnostic on purpose: GOG is an Angular SPA and its markup
  // shifts between releases, so instead of a specific selector we hunt for
  // the literal "Genre:" text label and read the anchors in its row. Returns
  // null if no label or no mappable genre is found — callers should fall
  // back to GENRE_PATTERNS (matchGenrePattern()).
  function detectGameGenreBucket() {
    // The site's own genre hook, when it's there, is exact.
    for (const label of window.GOGPlusGogDom.genreLabels() || []) {
      const bucket = mapGenreLabel(label);
      if (bucket) return bucket;
    }
    const root = window.GOGPlusGogDom.spaRoot();
    if (!root) return null;
    const labelRe = /^genres?:?$/i;
    const candidates = root.querySelectorAll("dt, dd, span, div, td, th, strong, b, p, li");
    let labelEl = null;
    for (const el of candidates) {
      if (el.children.length > 0) continue; // leaf nodes only — the label itself has no nested links
      if (labelRe.test((el.textContent || "").trim())) {
        labelEl = el;
        break;
      }
    }
    if (!labelEl) return null;

    // Walk up a few levels to the row containing the label, then read every
    // anchor's TEXT in that row (not its href — GOG's genre-link URL scheme
    // isn't consistent enough across pages to match on reliably). Stop at
    // the first ancestor that has any links, so we don't spill into an
    // unrelated section further up the tree.
    let row = labelEl.parentElement;
    for (let hops = 0; row && hops < 3; hops++, row = row.parentElement) {
      const links = row.querySelectorAll("a");
      if (!links.length) continue;
      for (const a of links) {
        const bucket = mapGenreLabel(a.textContent);
        if (bucket) return bucket;
      }
      break;
    }
    return null;
  }

  // Caches the detected genre bucket for `slug` the first time we see it —
  // cheap no-op on subsequent processAll() passes for the same game (the
  // DOM scan only runs once per slug, not once per mutation tick).
  async function maybeRecordGameGenre(slug) {
    if (state.settings.gameGenres && state.settings.gameGenres[slug]) return;
    const bucket = detectGameGenreBucket();
    if (!bucket) return;
    const cur = { ...(state.settings.gameGenres || {}), [slug]: bucket };
    state.settings.gameGenres = cur;
    await window.GOGPlusStorage.set({ gameGenres: cur });
  }

  /* ============== game page enhancements ============== */

  async function enhanceGamePage() {
    const slug = slugFromLocation();
    if (!slug) return;
    if (!window.GOGPlusGogDom.hasProductContent()) return;

    await Promise.all([
      maybeRecordPriceHistory(slug),
      maybeRecordGameGenre(slug),
      window.GOGPlusKnowledge?.recordGameFacts(slug),
      ensureGamePagePanel(slug),
    ]);
  }

  async function maybeRecordPriceHistory(slug) {
    if (!state.settings.priceHistoryTracking) return;
    // No price we are sure of, no record: a wrong price is worse than a gap.
    const price = window.GOGPlusGogDom.askingPrice();
    if (price !== null) {
      // The struck-through list price (when the page shows one) is kept with
      // the snapshot — it is what lets the deal check tell a sale from a
      // permanent price.
      const base = window.GOGPlusGogDom.readGamePrices?.().base ?? undefined;
      await window.GOGPlusPriceHistory.record(slug, price, state.pageCurrency.code, base);
    }
  }

  async function ensureGamePagePanel(slug) {
    const existing = document.getElementById("gog-plus-gamepanel");
    if (existing?.dataset.slug === slug) return;
    existing?.remove();

    const anchor = window.GOGPlusGogDom.gamePageAnchor()?.el;
    if (!anchor) return;

    const panel = document.createElement("aside");
    panel.id = "gog-plus-gamepanel";
    panel.className = "gog-plus-gamepanel";
    panel.dataset.slug = slug;
    // Hero blur: use the page's og:image (the cover art) as a heavily-blurred
    // backdrop on the panel. Only http(s) URLs to avoid mixed-content issues.
    const heroUrl = document
      .querySelector('meta[property="og:image"]')
      ?.getAttribute("content");
    if (heroUrl && window.GOGPlusValidate?.isGogImageUrl(heroUrl)) {
      panel.style.setProperty("--gp-hero-url", `url("${heroUrl.replace(/"/g, "")}")`);
      panel.classList.add("gog-plus-gamepanel--has-hero");
      // Spotify-style accent: sample the dominant color from the cover and
      // use it to tint the panel border + header pill. Async, best-effort —
      // CORS-blocked images quietly fail and we just keep the theme accent.
      sampleDominantColorCached(heroUrl).then((color) => {
        if (!color) return;
        panel.style.setProperty(
          "--gp-hero-accent",
          `rgb(${color.r}, ${color.g}, ${color.b})`
        );
        panel.classList.add("gog-plus-gamepanel--has-hero-accent");
      });
    }
    panel.innerHTML = `
      <header class="gog-plus-gp-header">
        <span class="gog-plus-gp-title">GOG Enhancer insights</span>
        <span class="gog-plus-gp-pill">★</span>
      </header>
      <div class="gog-plus-gp-body" id="gog-plus-gp-body"></div>
    `;
    // Mounted AFTER the whole product block, not inside it: the title sits in
    // a container whose sibling is the buy box (price / Add to cart), and a
    // panel in between pushed the buy box ~1,600px down the page (checked on
    // the live site 2026-11-10).
    const mount = anchor.closest(".layout-container") || anchor;
    mount.parentElement?.insertBefore(panel, mount.nextSibling);

    const body = panel.querySelector("#gog-plus-gp-body");
    const Chrome = window.GOGPlusPanelChrome;
    const Extras = window.GOGPlusGameExtras;
    const s = state.settings;

    // Every section has a stable id: the user's collapse state and drag order
    // are saved by it (see content/features/panel-chrome.js). A section that
    // throws is skipped — the rest of the panel still renders.
    /** @type {Array<[string, () => Promise<HTMLElement | null> | HTMLElement | null | undefined]>} */
    const sections = [
      ["verdict", () => (s.priceHistoryTracking ? Extras?.renderVerdictSection(slug) : null)],
      ["deal", () => Extras?.renderDealSection(slug)],
      ["facts", () => Extras?.renderFactsSection(slug)],
      ["history", () => (s.priceHistoryTracking ? renderPriceHistorySection(slug) : null)],
      ["compare", () => (s.priceCompareTable ? renderPriceCompareSection(slug) : null)],
      ["sysreq", () => (s.sysReqCheck ? renderSysReqSection() : null)],
      ["refund", () => (s.refundTimer ? renderRefundSection(slug) : null)],
      ["alert", () => renderPriceAlertSection(slug)],
      ["library", () => Extras?.renderLibrarySection(slug)],
      [
        "links",
        () => (s.openInLinks && Extras ? Extras.renderLinksSection(slug) : s.itadCompare ? renderItadSection(slug) : null),
      ],
      ["tags", () => (s.customTags ? renderTagsSection(slug) : null)],
    ];
    for (const [id, build] of sections) {
      let node = null;
      try {
        node = await build();
      } catch (e) {
        window.GOGPlusContentUtils?.log(`panel section "${id}" failed`, e);
      }
      if (!node) continue;
      Chrome?.decorate(node, id);
      body.appendChild(node);
    }
    // If something on this page stopped working (the site changed its markup),
    // say so here instead of failing silently.
    const broken = Object.keys(state.failures || {});
    if (broken.length) {
      const note = document.createElement("p");
      note.className = "gog-plus-gp-muted gog-plus-gp-health";
      note.setAttribute("role", "status");
      note.textContent = `${broken.length === 1 ? "One feature" : `${broken.length} features`} couldn't run on this page (${broken.slice(0, 3).join(", ")}). Advanced Options → "Check this page" shows why.`;
      body.appendChild(note);
    }
    Chrome?.applyOrder(body);
    Chrome?.addHeaderTools(panel);
    Chrome?.applyPanelMode(panel);
  }

  // Convert one history entry to a target currency via the USD rate matrix.
  // Returns null if either rate is missing: a number in another currency must
  // not end up on the same scale.
  function normalizeEntryToCurrency(e, targetCur) {
    if (!e || !targetCur || e.c === targetCur) return e;
    const srcRate = e.c === "USD" ? 1 : state.settings.rates[e.c];
    const tgtRate = targetCur === "USD" ? 1 : state.settings.rates[targetCur];
    if (!srcRate || !tgtRate) return null;
    // Same VAT estimate as the converted price next to the buy button, so the
    // panel and the page show one figure for one price.
    const s = state.settings;
    const tax = s.taxEstimator && s.vatPercent > 0 ? 1 + s.vatPercent / 100 : 1;
    return { ...e, p: (e.p / srcRate) * tgtRate * tax, c: targetCur, _origP: e.p, _origC: e.c };
  }

  async function renderPriceHistorySection(slug) {
    const wrap = document.createElement("section");
    wrap.className = "gog-plus-gp-section";
    const rawStats = await window.GOGPlusPriceHistory.stats(slug);
    if (!rawStats) {
      wrap.innerHTML = `
        <h3>Price history</h3>
        <p class="gog-plus-gp-muted">No history yet — we'll start tracking from this visit.</p>`;
      return wrap;
    }
    const rawEntries = await window.GOGPlusPriceHistory.get(slug);

    // Normalize every snapshot to the user's target currency (falling back to
    // the latest snapshot's currency if no target is set). Stops mixed-currency
    // sparklines when the user has changed targetCurrency mid-tracking.
    const wantedCur =
      state.settings.targetCurrency && state.settings.targetCurrency !== "none"
        ? state.settings.targetCurrency
        : rawStats.currency;
    const converted = rawEntries.map((e) => normalizeEntryToCurrency(e, wantedCur));
    // Without a rate for the latest price, show its own currency instead.
    const displayCur = converted[converted.length - 1] ? wantedCur : rawStats.currency;
    const entries = (displayCur === wantedCur ? converted : window.GOGPlusHistoryCore.comparable(rawEntries)).filter(Boolean);
    const prices = entries.map((e) => e.p);
    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    const stats = {
      count: entries.length,
      min: { price: minP, date: entries[prices.indexOf(minP)].d },
      max: { price: maxP, date: entries[prices.indexOf(maxP)].d },
      avg: prices.reduce((a, b) => a + b, 0) / entries.length,
      first: entries[0],
      latest: entries[entries.length - 1],
      currency: displayCur,
    };
    const sym = escapeHtml(symbolFor(stats.currency));
    const lowest =`${sym}${stats.min.price.toFixed(2)}`;
    const current = `${sym}${stats.latest.p.toFixed(2)}`;
    const since = escapeHtml(stats.first.d);
    const isAtLow = stats.latest.p === stats.min.price;
    const cheer = isAtLow && stats.count >= 3
      ? `<div class="gog-plus-allmtl-cheer" role="status">
           <span class="gog-plus-allmtl-dot"></span>
           Lowest price you have seen here since ${since}
         </div>`
      : "";
    wrap.innerHTML = `
      <h3>Price history <span class="gog-plus-gp-since">since ${since}</span></h3>
      ${stats.currency === rawStats.currency ? "" : `<p class="gog-plus-gp-muted">Shown in ${escapeHtml(stats.currency)}, converted from GOG's price at today's rate.</p>`}
      ${cheer}
      <div class="gog-plus-pricestat-grid">
        <div class="gog-plus-pricestat">
          <span class="gog-plus-pricestat-label">Current</span>
          <span class="gog-plus-pricestat-value ${isAtLow ? "is-low" : ""}">${current}</span>
        </div>
        <div class="gog-plus-pricestat">
          <span class="gog-plus-pricestat-label">Lowest seen by you</span>
          <span class="gog-plus-pricestat-value">${lowest}</span>
        </div>
        <div class="gog-plus-pricestat">
          <span class="gog-plus-pricestat-label">Average</span>
          <span class="gog-plus-pricestat-value">${sym}${stats.avg.toFixed(2)}</span>
        </div>
        <div class="gog-plus-pricestat">
          <span class="gog-plus-pricestat-label">Snapshots</span>
          <span class="gog-plus-pricestat-value">${stats.count}</span>
        </div>
      </div>
      ${renderSparkline(entries, stats, slug)}
    `;
    return wrap;
  }

  // Cross-store comparison table (CheapShark) — renders synchronously with a
  // "checking…" placeholder, then fills in once the fetch resolves. Returns
  // null (nothing appended) only when there's no usable game title to search
  // for; a failed/empty fetch still renders the section with a friendly
  // no-results message rather than disappearing.
  /**
   * @param {string} slug
   * @returns {HTMLElement | null}
   */
  function renderPriceCompareSection(slug) {
    const title = gameTitleFromPage();
    if (!title) return null;

    const wrap = document.createElement("section");
    wrap.className = "gog-plus-gp-section";
    wrap.innerHTML = `
      <h3>Compare prices <span class="gog-plus-gp-since">via CheapShark</span></h3>
      <p class="gog-plus-gp-muted" id="gog-plus-compare-status">Checking other stores…</p>
      <div id="gog-plus-compare-list" class="gog-plus-compare-list"></div>
    `;

    window.GOGPlusPriceCompare.fetchLowestEver(slug, title)
      .then((/** @type {{ price: number, at: number } | null} */ low) => {
        if (!low) return;
        const p = document.createElement("p");
        p.className = "gog-plus-gp-muted gog-plus-compare-low";
        const when = new Date(low.at).toLocaleDateString(undefined, { month: "short", year: "numeric" });
        p.textContent = `Lowest ever in the stores CheapShark tracks: $${low.price.toFixed(2)} (${when})`;
        wrap.appendChild(p);
      })
      .catch(() => {});

    window.GOGPlusPriceCompare.fetchDeals(title)
      .then((deals) => {
        const status = wrap.querySelector("#gog-plus-compare-status");
        const list = wrap.querySelector("#gog-plus-compare-list");
        if (!deals.length) {
          if (status) status.textContent = "No comparable listings found right now.";
          return;
        }
        status?.remove();
        const targetCur =
          state.settings.targetCurrency && state.settings.targetCurrency !== "none"
            ? state.settings.targetCurrency
            : "USD";
        const rate = targetCur === "USD" ? 1 : state.settings.rates?.[targetCur];
        const sym = escapeHtml(symbolFor(rate ? targetCur : "USD"));
        list.innerHTML = deals
          .slice(0, 6)
          .map((d) => {
            const shown = rate ? d.price * rate : d.price;
            return `
              <a class="gog-plus-compare-row" href="${escapeHtml(/^https:\/\//.test(String(d.url)) ? d.url : "#")}" target="_blank" rel="noopener noreferrer">
                <span class="gog-plus-compare-store">${escapeHtml(d.storeName)}</span>
                <span class="gog-plus-compare-price${d.isOnSale ? " is-sale" : ""}">${sym}${shown.toFixed(2)}</span>
                ${d.isOnSale && d.savingsPct > 0 ? `<span class="gog-plus-compare-savings">-${d.savingsPct}%</span>` : ""}
              </a>`;
          })
          .join("");
      })
      .catch(() => {
        const status = wrap.querySelector("#gog-plus-compare-status");
        if (status) status.textContent = "Couldn't reach the comparison service.";
      });

    return wrap;
  }

  const SYSREQ_STATUS_TEXT = {
    ok: "✓ this device meets it",
    below: "✗ this device falls short",
    maybe: "~ might fall short (the browser reports a rounded-down figure)",
    unknown: "? can't tell from the browser",
  };

  // Requirements check. By default RAM only, against navigator.deviceMemory —
  // see lib/sysreq.js for why the browser can't (and this doesn't pretend to)
  // see the CPU or GPU. If the user described their own machine (My PC in
  // Advanced Options), memory and disk space are compared exactly against it
  // and the OS / processor / graphics requirements are listed beside what
  // they typed — never judged. Returns null when the page has nothing to compare.
  /** @returns {HTMLElement | null} */
  function renderSysReqSection() {
    // The site's own requirements table is exact; fall back to reading the
    // page text only if it isn't there.
    const table = window.GOGPlusGogDom.readSystemRequirements();
    let req = table ? window.GOGPlusSysReq.fromTable(table) : null;
    if (!req) {
      const root = /** @type {HTMLElement} */ (window.GOGPlusGogDom.spaRoot());
      req = window.GOGPlusSysReq.parseRequirements(root.innerText || root.textContent || "");
    }
    const pc = state.settings.myPc;
    const profileRows = table && pc ? window.GOGPlusSysReq.compareProfile(table, pc) : [];
    if (!req && !profileRows.length) return null;
    const reported = /** @type {any} */ (navigator).deviceMemory ?? null;
    // An exact figure the user typed beats the browser's rounded one.
    const rows = req && !pc?.ramGB ? window.GOGPlusSysReq.summarize(req, reported) : [];
    if (!rows.length && !profileRows.length) return null;

    const wrap = document.createElement("section");
    wrap.className = "gog-plus-gp-section";
    const h3 = document.createElement("h3");
    h3.textContent = "System check ";
    const since = document.createElement("span");
    since.className = "gog-plus-gp-since";
    since.textContent = profileRows.length ? "your PC profile" : "RAM only";
    h3.appendChild(since);
    wrap.appendChild(h3);

    for (const row of rows) {
      const p = document.createElement("p");
      p.className = `gog-plus-sysreq-row is-${row.status}`;
      p.textContent = `${row.label}: ${row.requiredGB} GB — ${SYSREQ_STATUS_TEXT[row.status]}`;
      wrap.appendChild(p);
    }
    for (const row of profileRows) {
      const p = document.createElement("p");
      p.className = `gog-plus-sysreq-row is-${row.status === "info" ? "unknown" : row.status}`;
      const verdict = row.status === "ok" ? "✓" : row.status === "below" ? "✗" : "compare yourself";
      p.textContent = `${row.tier} ${row.item}: needs ${row.required} — yours: ${row.yours} ${row.status === "info" ? `(${verdict})` : verdict}`;
      wrap.appendChild(p);
    }
    const note = document.createElement("p");
    note.className = "gog-plus-gp-muted";
    if (profileRows.length) {
      note.textContent = "Compared with the machine you described in Advanced Options. Processor, graphics card and OS are shown side by side, not judged.";
    } else {
      note.textContent =
        reported === null
          ? "This browser doesn't report how much memory the device has."
          : `This browser reports ${reported >= 8 ? "at least" : "about"} ${reported} GB (browsers round this figure and can't see your CPU or GPU).`;
    }
    wrap.appendChild(note);
    return wrap;
  }

  function renderSparkline(entries, stats, slug) {
    if (!entries || entries.length < 2) {
      return `<p class="gog-plus-gp-muted gog-plus-spark-empty">Need at least 2 snapshots for a chart — keep visiting!</p>`;
    }
    const W = 320;
    const H = 80;
    const PAD_X = 6;
    const PAD_Y = 10;
    const prices = entries.map((e) => e.p);
    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    const rangeP = maxP - minP || 1;
    const innerW = W - PAD_X * 2;
    const innerH = H - PAD_Y * 2;
    // The x axis is time: a price that held for months takes months of width.
    // Dates come from storage, so fall back to even spacing if one isn't a day.
    const t = entries.map((e) => Date.parse(`${e.d}T00:00:00Z`));
    const lastSeen = Date.parse(`${entries[entries.length - 1].l || entries[entries.length - 1].d}T00:00:00Z`);
    const span = lastSeen - t[0];
    const dated = span > 0 && t.every((v, i) => Number.isFinite(v) && (i === 0 || v >= t[i - 1]) && v <= lastSeen);
    const points = entries.map((e, i) => {
      const x = PAD_X + (dated ? (t[i] - t[0]) / span : i / (entries.length - 1)) * innerW;
      const y = PAD_Y + innerH - ((e.p - minP) / rangeP) * innerH;
      return [x, y];
    });
    // Steps, not slopes: the price was one number until the day it was another.
    const endX = (W - PAD_X).toFixed(1);
    const linePath = `${points.map(([x, y], i) => (i === 0 ? `M${x.toFixed(1)},${y.toFixed(1)}` : `H${x.toFixed(1)} V${y.toFixed(1)}`)).join(" ")} H${endX}`;
    const areaPath = `${linePath} V${(H - PAD_Y).toFixed(1)} H${points[0][0].toFixed(1)} Z`;
    const minIdx = prices.indexOf(minP);
    const lastIdx = points.length - 1;
    const sym = escapeHtml(symbolFor(stats.currency));
    // Dates come from storage (a backup or sync file can put anything there) and
    // end up inside an attribute that the tooltip renders: allow only a real day.
    const dd = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(String(d)) ? String(d) : "");
    const gradId = `gpSparkFill-${String(slug).replace(/[^a-z0-9_-]/gi, "")}`;

    // Detect ≥30% drops between consecutive snapshots — these are likely sale events
    const saleMarkers = [];
    for (let i = 1; i < entries.length; i++) {
      const prev = entries[i - 1].p;
      const curr = entries[i].p;
      if (prev > 0 && (prev - curr) / prev >= 0.3) {
        const dropPct = Math.round(((prev - curr) / prev) * 100);
        saleMarkers.push({
          x: points[i][0],
          tip: `<strong>-${dropPct}% drop</strong><br>${sym}${prev.toFixed(2)} → ${sym}${curr.toFixed(2)}<br>${dd(entries[i].d)}`,
        });
      }
    }
    // Sale periods are shaded; the usual sale price is a dashed line across.
    const sales = window.GOGPlusHistoryCore.saleStats(entries);
    const xAt = (/** @type {number} */ i) => (i < points.length ? points[i][0] : W - PAD_X);
    const saleShades = sales.runs.map((r) => {
      const x0 = xAt(r.from);
      const x1 = Math.max(xAt(r.to + 1), x0 + 2);
      const tip = `<strong>Sale period</strong><br>${dd(entries[r.from].d)} · ${sym}${r.low.toFixed(2)}`;
      return `<rect class="gog-plus-spark-sale" x="${x0.toFixed(1)}" y="${PAD_Y}" width="${(x1 - x0).toFixed(1)}" height="${H - PAD_Y * 2}" data-gog-plus-tip="${tip}"/>`;
    }).join("");
    const usualY = sales.usual === null ? null : PAD_Y + innerH - ((sales.usual - minP) / rangeP) * innerH;
    const usualLine = usualY === null ? "" : `<line class="gog-plus-spark-usual" x1="${PAD_X}" x2="${W - PAD_X}" y1="${usualY.toFixed(1)}" y2="${usualY.toFixed(1)}" stroke-dasharray="4,3"/>`;
    const saleLines = saleMarkers.map((m) => `
      <line x1="${m.x.toFixed(1)}" y1="${PAD_Y}" x2="${m.x.toFixed(1)}" y2="${H - PAD_Y}"
        stroke="#5cff9d" stroke-width="1" stroke-dasharray="2,2" opacity="0.55"/>
      <circle cx="${m.x.toFixed(1)}" cy="4" r="3" fill="#5cff9d" stroke="#0a0612" stroke-width="1"
        data-gog-plus-tip="${m.tip}" style="cursor: help;"/>
    `).join("");

    // Invisible larger hover targets on every data point — must render BEFORE the
    // colored marker circles so the named circles win the hit test at their position.
    const hoverDots = entries.map((e, i) => {
      const [x, y] = points[i];
      const tip = `<strong>${sym}${e.p.toFixed(2)}</strong><br>${dd(e.d)}`;
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7" fill="transparent" data-gog-plus-tip="${tip}" style="cursor: crosshair;"/>`;
    }).join("");

    return `
      <div class="gog-plus-spark">
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Price history sparkline">
          <defs>
            <linearGradient id="${gradId}" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stop-color="#c64fff" stop-opacity="0.5"/>
              <stop offset="100%" stop-color="#c64fff" stop-opacity="0"/>
            </linearGradient>
          </defs>
          ${saleShades}
          <path d="${areaPath}" fill="url(#${gradId})"/>
          ${usualLine}
          <path d="${linePath}" fill="none" stroke="#00f0ff" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/>
          ${saleLines}
          ${hoverDots}
          <circle cx="${points[minIdx][0].toFixed(1)}" cy="${points[minIdx][1].toFixed(1)}" r="3.5" fill="#5cff9d" stroke="#0a0612" stroke-width="1.5"
            data-gog-plus-tip="<strong>Lowest seen by you</strong><br>${sym}${minP.toFixed(2)} on ${dd(entries[minIdx].d)}" style="cursor: help;"/>
          <circle cx="${points[lastIdx][0].toFixed(1)}" cy="${points[lastIdx][1].toFixed(1)}" r="3.5" fill="#c64fff" stroke="#0a0612" stroke-width="1.5"
            data-gog-plus-tip="<strong>Latest</strong><br>${sym}${entries[lastIdx].p.toFixed(2)} on ${dd(entries[lastIdx].d)}" style="cursor: help;"/>
        </svg>
        <div class="gog-plus-spark-legend">
          <span><i class="dot dot-low"></i>Lowest seen by you</span>
          <span><i class="dot dot-now"></i>Latest</span>
          ${saleMarkers.length ? `<span><i class="dot dot-sale"></i>Sale (-30%+)</span>` : ""}
          ${sales.runs.length ? `<span><i class="dot dot-period"></i>Sale period</span>` : ""}
          ${sales.usual !== null ? `<span><i class="dot dot-usual"></i>Usual sale price</span>` : ""}
        </div>
        ${sales.usual === null ? "" : `<p class="gog-plus-gp-muted gog-plus-spark-usual-note">${
          sales.runs.length === 1
            ? `Usual sale price: ${sym}${sales.usual.toFixed(2)}, the low of the one sale you saw.`
            : `Usual sale price: ${sym}${sales.usual.toFixed(2)}, the typical low of the ${sales.runs.length} sales you saw.`
        }</p>`}
        <details class="gog-plus-currencies">
          <summary>Show these prices as a table</summary>
          <table class="gog-plus-currencies-table">
            <thead><tr><th scope="col">First seen</th><th scope="col">Price</th></tr></thead>
            <tbody>${entries.map((e) => `<tr><th scope="row">${dd(e.d)}</th><td>${sym}${e.p.toFixed(2)}</td></tr>`).reverse().join("")}</tbody>
          </table>
        </details>
      </div>
    `;
  }

  async function renderRefundSection(slug) {
    const { purchaseLog = {} } = await window.GOGPlusStorage.get({ purchaseLog: {} });
    const entry = window.GOGPlusPurchases.normalizePurchaseEntry(purchaseLog[slug]);
    const purchased = entry?.date || "";
    const purchasedCur =
      entry?.currency ||
      (state.settings.targetCurrency && state.settings.targetCurrency !== "none"
        ? state.settings.targetCurrency
        : state.pageCurrency.code || "USD");
    const sym = escapeHtml(symbolFor(purchasedCur));
    // Local calendar day (not UTC), so "today" is pickable right after local midnight.
    const now0 = new Date();
    const today = `${now0.getFullYear()}-${String(now0.getMonth() + 1).padStart(2, "0")}-${String(now0.getDate()).padStart(2, "0")}`;
    const wrap = document.createElement("section");
    wrap.className = "gog-plus-gp-section";
    wrap.innerHTML = `
      <h3>Refund window</h3>
      <p class="gog-plus-gp-muted">
        Mark when you bought this and we'll count down GOG's 30-day refund window.
      </p>
      <div class="gog-plus-refund-row">
        <label for="gog-plus-purchase-date">Purchased on</label>
        <input type="date" id="gog-plus-purchase-date" max="${today}" value="${escapeHtml(purchased)}" />
        <button type="button" class="gog-plus-refund-clear" id="gog-plus-refund-clear" title="Clear date">×</button>
      </div>
      <div class="gog-plus-refund-row">
        <label for="gog-plus-purchase-price">Price paid <span class="gog-plus-gp-muted">(optional)</span></label>
        <span class="gog-plus-alert-sym">${sym}</span>
        <input type="number" id="gog-plus-purchase-price" step="0.01" min="0"
          value="${Number.isFinite(entry?.price) ? Number(entry.price) : ""}" placeholder="0.00" />
      </div>
      <div id="gog-plus-refund-status" class="gog-plus-refund-status" role="status"></div>
    `;

    setTimeout(() => {
      const input = /** @type {HTMLInputElement} */ (wrap.querySelector("#gog-plus-purchase-date"));
      const priceInput = /** @type {HTMLInputElement} */ (wrap.querySelector("#gog-plus-purchase-price"));
      const status = wrap.querySelector("#gog-plus-refund-status");
      const clearBtn = wrap.querySelector("#gog-plus-refund-clear");

      const renderStatus = (d) => {
        status.className = "gog-plus-refund-status";
        if (!d) {
          status.textContent = "";
          return;
        }
        const purchaseDate = new Date(d + "T00:00:00");
        if (Number.isNaN(purchaseDate.getTime())) {
          status.textContent = "";
          return;
        }
        const expiresAt = purchaseDate.getTime() + 30 * 24 * 60 * 60 * 1000;
        const msLeft = expiresAt - Date.now();
        const daysLeft = Math.ceil(msLeft / (24 * 60 * 60 * 1000));
        if (daysLeft > 7) {
          status.textContent = `${daysLeft} days left in your refund window`;
          status.classList.add("is-safe");
        } else if (daysLeft > 0) {
          const word = daysLeft === 1 ? "day" : "days";
          status.textContent = `Only ${daysLeft} ${word} left — refund window closing`;
          status.classList.add("is-warn");
        } else {
          const ago = Math.abs(daysLeft);
          const word = ago === 1 ? "day" : "days";
          status.textContent = `Refund window expired ${ago} ${word} ago`;
          status.classList.add("is-expired");
        }
      };

      renderStatus(purchased);

      // Reads both fields' CURRENT values and writes the whole entry —
      // simpler than threading per-field values through, and correct either
      // way since both inputs share one "change" handler.
      const save = async () => {
        const dateVal = input.value;
        const { purchaseLog: cur = {} } = await window.GOGPlusStorage.get({ purchaseLog: {} });
        if (!dateVal) {
          delete cur[slug];
        } else {
          const priceVal = parseFloat(priceInput.value);
          const next = { date: dateVal };
          if (Number.isFinite(priceVal) && priceVal >= 0) {
            next.price = priceVal;
            next.currency = purchasedCur;
          }
          cur[slug] = next;
        }
        await window.GOGPlusStorage.set({ purchaseLog: cur });
        renderStatus(dateVal);
      };

      input.addEventListener("change", save);
      priceInput.addEventListener("change", save);
      clearBtn.addEventListener("click", () => {
        input.value = "";
        priceInput.value = "";
        save();
      });
    }, 0);

    return wrap;
  }

  async function renderPriceAlertSection(slug) {
    const { priceAlerts = {} } = await window.GOGPlusStorage.get({ priceAlerts: {} });
    const alert = priceAlerts[slug];
    const alertCur =
      state.settings.targetCurrency && state.settings.targetCurrency !== "none"
        ? state.settings.targetCurrency
        : state.pageCurrency.code || "USD";
    const sym = escapeHtml(symbolFor(alertCur));

    const wrap = document.createElement("section");
    wrap.className = "gog-plus-gp-section";
    wrap.innerHTML = `
      <h3>Price alert <span aria-hidden="true">🔔</span></h3>
      <p class="gog-plus-gp-muted">
        Notify me when this game's recorded price drops below my threshold.
        Checked once a day; requires "Desktop notifications" enabled in Advanced Options.
      </p>
      <div class="gog-plus-alert-row">
        <span class="gog-plus-alert-sym">${sym}</span>
        <input type="number" id="gog-plus-alert-threshold" step="0.01" min="0"
          value="${alert && Number.isFinite(alert.threshold) ? Number(alert.threshold) : ""}" placeholder="9.99" />
        <button id="gog-plus-alert-save" type="button">Save</button>
        <button id="gog-plus-alert-low" type="button" title="Alert me when the price falls 25% below the lowest I have seen">−25% of lowest</button>
        ${alert ? `<button id="gog-plus-alert-clear" type="button" class="gog-plus-alert-clear" title="Remove alert">×</button>` : ""}
      </div>
      <div class="gog-plus-alert-status${alert ? " is-active" : ""}">
        ${alert
          ? `Alert active: notify when price &lt; ${escapeHtml(symbolFor(alert.currency))}${Number(alert.threshold).toFixed(2)} ${escapeHtml(alert.currency)}`
          : "No alert set."}
      </div>
    `;

    setTimeout(() => {
      const input = /** @type {HTMLInputElement} */ (wrap.querySelector("#gog-plus-alert-threshold"));
      const saveBtn = /** @type {HTMLElement} */ (wrap.querySelector("#gog-plus-alert-save"));
      const clearBtn = wrap.querySelector("#gog-plus-alert-clear");

      const refresh = () => {
        const panel = document.getElementById("gog-plus-gamepanel");
        panel?.remove();
        ensureGamePagePanel(slug);
      };

      saveBtn.addEventListener("click", async () => {
        const v = parseFloat(input.value);
        if (!Number.isFinite(v) || v <= 0) {
          input.focus();
          return;
        }
        const { priceAlerts: cur = {} } = await window.GOGPlusStorage.get({ priceAlerts: {} });
        cur[slug] = { threshold: v, currency: alertCur, createdAt: Date.now() };
        // Asking for an alert takes back an earlier "Stop watching".
        const { watchMuted = {} } = await window.GOGPlusStorage.get({ watchMuted: {} });
        delete watchMuted[slug];
        await window.GOGPlusStorage.set({ priceAlerts: cur, watchMuted });
        refresh();
      });
      // One click: a threshold 25% under the lowest price seen so far (in the
      // alert's currency), instead of typing a number.
      wrap.querySelector("#gog-plus-alert-low")?.addEventListener("click", async () => {
        const low = await window.GOGPlusPriceHistory.lowest(slug, alertCur, state.settings.rates || {});
        if (!low) {
          window.GOGPlusToasts?.show("No recorded price to base an alert on yet", { variant: "muted" });
          return;
        }
        input.value = (low.price * 0.75).toFixed(2);
        saveBtn.click();
      });
      input.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          saveBtn.click();
        }
      });
      clearBtn?.addEventListener("click", async () => {
        const { priceAlerts: cur = {} } = await window.GOGPlusStorage.get({ priceAlerts: {} });
        delete cur[slug];
        await window.GOGPlusStorage.set({ priceAlerts: cur });
        refresh();
      });
    }, 0);

    return wrap;
  }

  function renderItadSection(slug) {
    const wrap = document.createElement("section");
    wrap.className = "gog-plus-gp-section";
    const title = gameTitleFromPage() || slug.replace(/_/g, " ");
    const itadUrl = `https://isthereanydeal.com/search/?q=${encodeURIComponent(title)}`;
    wrap.innerHTML = `
      <h3>Compare across stores</h3>
      <p class="gog-plus-gp-muted">See if Steam, Epic, Humble, or Fanatical has it cheaper right now.</p>
      <a class="gog-plus-itad-btn" href="${itadUrl}" target="_blank" rel="noopener">
        Open on IsThereAnyDeal →
      </a>
    `;
    return wrap;
  }

  const NOTE_TEMPLATES = ["Play with friends", "Wait for a sale", "Check reviews first", "Gift idea"];

  async function renderTagsSection(slug) {
    const { tags = {}, notes = {}, tagColors = {}, gameStatus = {} } = await window.GOGPlusStorage.get({
      tags: {},
      notes: {},
      tagColors: {},
      gameStatus: {},
    });
    const existing = tags[slug] || [];
    const note = notes[slug] || "";
    const { STATUSES } = window.GOGPlusGameStatus;
    const currentStatus = gameStatus[slug] || null;

    // Build autocomplete candidate list from all existing tags
    const allTags = new Set();
    for (const arr of Object.values(tags)) {
      for (const t of arr || []) allTags.add(t);
    }

    const wrap = document.createElement("section");
    wrap.className = "gog-plus-gp-section";
    const statusButtons = STATUSES.map((s) => {
      const active = s.id === currentStatus;
      return `<button class="gog-plus-status-btn${active ? " active" : ""}" type="button"
        data-status="${s.id}" style="${active ? `--status-accent:${s.color}` : ""}"
        aria-pressed="${active}" aria-label="Mark as ${s.label}" title="${s.label}">${s.icon} ${s.label}</button>`;
    }).join("");

    wrap.innerHTML = `
      <h3>Your tags & notes</h3>
      <div class="gog-plus-status-row" role="group" aria-label="Play status">${statusButtons}</div>
      <div class="gog-plus-tag-input-row">
        <input type="text" id="gog-plus-tag-input" list="gog-plus-tag-suggestions"
               placeholder="Add tag (e.g. 'co-op weekend')…" autocomplete="off"/>
        <datalist id="gog-plus-tag-suggestions">
          ${Array.from(allTags).map((t) => `<option value="${escapeHtml(t)}">`).join("")}
        </datalist>
        <button id="gog-plus-tag-add" type="button">Add</button>
      </div>
      <div id="gog-plus-tag-list" class="gog-plus-tag-list"></div>
      <div class="gog-plus-note-templates" role="group" aria-label="Note templates">
        ${NOTE_TEMPLATES.map((t) => `<button type="button" class="gog-plus-suggest-chip" data-tpl="${escapeHtml(t)}">+ ${escapeHtml(t)}</button>`).join("")}
      </div>
      <textarea id="gog-plus-note" placeholder="Personal note…">${escapeHtml(note)}</textarea>
      <div id="gog-plus-note-history"></div>
      <button type="button" class="gog-plus-tag-dashboard-link" id="gog-plus-open-dashboard">
        Open tag dashboard →
      </button>
    `;

    setTimeout(() => {
      wrap.querySelectorAll(".gog-plus-status-btn").forEach((btnEl) => {
        const btn = /** @type {HTMLElement} */ (btnEl);
        btn.addEventListener("click", async () => {
          const id = btn.dataset.status;
          const { gameStatus: cur = {} } = await window.GOGPlusStorage.get({ gameStatus: {} });
          // Clicking the already-active status clears it back to "none".
          if (cur[slug] === id) delete cur[slug];
          else cur[slug] = id;
          await window.GOGPlusStorage.set({ gameStatus: cur });
          const panel = document.getElementById("gog-plus-gamepanel");
          panel?.remove();
          ensureGamePagePanel(slug);
        });
      });

      const renderTags = () => {
        const list = wrap.querySelector("#gog-plus-tag-list");
        list.innerHTML = "";
        (state.settings.tags?.[slug] || state.settings._tagsCache?.[slug] || existing).forEach((t) => {
          const chip = document.createElement("span");
          chip.className = "gog-plus-tag-chip";
          chip.setAttribute("data-no-i18n", ""); // the user's own words
          const accent = window.GOGPlusValidate?.safeHex(tagColors[t]);
          if (accent) chip.style.setProperty("--tag-accent", accent);
          // Build safely — t is user input, must NOT go through innerHTML raw.
          const tNode = document.createTextNode(t + " ");
          const rmBtn = document.createElement("button");
          rmBtn.setAttribute("data-remove", t);
          rmBtn.setAttribute("aria-label", "Remove tag");
          rmBtn.textContent = "×";
          chip.appendChild(tNode);
          chip.appendChild(rmBtn);
          list.appendChild(chip);
        });
      };
      renderTags();

      const input = /** @type {HTMLInputElement} */ (wrap.querySelector("#gog-plus-tag-input"));
      const addBtn = /** @type {HTMLElement} */ (wrap.querySelector("#gog-plus-tag-add"));

      const addTag = async () => {
        const val = input.value.trim();
        if (!val) return;
        const { tags: cur = {} } = await window.GOGPlusStorage.get({ tags: {} });
        cur[slug] = cur[slug] || [];
        if (!cur[slug].includes(val)) cur[slug].push(val);
        await window.GOGPlusStorage.set({ tags: cur });
        state.settings._tagsCache = cur;
        input.value = "";
        renderTags();
      };

      addBtn.addEventListener("click", addTag);
      input.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          addTag();
        }
      });

      wrap.querySelector("#gog-plus-tag-list").addEventListener("click", async (e) => {
        const btn = /** @type {Element} */ (e.target).closest("button[data-remove]");
        if (!btn) return;
        const t = btn.getAttribute("data-remove");
        const { tags: cur = {} } = await window.GOGPlusStorage.get({ tags: {} });
        cur[slug] = (cur[slug] || []).filter((x) => x !== t);
        await window.GOGPlusStorage.set({ tags: cur });
        state.settings._tagsCache = cur;
        renderTags();
      });

      const noteEl = /** @type {HTMLTextAreaElement} */ (wrap.querySelector("#gog-plus-note"));
      const saveNote = async () => {
        const { notes: cur = {} } = await window.GOGPlusStorage.get({ notes: {} });
        cur[slug] = noteEl.value;
        await window.GOGPlusStorage.set({ notes: cur });
      };
      noteEl.addEventListener("input", debounce(saveNote, 400));
      wrap.querySelector(".gog-plus-note-templates")?.addEventListener("click", (e) => {
        const b = /** @type {HTMLElement} */ (e.target).closest("button[data-tpl]");
        if (!b) return;
        const line = window.GOGPlusUiI18n?.tx(b.getAttribute("data-tpl") || "") || b.getAttribute("data-tpl") || "";
        noteEl.value = noteEl.value ? `${noteEl.value.replace(/\s+$/, "")}\n${line}` : line;
        noteEl.focus();
        noteEl.dispatchEvent(new Event("input", { bubbles: true }));
      });

      // Earlier versions of this note (kept by the service worker — see
      // lib/note-history.js), with a one-click restore.
      const versions = state.settings.noteHistory?.[slug] || [];
      const histHost = wrap.querySelector("#gog-plus-note-history");
      if (histHost && versions.length) {
        const details = document.createElement("details");
        details.className = "gog-plus-note-history";
        const summary = document.createElement("summary");
        summary.textContent = `Earlier versions of this note (${versions.length})`;
        details.appendChild(summary);
        for (const v of versions) {
          const row = document.createElement("div");
          row.className = "gog-plus-note-version";
          const when = document.createElement("span");
          when.className = "gog-plus-gp-muted";
          when.textContent = window.GOGPlusNoteHistory ? window.GOGPlusNoteHistory.ago(v.t) : new Date(v.t).toLocaleString();
          const text = document.createElement("span");
          text.className = "gog-plus-note-version-text";
          text.textContent = v.text.length > 90 ? `${v.text.slice(0, 89)}…` : v.text;
          const restore = document.createElement("button");
          restore.type = "button";
          restore.textContent = "Restore";
          restore.addEventListener("click", async () => {
            noteEl.value = v.text;
            await saveNote();
            window.GOGPlusToasts?.show("Earlier version restored");
          });
          row.append(when, text, restore);
          details.appendChild(row);
        }
        histHost.appendChild(details);
      }

      // Open tag dashboard via background — avoids needing the page in
      // web_accessible_resources (which would let any gog.com page iframe it).
      wrap.querySelector("#gog-plus-open-dashboard")?.addEventListener("click", () => {
        try {
          chrome.runtime.sendMessage({ type: "open-tag-dashboard" });
        } catch (_) {
          /* extension reloaded mid-session */
        }
      });
    }, 0);

    return wrap;
  }

  window.GOGPlusGamePage = {
    enhanceGamePage,
    maybeRecordPriceHistory,
    maybeRecordGameGenre,
    ensureGamePagePanel,
    renderPriceCompareSection,
    renderPriceHistorySection,
  };
})();
