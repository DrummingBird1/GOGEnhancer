/**
 * GOG+ content script orchestrator (v2.8.0+, post module-split).
 *
 * Was a single ~1560-line file through v2.7.0; the individual features are
 * now content/state.js, content/utils.js, and content/features/*.js — see
 * ARCHITECTURE.md's content-script load-order section for the full list and why
 * the split needed a shared `state` module instead of one big closure.
 * This file is left with only what's genuinely orchestration: running every
 * feature once, deciding when to re-run (the Angular SPA's DOM mutates
 * constantly), loading/watching settings, and boot.
 */
// @ts-check

(() => {
  "use strict";

  const DEFAULTS = window.GOG_PLUS_DEFAULTS;
  const state = window.GOGPlusContentState;
  const { debounce, log, slugFromHref, slugFromLocation } = window.GOGPlusContentUtils;
  const { applyCurrencyConversion, convertedFromCurrency, fxFreshness } =
    window.GOGPlusCurrencyFeature;
  const { applyCardBadges, buildMiniSparkline } = window.GOGPlusCardBadges;
  const { hideExpiredSales, ensureDrmFreeBanner, applyHebrewTranslations, applyRtlLayout } =
    window.GOGPlusMiscFeatures;
  const { ensureWishlistFilters } = window.GOGPlusWishlistFeature;
  const { enhanceGamePage } = window.GOGPlusGamePage;

  /* ============== orchestration ============== */

  /**
   * Everything the extension put on the page that CSS alone does not hide, so
   * that switching it off leaves the site looking like itself (the text the
   * Hebrew translation rewrote comes back on the next page load).
   */
  function removeInjectedUi() {
    try {
      window.GOGPlusCatalog?.clearCatalog?.();
    } catch (_) {
      /* a half-built catalog bar must not stop the rest */
    }
    for (const id of ["gog-plus-reviewbar", "gog-plus-endless", "gog-plus-gamepanel", "gog-plus-wlfilters", "gog-plus-compare-tray"]) {
      document.getElementById(id)?.remove();
    }
    document.querySelectorAll(".gog-plus-quickadd-btn, .gog-plus-quickadd-popover, .gog-plus-tilectl").forEach((el) => el.remove());
    document.querySelectorAll(".gog-plus-expired").forEach((el) => el.classList.remove("gog-plus-expired"));
  }

  function processAll() {
    if (!state.settings.enabled) {
      document.documentElement.classList.add("gog-plus-disabled");
      // Also remove visual classes so the disabled state is truly inert.
      document.documentElement.classList.remove(
        "gog-plus-design",
        "gog-plus-clean",
        "gog-plus-skeletons",
        "gog-plus-rtl"
      );
      removeInjectedUi();
      return;
    }
    document.documentElement.classList.remove("gog-plus-disabled");

    // "Plain look" (the panel's ◐ button, the popup's switch) drops every bit
    // of injected styling and lets the site look like itself; the features
    // keep working. It overrides the stored look settings without changing
    // them, so switching it off restores exactly what the user had.
    const plain = !!state.settings.plainLook;
    const html = document.documentElement;
    html.classList.toggle("gog-plus-plain", plain);
    html.classList.toggle("gog-plus-design", !!state.settings.designInjection && !plain);
    html.classList.toggle("gog-plus-clean", !!state.settings.cleanLayout && !plain);
    html.classList.toggle("gog-plus-skeletons", !!state.settings.skeletonLoaders && !plain);
    html.classList.toggle("gog-plus-calm", !!state.settings.calmMode);
    [...html.classList].filter((c) => c.startsWith("gog-plus-palette--")).forEach((c) => html.classList.remove(c));
    if (typeof state.settings.palette === "string" && /^[a-z0-9-]{1,30}$/.test(state.settings.palette) && state.settings.palette !== "default") {
      html.classList.add(`gog-plus-palette--${state.settings.palette}`);
    }
    const scale = Math.min(1.6, Math.max(0.8, Number(state.settings.uiScale) || 1));
    if (scale === 1) html.style.removeProperty("--gp-scale");
    else html.style.setProperty("--gp-scale", String(scale));

    // The dock / compact switches act on a panel that is already on the page
    // (they used to wait for the next rebuild).
    const livePanel = document.getElementById("gog-plus-gamepanel");
    if (livePanel) window.GOGPlusPanelChrome?.applyPanelMode(livePanel);
    try {
      applyTheme(plain);
    } catch (e) {
      // A malformed stored theme/palette (a bad import or sync) must cost the
      // look, never the features.
      noteFailure("theme", e);
    }
    document.documentElement.classList.toggle(
      "gog-plus-dyslexia-font",
      !!state.settings.dyslexiaFont && !plain
    );

    runFeatures();
  }

  const KNOWN_THEMES = new Set(["neon", "classic", "crt", "sunset", "light", "auto", "highcontrast", "amoled", "amber", "native", "custom"]);
  const COLOR_RE = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\))$/i;

  /** @param {boolean} plain */
  function applyTheme(plain) {
    // Theme: strip prior theme- class then add the current one. "neon" is the
    // CSS default so applying it is a no-op but kept for explicitness.
    // "auto" isn't a real CSS variant — it resolves to "light" or "neon"
    // (the dark default) from the OS preference at apply time.
    // The page is read once, before anything is changed, so a pass costs no extra style work.
    const site = window.GOGPlusNativeTheme.sample();
    [...document.documentElement.classList]
      .filter((c) => c.startsWith("gog-plus-theme--"))
      .forEach((c) => document.documentElement.classList.remove(c));
    let theme = plain ? "native" : state.settings.theme || "neon";
    if (!KNOWN_THEMES.has(theme)) theme = "neon";
    if (theme === "auto") {
      theme = window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "neon";
    }
    // "native" has no palette of its own: it samples the live page and writes
    // the --gp-* vars inline (see content/native-theme.js). The class it adds
    // is the dark/light base for the colours it doesn't override — and if the
    // page can't be sampled it quietly behaves like the default theme.
    // Cleared first so a previous theme's inline vars never leak into the next.
    window.GOGPlusNativeTheme.clear();
    document.documentElement.classList.toggle("gog-plus-site-light", window.GOGPlusNativeTheme.siteIsLight(site));
    if (theme === "native") {
      const native = window.GOGPlusNativeTheme.apply(document.documentElement, site);
      document.documentElement.classList.add("gog-plus-theme--native");
      if (native && !native.isDark) document.documentElement.classList.add("gog-plus-theme--light");
    } else {
      document.documentElement.classList.add(`gog-plus-theme--${theme}`);
    }
    // Custom theme colors are applied as inline vars, not a CSS class — see
    // the identical comment in options.js's applyThemeClassToHtml. Must be
    // explicitly cleared on every other theme or they'd keep overriding it
    // (the clear() above already removed them for every non-custom theme).
    const customColors = state.settings.customThemeColors;
    if (theme === "custom" && customColors && typeof customColors === "object") {
      for (const [prop, val] of [["--gp-magenta", customColors.magenta], ["--gp-cyan", customColors.cyan], ["--gp-bg", customColors.bg]]) {
        if (typeof val === "string" && COLOR_RE.test(val.trim())) document.documentElement.style.setProperty(prop, val.trim());
      }
    }
  }

  /* ============== per-feature isolation ============== */

  // One try/catch around everything meant that a feature throwing (the site
  // changed the markup it reads, say) silently skipped every feature after it
  // in the list — the symptom was "half the extension stopped working".
  // Each feature now runs on its own; a failure is logged, counted in
  // state.failures (shown by "Check this page") and the rest carry on.
  // Features that return a promise have their rejection caught too.

  /** @type {Array<[string, () => unknown]>} */
  const FEATURES = [
    ["currency detection", () => { state.pageCurrency = window.GOGPlusCurrency.detect(); }],
    ["DRM-free banner", () => ensureDrmFreeBanner()],
    ["RTL layout", () => applyRtlLayout()],
    ["currency conversion", () => applyCurrencyConversion()],
    ["card badges", () => applyCardBadges()],
    ["expired sales", () => hideExpiredSales()],
    ["Hebrew translations", () => applyHebrewTranslations()],
    ["library knowledge", () => window.GOGPlusKnowledge?.learnOwnership()],
    ["catalog tools", () => window.GOGPlusCatalog?.applyCatalog()],
    ["endless scrolling", () => window.GOGPlusEndless?.applyEndless()],
    ["wishlist tools", () => ensureWishlistFilters()],
    ["game page", () => enhanceGamePage()],
    ["review tools", () => window.GOGPlusReviewTools?.applyReviewFilter()],
    ["page contract", () => window.GOGPlusDomContract?.schedule()],
    ["site signals", () => window.GOGPlusSiteSignals?.reportSaleBanner()],
  ];

  /**
   * @param {string} name @param {unknown} err
   */
  function noteFailure(name, err) {
    const prev = state.failures[name];
    state.failures[name] = {
      count: (prev?.count || 0) + 1,
      message: String(/** @type {any} */ (err)?.message || err).slice(0, 200),
      at: Date.now(),
    };
    log(`feature "${name}" failed`, err);
    // Kept (locally, de-duplicated) so the popup can say something broke even
    // after this page is gone.
    void window.GOGPlusFailureLog?.persist(name, err, window.GOGPlusGogDom.pageType());
  }

  function runFeatures() {
    const pass0 = performance.now();
    for (const [name, run] of FEATURES) {
      const t0 = performance.now();
      try {
        const result = run();
        if (result && typeof (/** @type {any} */ (result)).catch === "function") {
          /** @type {Promise<unknown>} */ (result).catch((e) => noteFailure(name, e));
        }
      } catch (e) {
        noteFailure(name, e);
      }
      const ms = performance.now() - t0;
      const f = state.perf.features[name] || { lastMs: 0, maxMs: 0 };
      f.lastMs = ms;
      f.maxMs = Math.max(f.maxMs, ms);
      state.perf.features[name] = f;
    }
    const total = performance.now() - pass0;
    state.perf.passes++;
    state.perf.lastMs = total;
    state.perf.maxMs = Math.max(state.perf.maxMs, total);
  }

  const scheduleProcess = debounce(processAll, 250);

  /** @type {MutationObserver | null} */
  let rootObserver = null;

  function startObserving() {
    // Only this observer is replaced — state.observers also holds the
    // wishlist bar's own live-count observer, which must survive a re-bind.
    rootObserver?.disconnect();
    state.observers = state.observers.filter((o) => o !== rootObserver);

    // Watch <body>, not <main>: an SPA can swap <main> out wholesale on
    // navigation, and an observer bound to the old node would be left
    // watching a detached tree — the extension would silently stop reacting,
    // with no event anywhere to tell it so. But header/footer churn (a ticking
    // countdown, a cart badge) doesn't need a full pass, so records are
    // filtered down to ones inside the content root, or on an ancestor of it
    // (which is where a swapped <main> shows up).
    rootObserver = new MutationObserver((records) => {
      const root = window.GOGPlusGogDom.spaRoot();
      if (root === document.body || records.some((r) => root.contains(r.target) || r.target.contains(root))) {
        scheduleProcess();
      }
    });
    rootObserver.observe(document.body, { childList: true, subtree: true });
    state.observers.push(rootObserver);
  }

  // Per-page UI must not outlive its page: a client-side navigation doesn't
  // reload the content script, so nothing else would ever remove it.
  function onRouteChange() {
    const panel = document.getElementById("gog-plus-gamepanel");
    if (panel && panel.dataset.slug !== slugFromLocation()) panel.remove();
    if (!location.pathname.includes("/account/wishlist")) {
      document.getElementById("gog-plus-wlfilters")?.remove();
    }
    if (window.GOGPlusGogDom.pageType() !== "store") {
      document.getElementById("gog-plus-catbar")?.remove();
      window.GOGPlusEndless?.reset();
    }
    window.GOGPlusSiteSignals?.checkPackLink();
    scheduleProcess();
  }

  /* ============== settings load + change handling ============== */

  async function loadSettings() {
    const saved = await window.GOGPlusStorage.get(DEFAULTS);
    state.settings = {
      ...DEFAULTS,
      ...saved,
      rates: { ...DEFAULTS.rates, ...(saved.rates || {}) },
    };
  }

  // Keys whose change needs no teardown of what is already on the page: data the
  // page doesn't render directly (sync bookkeeping, queues, caches) and the
  // look-and-feel switches, which are only classes/vars that processAll()
  // re-applies. Everything else (feature toggles, tags, price history…) goes
  // through the full clean-and-rebuild below, as before. Without this split a
  // background write like "learned another owned game" would strip and rebuild
  // every badge on the page.
  const LIGHT_KEYS = new Set([
    "ownedSlugs", "notInterested", "catalogPresets", "tagAlerts", "statusDates", "syncMeta", "syncConflicts",
    "syncBaseMeta", "notifLog", "notifyQueue", "lastFolderSyncAt", "syncFolderName", "syncEncrypt", "autoSync",
    "autoBackup", "autoBackupKeep", "lastAutoBackupAt", "webhookEnabled", "webhookUrl", "tourSeen", "lastSaleSeen",
    "wishlistCache", "wishlistCacheUpdatedAt", "wishlistSlugs", "weeklyDigest", "achievements", "lastSeenVersion",
    "notifyMode", "quietHours", "notifyMinDiscount", "notifyMaxPrice", "notifyOnlyAtLow", "seasonRadar", "monthlyGoal",
    "panelCollapsed", "panelOrder", "panelSticky", "calmMode", "uiScale", "palette", "plainLook",
    "catalogDensity", "ownedDisplay", "hideNotInterested", "noteHistory",
  ]);

  // Keys the insights panel shows and can also write itself.
  const PANEL_KEYS = new Set(["tags", "notes", "gameStatus", "purchaseLog", "priceAlerts", "tagColors"]);

  // Bookkeeping the page never renders — a write must not cost a pass.
  const QUIET_KEYS = new Set(["netLog", "failureLog", "failureSeenAt", "streak", "challengesDone", "storeLows", "contractMisses", "watchMuted", "updateDot"]);

  // The insights panel is rebuilt when data it shows changes — but never while
  // the user is typing in it (a note, a tag), and a burst of writes (a first
  // visit stores price history, genre, facts, pack info one after another)
  // costs one rebuild, not one per key.
  /** @type {ReturnType<typeof setTimeout> | null} */
  let panelTimer = null;
  function invalidatePanel() {
    if (panelTimer) clearTimeout(panelTimer);
    panelTimer = setTimeout(() => {
      panelTimer = null;
      const panel = document.getElementById("gog-plus-gamepanel");
      if (!panel) return;
      if (panel.contains(document.activeElement) && document.activeElement !== document.body) {
        // Rebuild once focus leaves the panel.
        panel.addEventListener(
          "focusout",
          (e) => {
            if (panel.contains(/** @type {Node | null} */ (/** @type {FocusEvent} */ (e).relatedTarget))) return;
            invalidatePanel();
          },
          { once: true }
        );
        return;
      }
      panel.remove();
      processAll();
    }, 350);
  }

  window.GOGPlusStorage.onChange(async ({ key, newValue }) => {
    // After an extension update this old script keeps running in the page with
    // no connection to the extension; stop instead of throwing on every change.
    if (typeof chrome.runtime?.getManifest !== "function") {
      rootObserver?.disconnect();
      return;
    }
    state.settings[key] = newValue;
    if (QUIET_KEYS.has(key)) return;
    // Features that live outside processAll (the catalog bar, other tabs'
    // writes) listen for this instead of for storage directly.
    document.dispatchEvent(new CustomEvent("gog-plus:data", { detail: { key } }));

    if (LIGHT_KEYS.has(key)) {
      processAll();
      return;
    }
    // New facts about a game (or what a pack contains) only change the insights panel.
    if (key === "gameFacts" || key === "packInfo" || key === "gameGenres" || key === "priceHistory") {
      invalidatePanel();
      return;
    }

    // Clear "done" markers so re-processing re-applies on existing nodes
    document
      .querySelectorAll(
        ".gog-plus-card-done, .gog-plus-promo-done, .gog-plus-converted, .gog-plus-translated"
      )
      .forEach((el) => {
        el.classList.remove(
          "gog-plus-card-done",
          "gog-plus-promo-done",
          "gog-plus-converted",
          "gog-plus-translated"
        );
      });
    document
      .querySelectorAll(".gog-plus-conv-note, .gog-plus-badges, .gog-plus-tag-dot, .gog-plus-fx")
      .forEach((el) => el.remove());
    // Strip era-aware cover classes so toggling designInjection off doesn't
    // leave classic-CRT or neon-glow effects stuck on existing cards.
    document
      .querySelectorAll(".gog-plus-cover--classic, .gog-plus-cover--neon, [class*='gog-plus-cover--genre-']")
      .forEach((el) => {
        [...el.classList]
          .filter((c) => c === "gog-plus-cover--classic" || c === "gog-plus-cover--neon" || c.startsWith("gog-plus-cover--genre-"))
          .forEach((c) => el.classList.remove(c));
      });
    // Also the quick-add buttons and their popovers: they are re-created by the
    // pass below, and left in place they would stack up on every rebuild.
    document.querySelectorAll(".gog-plus-quickadd-btn, .gog-plus-quickadd-popover").forEach((el) => el.remove());
    // The panel itself waits for the user to stop typing (see above).
    if (PANEL_KEYS.has(key)) invalidatePanel();
    else document.getElementById("gog-plus-gamepanel")?.remove();
    window.GOGPlusWishlistFeature?.keepFilter?.();
    document.getElementById("gog-plus-wlfilters")?.remove();

    processAll();

    // Toast
    const friendlyNames = {
      enabled: "GOG Enhancer",
      hebrewTranslations: "Hebrew translations",
      rtlLayout: "RTL layout",
      drmFreeBanner: "DRM-free banner",
      refundBadge: "Refund badge",
      modIndicator: "Mod indicator",
      hideExpiredSales: "Expired sales filter",
      cleanLayout: "Clean layout",
      designInjection: "Design upgrades",
      priceHistoryTracking: "Price history",
      itadCompare: "ITAD compare",
      currencyConverter: "Currency converter",
      taxEstimator: "VAT estimator",
      customTags: "Custom tags",
      wishlistFilters: "Wishlist filters",
    };
    if (key in friendlyNames && typeof newValue === "boolean") {
      window.GOGPlusToasts?.show(
        `${friendlyNames[key]} ${newValue ? "enabled" : "disabled"}`,
        { variant: newValue ? "default" : "muted" }
      );
    }
  });

  // Test-only surface. Individual functions live in content/features/*.js
  // now (see the split above) — this re-assembles the same external shape
  // tests/content-internals.test.js and tests/apply-card-badges.test.js
  // already depend on, so those test files needed no changes for the split.
  if (typeof window !== "undefined") {
    window.GOGPlusContentInternals = {
      slugFromHref,
      buildMiniSparkline,
      convertedFromCurrency,
      fxFreshness,
      applyCardBadges,
      __setSettingsForTest: (s) => {
        state.settings = { ...DEFAULTS, ...s };
      },
    };
  }

  // Re-resolve the "auto" theme immediately when the OS preference flips —
  // otherwise it would only update on the next unrelated re-process.
  window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => {
    if (state.settings.theme === "auto") processAll();
    checkSiteTheme();
  });

  /* ============== follow the site's light / dark mode ============== */

  // The "native" theme reads its colours from the page. If the site flips
  // between light and dark (its own switch, or following the OS), the panels
  // must follow — but nothing would re-sample on its own. A cheap fingerprint
  // of the page's colours is compared whenever <html>/<body> change an
  // attribute; only a REAL change re-runs the pass, so the classes our own
  // pass toggles on <html> can't feed back into it.
  let siteThemeSig = "";

  function siteThemeSignature() {
    const body = getComputedStyle(document.body);
    const root = getComputedStyle(document.documentElement);
    return `${body.backgroundColor}|${body.color}|${root.colorScheme}`;
  }

  function checkSiteTheme() {
    if (!state.settings.enabled) return;
    const sig = siteThemeSignature();
    if (siteThemeSig && sig !== siteThemeSig) processAll();
    siteThemeSig = siteThemeSignature();
  }

  const scheduleThemeCheck = debounce(() => {
    checkSiteTheme();
    // Themes usually fade over a few hundred ms; look again once it settles.
    setTimeout(checkSiteTheme, 700);
  }, 300);

  function watchSiteTheme() {
    const opts = { attributes: true, attributeFilter: ["class", "style", "data-theme", "data-color-scheme", "data-mode"] };
    const mo = new MutationObserver(scheduleThemeCheck);
    mo.observe(document.documentElement, opts);
    mo.observe(document.body, opts);
    state.observers.push(mo);
    siteThemeSig = siteThemeSignature();
  }

  /* ============== boot ============== */

  // The options page's "Check this page" button asks the active gog.com tab
  // what each lookup found (see GOGPlusGogDom.diagnose).
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === "gog-plus-diagnose") {
      sendResponse({ ...window.GOGPlusGogDom.diagnose(), featureFailures: { ...state.failures }, perf: JSON.parse(JSON.stringify(state.perf)) });
    }
  });

  loadSettings().then(() => {
    processAll();
    startObserving();
    watchSiteTheme();
    window.GOGPlusGogDom.watchRoute(onRouteChange);
    window.GOGPlusKeyboardNav.init();
    window.GOGPlusUiI18n?.init();
    window.GOGPlusSiteSignals?.checkPackLink();
    // The day streak (achievements, monthly challenges): one small write a day.
    void window.GOGPlusStreak?.recordVisit(window.GOGPlusStorage);
    log("ready", state.settings);
  });
})();
