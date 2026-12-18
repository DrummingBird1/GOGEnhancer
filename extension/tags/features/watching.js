/**
 * GOG+ tag dashboard: the Watching view — every watched game in one table, with
 * its last seen price, its target price and why it is watched, plus the same
 * target for many games at once. The rows come from lib/watch-view.js.
 *
 * "Stop watching" can't take a game off the GOG wishlist: it removes the alert
 * and remembers the game in `watchMuted`, which the popup and the background
 * jobs skip. Every change here can be undone until the next one.
 */
// @ts-check

(() => {
  "use strict";

  const state = window.GOGPlusTagsState;
  const { $ } = window.GOGPlusTagsConstants;
  const MAX_SHOWN = 500;

  const filter = { text: "", source: "all", sort: "reached" };
  const Tools = () => /** @type {any} */ (window).GOGPlusWatchTools;
  /** Puts the last change back. @type {null | (() => Promise<void>)} */
  let undo = null;

  /** @param {string} tag @param {string} [cls] @param {string} [text] @returns {any} */
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  const symbol = (/** @type {string} */ code) => window.GOGPlusCurrencyFormat.symbolFor(code);
  const money = (/** @type {number} */ p, /** @type {string} */ c) => `${symbol(c)}${p.toFixed(2)}`;
  const seen = (/** @type {number | null} */ age) =>
    age === null ? "not seen yet" : age <= 0 ? "seen today" : age === 1 ? "seen yesterday" : `seen ${age} days ago`;
  const SOURCE = { wishlist: "wishlist", alert: "price alert", tag: "tag alert" };

  /** The currency a new target is in: the display currency, else the one the game was seen in. @param {any} row */
  const targetCurrency = (row) =>
    state.alerts[row.slug]?.currency || row.currency || (state.targetCurrency !== "none" ? state.targetCurrency : "USD");

  function allRows() {
    return window.GOGPlusWatchView.rows(
      {
        wishlistSlugs: state.allWishlistSlugs, priceAlerts: state.alerts, tagAlerts: state.tagAlerts, tags: state.allTags,
        priceHistory: state.allHistory, gameFacts: state.allFacts, ownedSlugs: state.allOwned, purchaseLog: state.allPurchases,
        watchMuted: state.watchMuted, rates: state.rates,
      },
      { muted: true }
    );
  }

  function shownRows() {
    const text = filter.text.toLowerCase();
    const rows = allRows()
      .filter((/** @type {any} */ r) => (filter.source === "muted" ? r.muted : !r.muted && (filter.source === "all" || r.sources.includes(filter.source))))
      .filter((/** @type {any} */ r) => !text || r.title.toLowerCase().includes(text) || r.slug.includes(text));
    return Tools().sortRows(rows, filter.sort);
  }

  /** @param {string} msg */
  function say(msg) {
    $("watchStatus").textContent = msg;
    $("watchUndo").hidden = !undo;
  }

  /**
   * Changes alerts and muted games: reads what is stored now (a game page may
   * have changed it), applies, saves, and remembers how to put it back.
   * @param {string[]} slugs the games `change` touches
   * @param {(alerts: Record<string, any>, muted: Record<string, string>) => void} change
   * @param {string} done what to say
   * @param {number} [wait] ms before the table is drawn again: a target is saved when its box is left,
   *   and the click or key that left it must still find the control it was meant for
   */
  async function commit(slugs, change, done, wait = 0) {
    const read = () => window.GOGPlusStorage.get({ priceAlerts: {}, watchMuted: {} });
    const save = async (/** @type {any} */ alerts, /** @type {any} */ muted) => {
      state.alerts = alerts;
      state.watchMuted = muted;
      await window.GOGPlusStorage.set({ priceAlerts: alerts, watchMuted: muted });
    };
    const now = await read();
    const before = slugs.map((s) => ({ s, alert: now.priceAlerts[s], muted: now.watchMuted[s] }));
    change(now.priceAlerts, now.watchMuted);
    await save(now.priceAlerts, now.watchMuted);
    undo = async () => {
      const cur = await read();
      for (const b of before) {
        if (b.alert) cur.priceAlerts[b.s] = b.alert;
        else delete cur.priceAlerts[b.s];
        if (b.muted) cur.watchMuted[b.s] = b.muted;
        else delete cur.watchMuted[b.s];
      }
      await save(cur.priceAlerts, cur.watchMuted);
    };
    if (wait) setTimeout(renderTable, wait);
    else renderTable();
    say(done);
  }

  /** @param {any} row @param {string} raw */
  function setTarget(row, raw) {
    const v = parseFloat(raw);
    if (raw.trim() === "") {
      if (!state.alerts[row.slug]) return;
      void commit([row.slug], (alerts) => { delete alerts[row.slug]; }, "Target removed.", 300);
    } else if (Number.isFinite(v) && v > 0) {
      if (state.alerts[row.slug]?.threshold === v) return;
      const currency = targetCurrency(row);
      void commit([row.slug], (alerts) => { alerts[row.slug] = { threshold: v, currency, createdAt: Date.now() }; }, "Target saved.", 300);
    } else renderTable();
  }

  /**
   * One target for every game now in the table: the same price in one currency, or
   * a percentage under each game's last seen price, in that price's currency.
   */
  async function setAll() {
    const v = parseFloat($("watchAllPrice").value);
    if (!Number.isFinite(v) || v <= 0) return void $("watchAllPrice").focus();
    const rows = shownRows().filter((/** @type {any} */ r) => !r.muted);
    if (!rows.length) return say("No games in the table.");
    const percent = $("watchAllMode").value === "percent";
    if (percent && !(v >= 1 && v <= 95)) return void $("watchAllPrice").focus();
    const currency = $("watchAllCurrency").value;
    const set = percent
      ? Tools().percentTargets(rows, v)
      : rows.map((/** @type {any} */ r) => ({ slug: r.slug, threshold: v, currency }));
    if (!set.length) return say("No game in the table has a price seen in the last week.");
    await commit(set.map((/** @type {any} */ t) => t.slug), (alerts) => {
      for (const t of set) alerts[t.slug] = { threshold: t.threshold, currency: t.currency, createdAt: Date.now() };
    }, `Target set for ${set.length} game${set.length === 1 ? "" : "s"}.`);
  }

  /** @param {string} name @param {string} text @param {string} type */
  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = el("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const today = () => window.GOGPlusHistoryCore.dayOf(new Date());

  /** Adds the targets and stopped games of a watch-list file; Undo puts everything back. @param {File} file */
  async function importFile(file) {
    // A failed import changes nothing, so the last change can still be undone.
    if (file.size > Tools().MAX_FILE_BYTES) return say("This watch list is too large.");
    const got = Tools().parse(await file.text());
    if (!got.ok) return say(got.error);
    const slugs = [...new Set([...Object.keys(got.targets), ...Object.keys(got.muted)])];
    const n = Object.keys(got.targets).length;
    const done = got.skipped
      ? `Imported ${n} target${n === 1 ? "" : "s"}; some entries were not valid and were skipped.`
      : `Imported ${n} target${n === 1 ? "" : "s"}.`;
    await commit(slugs, (alerts, muted) => {
      for (const [s, t] of Object.entries(got.targets)) alerts[s] = { ...t, createdAt: Date.now() };
      Object.assign(muted, got.muted);
    }, done);
  }

  function renderTotals() {
    const list = $("watchTotals");
    list.replaceChildren(...Tools().totals(shownRows()).map((/** @type {any} */ t) => {
      const li = el("li", "", t.count === 1
        ? `1 game with a price: ${money(t.now, t.currency)} now, ${money(t.low, t.currency)} at the lowest you saw.`
        : `${t.count} games with a price: ${money(t.now, t.currency)} now, ${money(t.low, t.currency)} at the lowest you saw.`);
      return li;
    }));
    list.hidden = !list.children.length;
  }

  /** @param {any} row */
  function rowEl(row) {
    const tr = el("tr", row.reached ? "is-reached" : "");
    tr.dataset.slug = row.slug;
    const game = el("th");
    game.scope = "row";
    const a = el("a", "", row.title);
    a.href = `https://www.gog.com/en/game/${encodeURIComponent(row.slug)}`;
    a.target = "_blank";
    a.rel = "noopener";
    a.setAttribute("translate", "no");
    game.appendChild(a);

    const price = el("td");
    if (row.price !== null) price.appendChild(el("span", "watch-money", money(row.price, row.currency)));
    price.appendChild(el("span", "watch-sub", seen(row.age)));
    if (row.reached) price.appendChild(el("span", "watch-flag", "target reached"));

    const low = el("td");
    if (row.lowest !== null) low.appendChild(el("span", "watch-money", money(row.lowest, row.currency)));

    const target = el("td");
    const own = state.alerts[row.slug];
    const input = el("input", "watch-target");
    input.type = "number";
    input.min = "0";
    input.step = "0.01";
    input.value = own ? String(own.threshold) : "";
    input.setAttribute("aria-label", "Target price");
    input.disabled = row.muted;
    input.addEventListener("change", () => setTarget(row, input.value));
    target.append(input, el("span", "watch-code", targetCurrency(row)));
    if (row.target?.tag) target.appendChild(el("span", "watch-sub", `by tag: ${money(row.target.threshold, row.target.currency)}`));

    const why = el("td");
    for (const s of row.sources) why.appendChild(el("span", "watch-source", SOURCE[/** @type {keyof typeof SOURCE} */ (s)]));
    for (const t of row.tags) {
      const chip = el("span", "watch-tag", t);
      chip.setAttribute("translate", "no");
      why.appendChild(chip);
    }

    const act = el("td");
    const b = el("button", "ghost", row.muted ? "Watch again" : "Stop watching");
    b.type = "button";
    b.addEventListener("click", () =>
      commit([row.slug], (alerts, muted) => {
        if (row.muted) delete muted[row.slug];
        else {
          delete alerts[row.slug];
          muted[row.slug] = window.GOGPlusHistoryCore.dayOf(new Date());
        }
      }, row.muted ? "Watching it again." : "No longer watched. It stays on your GOG wishlist.")
    );
    act.appendChild(b);
    tr.append(game, price, low, target, why, act);
    return tr;
  }

  function renderTable() {
    const rows = shownRows();
    // Drawing again must not take the keyboard, or half a number, away from whoever is in the table.
    const body = $("watchBody");
    const at = /** @type {any} */ (document.activeElement);
    const slug = body.contains(at) ? at.closest("tr")?.dataset.slug : null;
    const which = slug ? [...at.closest("tr").querySelectorAll("a, input, button")].indexOf(at) : -1;
    body.replaceChildren(...rows.slice(0, MAX_SHOWN).map(rowEl));
    const row = slug ? [...body.children].find((/** @type {any} */ r) => r.dataset.slug === slug) : null;
    const again = row?.querySelectorAll("a, input, button")[which];
    if (again) {
      if (at.tagName === "INPUT") again.value = at.value;
      again.focus();
    }
    $("watchTable").hidden = !rows.length;
    renderTotals();
    $("watchCount").textContent = `${rows.length} game${rows.length === 1 ? "" : "s"}`;
    const none = $("watchNone");
    none.hidden = rows.length > 0;
    none.textContent = filter.text || filter.source !== "all"
      ? "No game matches."
      : "Nothing is being watched yet. Open your GOG wishlist once, or set a price alert on a game's page.";
  }

  /** @param {"library" | "watching"} view */
  function show(view) {
    const on = view === "watching";
    $("libraryView").hidden = on;
    $("watchingView").hidden = !on;
    document.body.classList.toggle("view-watching", on);
    for (const [id, sel] of /** @type {Array<[string, boolean]>} */ ([["tabLibrary", !on], ["tabWatching", on]])) {
      $(id).setAttribute("aria-selected", String(sel));
      $(id).tabIndex = sel ? 0 : -1;
    }
    if (on) renderTable();
  }

  const fromHash = () => show(location.hash === "#watching" ? "watching" : "library");

  function bind() {
    const cur = $("watchAllCurrency");
    window.GOG_PLUS_CURRENCIES.fill(cur, { short: true });
    cur.value = state.targetCurrency !== "none" ? state.targetCurrency : "USD";
    const tabs = [$("tabLibrary"), $("tabWatching")];
    tabs.forEach((t, i) => {
      t.addEventListener("click", () => { history.replaceState(null, "", i ? "#watching" : "#library"); fromHash(); });
      t.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
        e.preventDefault();
        const next = tabs[e.key === "Home" ? 0 : e.key === "End" ? 1 : 1 - i];
        next.click();
        next.focus();
      });
    });
    window.addEventListener("hashchange", fromHash);
    $("watchSearch").addEventListener("input", (/** @type {any} */ e) => { filter.text = e.target.value.trim(); renderTable(); });
    $("watchSource").addEventListener("change", (/** @type {any} */ e) => { filter.source = e.target.value; renderTable(); });
    $("watchSort").addEventListener("change", (/** @type {any} */ e) => { filter.sort = e.target.value; renderTable(); });
    $("watchAllMode").addEventListener("change", (/** @type {any} */ e) => {
      const percent = e.target.value === "percent";
      $("watchAllCurrency").hidden = percent;
      // The minimum is the base of the step: with min 0.01 and step 1, 10 would not be a valid value.
      $("watchAllPrice").min = percent ? "1" : "0.01";
      $("watchAllPrice").max = percent ? "95" : "";
      $("watchAllPrice").step = percent ? "1" : "0.01";
    });
    $("watchExport").addEventListener("click", () =>
      download(`gog-enhancer-watchlist-${today()}.json`, Tools().toJson(state.alerts, state.watchMuted, Date.now()), "application/json"));
    $("watchExportCsv").addEventListener("click", () =>
      download(`gog-enhancer-watchlist-${today()}.csv`, Tools().toCsv(shownRows(), state.alerts), "text/csv"));
    $("watchImport").addEventListener("change", async (/** @type {any} */ e) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (file) await importFile(file);
    });
    $("watchAllForm").addEventListener("submit", (/** @type {Event} */ e) => { e.preventDefault(); void setAll(); });
    $("watchUndo").addEventListener("click", async () => {
      const back = undo;
      undo = null;
      await back?.();
      renderTable();
      say("Put back.");
    });
    fromHash();
  }

  /** Redraws the table if it is the view on screen. */
  function render() {
    if (!$("watchingView")?.hidden) renderTable();
  }

  window.GOGPlusTagsWatching = { bind, render, show };
})();
