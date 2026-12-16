/**
 * GOG+ Storage abstraction.
 *
 * sync (~100KB total, 8KB per item, syncs across devices)
 *   → preferences only: feature toggles, target currency, rates,
 *     ratesUpdatedAt, lastFxError, VAT, region preset, theme,
 *     settingsVersion, onboardingComplete, debugLogging
 *
 * local (10 MB in current Chrome, 5 MB in older versions; per-device)
 *   → user data + caches: tags, tagColors, tagOrder, notes, priceHistory,
 *     purchaseLog, notifLog, modsList, modsUpdatedAt, wishlistCache,
 *     wishlistCacheUpdatedAt
 *
 * Exposed as window.GOGPlusStorage with promise-based API.
 */
// @ts-check

(() => {
  "use strict";

  const SYNC_KEYS = new Set([
    "settingsVersion",
    "enabled",
    "currencyConverter",
    "taxEstimator",
    "refundBadge",
    "drmFreeBanner",
    "hideExpiredSales",
    "hebrewTranslations",
    "rtlLayout",
    "customTags",
    "wishlistFilters",
    "modIndicator",
    "cleanLayout",
    "designInjection",
    "priceHistoryTracking",
    "lowestPriceBadge",
    "itadCompare",
    "richTooltips",
    "skeletonLoaders",
    "wishlistAlerts",
    "wishlistPriceAlerts",
    "refundTimer",
    "desktopNotifications",
    "debugLogging",
    "historyMaxEntries",
    "targetCurrency",
    "rates",
    "ratesUpdatedAt",
    "lastFxError",
    "vatPercent",
    "vatLabel",
    "onboardingComplete",
    "regionPreset",
    "theme",
    "uiLanguage",
    "wishlistAlertPercent",
    "priceCompareTable",
    "monthlyBudget",
    "customThemeColors",
    "dyslexiaFont",
    "keyboardNav",
    "sysReqCheck",
    "realDiscountCheck",
    "offerTimer",
    "pricePerHour",
    "currencyTable",
    "saleForecast",
    "languageMeter",
    "preferredLanguages",
    "changesSinceVisit",
    "reviewTools",
    "similarOwned",
    "openInLinks",
    "ownershipLearning",
    "catalogTools",
    "catalogDensity",
    "ownedDisplay",
    "hideNotInterested",
    "wishlistSmart",
    "endlessCatalog",
    "packContents",
    "panelSticky",
    "calmMode",
    "plainLook",
    "uiScale",
    "palette",
    "panelCollapsed",
    "panelOrder",
    "notifyMode",
    "quietHours",
    "quietDays",
    "notifyMinDiscount",
    "notifyMaxPrice",
    "notifyOnlyAtLow",
    "seasonRadar",
    "monthlyGoal",
  ]);

  const LOCAL_KEYS = new Set([
    "tags",
    "tagColors",
    "tagOrder",
    "gameStatus",
    "notes",
    "priceHistory",
    "modsList",
    "modsUpdatedAt",
    "wishlistCache",
    "wishlistCacheUpdatedAt",
    "wishlistSlugs",
    "purchaseLog",
    "notifLog",
    "priceAlerts",
    "tagDashboardDensity",
    "lastSeenVersion",
    "gameGenres",
    "weeklyDigest",
    "achievements",
    "syncMeta",
    "lastFolderSyncAt",
    "syncFolderName",
    "syncEncrypt",
    "ownedSlugs",
    "notInterested",
    "gameFacts",
    "catalogPresets",
    "tagAlerts",
    "statusDates",
    "myPc",
    "notifyQueue",
    "syncConflicts",
    "syncBaseMeta",
    "autoSync",
    "autoBackup",
    "autoBackupKeep",
    "lastAutoBackupAt",
    "webhookEnabled",
    "webhookUrl",
    "tourSeen",
    "lastSaleSeen",
    "noteHistory",
    "netLog",
    "failureLog",
    "streak",
    "challengesDone",
    "failureSeenAt",
    "packInfo",
    "storeLows",
    "contractMisses",
    "watchMuted",
    "updateDot",
  ]);

  /**
   * @param {string} key
   * @returns {chrome.storage.StorageArea}
   */
  function pickArea(key) {
    if (SYNC_KEYS.has(key)) return chrome.storage.sync;
    if (LOCAL_KEYS.has(key)) return chrome.storage.local;
    // Default unknown keys to local — safer for size
    return chrome.storage.local;
  }

  // chrome.storage's callback API never throws on failure (quota exceeded,
  // context invalidated, etc.) — it silently leaves chrome.runtime.lastError
  // set instead. Every area.get/set/remove call below is wrapped through this
  // so a failure is at least LOUD (console.error, always — not gated behind
  // debugLogging, since this is a real failure, not diagnostic chatter)
  // instead of the Promise resolving as if nothing went wrong. We deliberately
  // still resolve rather than reject: the whole codebase calls
  // GOGPlusStorage.set(...) fire-and-forget with `await` and no .catch(), so
  // rejecting here would turn every one of those into an unhandled rejection
  // instead of fixing the actual problem (visibility).
  /**
   * @param {string} op
   * @param {(...args: any[]) => void} [cb]
   * @returns {(...args: any[]) => void}
   */
  function withErrorLog(op, cb) {
    return (...args) => {
      if (chrome.runtime.lastError) {
        console.error(`[GOGPlusStorage] ${op} failed:`, chrome.runtime.lastError.message);
      }
      if (cb) cb(...args);
    };
  }

  /**
   * @param {string[]} keys
   * @returns {{ sync: string[], local: string[] }}
   */
  function partition(keys) {
    /** @type {string[]} */
    const sync = [];
    /** @type {string[]} */
    const local = [];
    for (const k of keys) {
      if (SYNC_KEYS.has(k)) sync.push(k);
      else local.push(k);
    }
    return { sync, local };
  }

  const rawGet = (/** @type {any} */ k) => Storage._rawGet(k);
  const Storage = {
    /**
     * get(keysOrDefaults) → object. Accepts string | string[] | {key: default}.
     * String and array forms fall back to GOG_PLUS_DEFAULTS values (if loaded)
     * when a key is missing from storage — same semantics as the object form.
     * @param {string | string[] | Record<string, any>} [keysOrDefaults]
     * @returns {Promise<Record<string, any>>}
     */
    get(keysOrDefaults) {
      return rawGet(keysOrDefaults).then((res) => {
        // A `rates` object stored by an earlier version lacks the currencies added
        // since; answer for them from the built-in rates until a refresh stores real ones.
        const def = typeof globalThis !== "undefined" && globalThis.GOG_PLUS_DEFAULTS?.rates;
        if (def && res && res.rates && typeof res.rates === "object" && !Array.isArray(res.rates)) {
          for (const [c, v] of Object.entries(def)) if (res.rates[c] === undefined) res.rates = { ...def, ...res.rates };
        }
        return res;
      });
    },

    /** @param {string | string[] | Record<string, any>} [keysOrDefaults] @returns {Promise<Record<string, any>>} */
    _rawGet(keysOrDefaults) {
      const builtins =
        (typeof globalThis !== "undefined" && globalThis.GOG_PLUS_DEFAULTS) || {};
      return new Promise((resolve) => {
        if (typeof keysOrDefaults === "string") {
          const k = keysOrDefaults;
          const def = builtins[k];
          const query = def !== undefined ? { [k]: def } : [k];
          pickArea(k).get(query, withErrorLog("get", resolve));
          return;
        }
        if (Array.isArray(keysOrDefaults)) {
          const { sync, local } = partition(keysOrDefaults);
          // For each requested key with a known default, pass the object form
          // so missing-from-storage values come back populated.
          const objOrArray = (arr) => {
            const withDefs = {};
            const withoutDefs = [];
            for (const k of arr) {
              if (builtins[k] !== undefined) withDefs[k] = builtins[k];
              else withoutDefs.push(k);
            }
            return { withDefs, withoutDefs };
          };
          const fetch = (area, arr) => {
            if (!arr.length) return Promise.resolve({});
            const { withDefs, withoutDefs } = objOrArray(arr);
            return Promise.all([
              Object.keys(withDefs).length
                ? new Promise((r) => area.get(withDefs, withErrorLog("get", r)))
                : Promise.resolve({}),
              withoutDefs.length
                ? new Promise((r) => area.get(withoutDefs, withErrorLog("get", r)))
                : Promise.resolve({}),
            ]).then(([a, b]) => ({ ...a, ...b }));
          };
          Promise.all([
            fetch(chrome.storage.sync, sync),
            fetch(chrome.storage.local, local),
          ]).then(([s, l]) => resolve({ ...s, ...l }));
          return;
        }
        // Object form: defaults
        const syncDefaults = {};
        const localDefaults = {};
        for (const [k, v] of Object.entries(keysOrDefaults || {})) {
          if (SYNC_KEYS.has(k)) syncDefaults[k] = v;
          else localDefaults[k] = v;
        }
        Promise.all([
          new Promise((r) =>
            Object.keys(syncDefaults).length
              ? chrome.storage.sync.get(syncDefaults, withErrorLog("get", r))
              : r({})
          ),
          new Promise((r) =>
            Object.keys(localDefaults).length
              ? chrome.storage.local.get(localDefaults, withErrorLog("get", r))
              : r({})
          ),
        ]).then(([s, l]) => resolve({ ...s, ...l }));
      });
    },

    /**
     * set({key: value, ...}) — auto-routes by key
     * @param {Record<string, any>} items
     * @returns {Promise<void>}
     */
    set(items) {
      return new Promise((resolve) => {
        const syncItems = {};
        const localItems = {};
        for (const [k, v] of Object.entries(items)) {
          if (SYNC_KEYS.has(k)) syncItems[k] = v;
          else localItems[k] = v;
        }
        Promise.all([
          /** @type {Promise<void>} */ (
            new Promise((r) =>
              Object.keys(syncItems).length
                ? chrome.storage.sync.set(syncItems, withErrorLog("set", r))
                : r()
            )
          ),
          /** @type {Promise<void>} */ (
            new Promise((r) =>
              Object.keys(localItems).length
                ? chrome.storage.local.set(localItems, withErrorLog("set", r))
                : r()
            )
          ),
        ]).then(() => resolve());
      });
    },

    /**
     * @param {string | string[]} keys
     * @returns {Promise<any>}
     */
    remove(keys) {
      const arr = Array.isArray(keys) ? keys : [keys];
      const { sync, local } = partition(arr);
      return Promise.all([
        /** @type {Promise<void>} */ (
          new Promise((r) =>
            sync.length ? chrome.storage.sync.remove(sync, withErrorLog("remove", r)) : r()
          )
        ),
        /** @type {Promise<void>} */ (
          new Promise((r) =>
            local.length ? chrome.storage.local.remove(local, withErrorLog("remove", r)) : r()
          )
        ),
      ]);
    },

    /**
     * Subscribe to storage changes across both areas. callback({key, area, oldValue, newValue})
     * @param {(change: { key: string, area: string, oldValue: any, newValue: any }) => void} callback
     * @returns {() => void} unsubscribe
     */
    onChange(callback) {
      const handler = (changes, area) => {
        for (const [k, c] of Object.entries(changes)) {
          callback({ key: k, area, oldValue: c.oldValue, newValue: c.newValue });
        }
      };
      chrome.storage.onChanged.addListener(handler);
      return () => chrome.storage.onChanged.removeListener(handler);
    },
  };

  // Expose globally for content scripts
  if (typeof window !== "undefined") {
    window.GOGPlusStorage = Storage;
    window.GOGPlusStorageKeys = { SYNC_KEYS, LOCAL_KEYS };
  }

  // Also expose for service worker via globalThis
  if (typeof self !== "undefined") {
    self.GOGPlusStorage = Storage;
    self.GOGPlusStorageKeys = { SYNC_KEYS, LOCAL_KEYS };
  }
})();
