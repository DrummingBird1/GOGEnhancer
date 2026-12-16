/**
 * GOG+ popup logic v3.
 * What is worth knowing now (good prices, things about to end, alerts reached),
 * the main switch and the display currency. Every other switch is in Options.
 */

const DEFAULTS = window.GOG_PLUS_DEFAULTS;

/** @param {string} id @returns {any} the page's controls are used as inputs, buttons, … */
function $(id) { return document.getElementById(id); }

async function load() {
  const s = await window.GOGPlusStorage.get(DEFAULTS);
  window.GOGPlusI18n?.apply(s.uiLanguage || "en");
  $("masterEnabled").checked = !!s.enabled;
  document.body.classList.toggle("disabled", !s.enabled);

  window.GOG_PLUS_CURRENCIES?.fill($("targetCurrency"), { lang: s.uiLanguage || "en" });
  $("targetCurrency").value = (s.currencyConverter !== false && s.targetCurrency) || "none";

  // The popup's own look follows the same accessibility switches as the site UI.
  document.documentElement.classList.toggle("gog-plus-calm", !!s.calmMode);
  [...document.documentElement.classList]
    .filter((c) => c.startsWith("gog-plus-palette--"))
    .forEach((c) => document.documentElement.classList.remove(c));
  if (s.palette && s.palette !== "default") document.documentElement.classList.add(`gog-plus-palette--${s.palette}`);

  renderBroken(s);
  renderWhatsNew(s);
  renderRateStrip(s);
  renderWatch(s);
  if (s.updateDot) {
    // Opening the popup is seeing the news: the dot goes, the sale count (if any) stays.
    await window.GOGPlusStorage.set({ updateDot: "" });
    chrome.runtime.sendMessage({ type: "force-wishlist-refresh" })?.catch?.(() => {});
  }
}

// "Something on gog.com isn't working" — features that failed on a gog.com page
// recently (lib/failure-log.js). Each feature runs in isolation, so this says
// which one stopped, and offers a report the user can copy or send themselves.
function renderBroken(s) {
  const box = $("brokenBanner");
  const Log = window.GOGPlusFailureLog;
  if (!box || !Log) return;
  const entries = Log.current(s.failureLog, s.failureSeenAt);
  if (!entries.length) {
    box.hidden = true;
    return;
  }
  $("brokenText").textContent = `${Log.summarize(entries)} stopped working on a gog.com page. The rest of the extension still works.`;
  box.dataset.report = Log.buildReport(entries, { version: chrome.runtime.getManifest().version, userAgent: navigator.userAgent });
  box.hidden = false;
}

// symbols come from the shared currency table (lib/defaults.js)
const CUR_SYMBOLS = Object.fromEntries((window.GOG_PLUS_CURRENCIES?.TABLE || []).map((c) => [c.code, c.symbol]));

const slugToTitle = (slug) => window.GOGPlusWatchView.titleOf(slug);

const MAX_ROWS = 4;
const DAY_MS = 24 * 60 * 60 * 1000;

/** @param {number} price @param {string} currency */
const money = (price, currency) => `${CUR_SYMBOLS[currency] || currency}${price.toFixed(2)}`;

/** How old a price is, in words. @param {number | null} age days */
const seen = (age) => (age === null ? "" : age <= 0 ? "seen today" : age === 1 ? "seen yesterday" : `seen ${age} days ago`);

/** @param {number} ms */
function left(ms) {
  const days = Math.ceil(ms / DAY_MS);
  return days <= 1 ? "ends within a day" : `ends in ${days} days`;
}

/**
 * One game: its name, the figure that matters and one line on why it is here.
 * @param {string} slug @param {string} title @param {string} figure @param {string[]} why
 */
function watchItem(slug, title, figure, why) {
  const li = document.createElement("li");
  const a = document.createElement("a");
  a.className = "watch-item";
  a.href = `https://www.gog.com/en/game/${encodeURIComponent(slug)}`;
  a.target = "_blank";
  a.rel = "noopener";
  const add = (/** @type {string} */ cls, /** @type {string} */ text, /** @type {Element} */ to) => {
    const e = document.createElement("span");
    e.className = cls;
    e.textContent = text;
    to.appendChild(e);
    return e;
  };
  const name = add("watch-name", title, a);
  name.setAttribute("translate", "no");
  name.dir = "auto"; // an English title is cut at its end in a right-to-left popup too
  add("watch-price", figure, a);
  const line = add("watch-why", "", a);
  why.filter(Boolean).forEach((text) => add("watch-fact", text, line));
  li.appendChild(a);
  return li;
}

/** @param {string} name @param {HTMLElement[]} items */
function fillList(name, items) {
  const list = $(`${name}List`);
  list.replaceChildren(...items.slice(0, MAX_ROWS));
  list.hidden = !items.length;
  $(`${name}Empty`).hidden = items.length > 0;
  const more = $(`${name}More`);
  more.hidden = items.length <= MAX_ROWS;
  more.textContent = `Show all ${items.length}`;
}

function renderWatch(s) {
  const W = window.GOGPlusWatchView;
  const now = Date.now();
  const rows = W.rows(s, { now });
  const { good, ending, alerts } = W.sections(rows, s, now);
  fillList("good", good.map((r) => watchItem(r.slug, r.title, money(r.price, r.currency), [r.atLow ? "the lowest you've seen" : "near the lowest you've seen", seen(r.age)])));
  fillList(
    "ending",
    ending.map((e) =>
      watchItem(e.slug, e.title, e.row && e.row.price !== null ? money(e.row.price, e.row.currency) : "", [e.kind === "refund" ? "refund window" : "offer", left(e.endsAt - now)])
    )
  );
  fillList("alerts", alerts.map((r) => watchItem(r.slug, r.title, money(r.price, r.currency), [`your target: ${money(r.target.threshold, r.target.currency)}`, seen(r.age)])));

  $("watchNote").textContent = rows.length
    ? `Watching ${rows.length} game${rows.length === 1 ? "" : "s"}. Prices are the ones you last saw on gog.com — open your wishlist to refresh them.`
    : "Nothing is being watched yet. Open your GOG wishlist once, or set a price alert on a game's page.";
  const d = s.weeklyDigest;
  $("digestDownload").hidden = !d || !(d.refundClosing.length + d.priceAlertHits.length + d.wishlistDrops.length + (d.endingSoon?.length || 0));
}

// Shows changelog bullets for every version since the user last dismissed one
// (see lib/changelog.js#versionsSince). Stays hidden once storage.lastSeenVersion
// catches up to the installed manifest version.
const WHATS_NEW_MAX = 6;

function renderWhatsNew(s) {
  const panel = $("whatsNew");
  if (!panel || !window.GOGPlusChangelog) return;

  const currentVersion = chrome.runtime.getManifest().version;
  const versions = window.GOGPlusChangelog.versionsSince(
    s.lastSeenVersion,
    currentVersion
  );
  if (!versions.length) {
    panel.hidden = true;
    return;
  }

  const list = $("whatsNewList");
  list.innerHTML = "";
  versions.forEach((v) => {
    if (versions.length > 1) {
      const head = document.createElement("li");
      head.className = "whatsnew-version-head";
      head.textContent = `v${v}`;
      list.appendChild(head);
    }
    // The popup is small: the headline changes are listed (the changelog puts
    // them first) and the rest is one link away.
    const bullets = window.GOGPlusChangelog.CHANGELOG[v] || [];
    bullets.slice(0, WHATS_NEW_MAX).forEach((text) => {
      const li = document.createElement("li");
      li.textContent = text;
      list.appendChild(li);
    });
    if (bullets.length > WHATS_NEW_MAX) {
      const li = document.createElement("li");
      li.className = "whatsnew-more";
      const a = document.createElement("a");
      a.href = "https://drummingbird1.github.io/GOGEnhancer/changelog.html";
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = `…and ${bullets.length - WHATS_NEW_MAX} more change${bullets.length - WHATS_NEW_MAX === 1 ? "" : "s"} — see the full changelog`;
      li.appendChild(a);
      list.appendChild(li);
    }
  });
  $("whatsNewVersion").textContent = `v${currentVersion}`;
  panel.hidden = false;
}

function renderRateStrip(s) {
  const el = $("rateStrip");
  if (!el) return;
  el.classList.remove("fresh", "has-error");

  if (!s.ratesUpdatedAt && !s.lastFxError) {
    el.textContent = "Using bundled rates · click ↻ to refresh";
    return;
  }

  const cur = s.targetCurrency;
  const rate = s.rates && s.rates[cur];
  const parts = [];
  if (cur && cur !== "none" && rate) {
    parts.push(`1 USD = ${rate.toFixed(3)} ${cur}`);
  }

  if (s.ratesUpdatedAt) {
    const ageH = Math.round((Date.now() - s.ratesUpdatedAt) / 3600000);
    if (ageH < 1) {
      parts.push("just updated");
      if (!s.lastFxError) el.classList.add("fresh");
    } else if (ageH < 24) {
      parts.push(`${ageH}h ago`);
    } else {
      parts.push(`${Math.round(ageH / 24)}d ago`);
    }
  }

  if (s.lastFxError) {
    parts.push("⚠ refresh failed");
    el.classList.add("has-error");
  }

  el.textContent = parts.join(" · ");
}

function bind() {
  $("masterEnabled").addEventListener("change", () => {
    const on = $("masterEnabled").checked;
    window.GOGPlusStorage.set({ enabled: on });
    document.body.classList.toggle("disabled", !on);
  });

  $("targetCurrency").addEventListener("change", () => {
    window.GOGPlusStorage.set({
      targetCurrency: $("targetCurrency").value,
      currencyConverter: $("targetCurrency").value !== "none",
    });
  });

  const openWatching = () => chrome.tabs.create({ url: chrome.runtime.getURL("tags/tags.html#watching") });
  for (const id of ["goodMore", "endingMore", "alertsMore"]) $(id).addEventListener("click", openWatching);

  $("whatsNewDismiss").addEventListener("click", async () => {
    const currentVersion = chrome.runtime.getManifest().version;
    await window.GOGPlusStorage.set({ lastSeenVersion: currentVersion });
    $("whatsNew").hidden = true;
  });

  $("refreshRates").addEventListener("click", (e) => {
    e.preventDefault();
    e.target.textContent = "↻ …";
    chrome.runtime.sendMessage({ type: "force-fx-refresh" }, () => {
      setTimeout(load, 300);
      setTimeout(() => (e.target.textContent = "↻ rates"), 1200);
    });
  });

  $("digestDownload")?.addEventListener("click", async () => {
    const { weeklyDigest } = await window.GOGPlusStorage.get({ weeklyDigest: null });
    if (!weeklyDigest) return;
    const Digest = window.GOGPlusDigestHtml;
    const html = Digest.build(weeklyDigest, { titleOf: slugToTitle });
    const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = Digest.fileName(weeklyDigest.generatedAt || Date.now());
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  $("brokenCopy")?.addEventListener("click", async (e) => {
    const report = $("brokenBanner").dataset.report || "";
    try {
      await navigator.clipboard.writeText(report);
      e.target.textContent = "Copied ✓";
    } catch (_) {
      e.target.textContent = "Couldn't copy";
    }
  });
  $("brokenIssue")?.addEventListener("click", () => {
    const report = $("brokenBanner").dataset.report || "";
    chrome.tabs.create({ url: window.GOGPlusFailureLog.issueUrl(report, chrome.runtime.getManifest().version) });
  });
  $("brokenDismiss")?.addEventListener("click", async () => {
    await window.GOGPlusStorage.set({ failureSeenAt: Date.now() });
    $("brokenBanner").hidden = true;
  });

  $("openOptions").addEventListener("click", (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });

  $("openTags").addEventListener("click", (e) => {
    e.preventDefault();
    chrome.tabs.create({ url: chrome.runtime.getURL("tags/tags.html") });
  });

  $("reload").addEventListener("click", () => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]?.id) chrome.tabs.reload(tabs[0].id);
      window.close();
    });
  });
}

document.addEventListener(
  "DOMContentLoaded",
  () => {
    load();
    bind();
    // Refresh strip every minute while popup is open
    setInterval(load, 60000);
  },
  // See the identical comment in options.js — { once: true } stops a test
  // harness that re-imports this module against one shared `document` from
  // accumulating a duplicate bind() per import.
  { once: true }
);
