/**
 * GOG+ storage migrations.
 *
 * Shared between the background service worker (runs on every
 * onInstalled) and the Advanced Options import flow (runs after writing
 * imported data into storage) — so a settings export from an old version
 * gets the exact same shape-fixing pass a normal upgrade would have given
 * it, instead of silently loading with the pre-migration shape.
 *
 * Operates directly on chrome.storage (not an in-memory object) since
 * that's what both call sites actually have: background.js reads whatever
 * onInstalled found already committed, and the import flow has already
 * written the imported blob into storage by the time this runs.
 *
 * To add a new migration: bump GOG_PLUS_SETTINGS_VERSION in defaults.js and
 * add another `if (settingsVersion < N)` branch below, modeled on v1→v2.
 */
// @ts-check

(() => {
  "use strict";

  /** What versions up to 4.5 assumed when a key was not stored: a region, and the louder look. */
  const V3_DEFAULTS = { theme: "neon", drmFreeBanner: true, designInjection: true, targetCurrency: "ILS", taxEstimator: true, vatPercent: 18, vatLabel: "כולל מע״מ", regionPreset: "il" };

  /** @returns {Promise<void>} */
  async function run() {
    const CURRENT_SETTINGS_VERSION = globalThis.GOG_PLUS_SETTINGS_VERSION;
    const Storage = globalThis.GOGPlusStorage;
    const { settingsVersion } = await Storage.get({ settingsVersion: 1 });

    if (settingsVersion < 2) {
      const syncAll = await new Promise((r) => chrome.storage.sync.get(null, r));
      const toLocal = {};
      if (syncAll.tags) toLocal.tags = syncAll.tags;
      if (syncAll.notes) toLocal.notes = syncAll.notes;

      if (Object.keys(toLocal).length) {
        // Step 1: write to local. If this fails, abort migration entirely —
        // settingsVersion stays put so the next run retries.
        try {
          await /** @type {Promise<void>} */ (
            new Promise((resolve, reject) => {
              chrome.storage.local.set(toLocal, () => {
                if (chrome.runtime.lastError) reject(chrome.runtime.lastError);
                else resolve();
              });
            })
          );
        } catch (err) {
          console.error("[GOG+] migration v1→v2 local.set failed, aborting:", err);
          return;
        }

        // Step 2: remove the now-duplicate sync keys. If this fails, the data
        // is still safely in local — we just leave stale sync entries behind
        // and continue. They'll be wiped if the user ever runs Reset Everything.
        try {
          await /** @type {Promise<void>} */ (
            new Promise((resolve, reject) => {
              chrome.storage.sync.remove(["tags", "notes"], () => {
                if (chrome.runtime.lastError) reject(chrome.runtime.lastError);
                else resolve();
              });
            })
          );
        } catch (err) {
          console.warn(
            "[GOG+] migration v1→v2 sync cleanup failed (data preserved in local, sync may have stale tags/notes):",
            err
          );
        }
      }
    }

    // Runs whatever the stored version says: that number syncs between devices,
    // while this data does not, so another device may have raised it already.
    {
      // purchaseLog values widen from a bare "YYYY-MM-DD" string to
      // { date, price?, currency? }, adding the optional price paid for the
      // spending-tracker stat. Wrap every existing string entry;
      // anything already an object (a re-run, or an import that already
      // carried the new shape) is left untouched.
      const { purchaseLog = {} } = await new Promise((r) =>
        chrome.storage.local.get({ purchaseLog: {} }, r)
      );
      let changed = false;
      const upgraded = {};
      for (const [slug, value] of Object.entries(purchaseLog)) {
        if (typeof value === "string") {
          upgraded[slug] = { date: value };
          changed = true;
        } else {
          upgraded[slug] = value;
        }
      }
      if (changed) {
        try {
          await /** @type {Promise<void>} */ (
            new Promise((resolve, reject) => {
              chrome.storage.local.set({ purchaseLog: upgraded }, () => {
                if (chrome.runtime.lastError) reject(chrome.runtime.lastError);
                else resolve();
              });
            })
          );
        } catch (err) {
          console.error("[GOG+] migration v2→v3 purchaseLog upgrade failed, aborting:", err);
          return;
        }
      }
    }

    if (settingsVersion < 4) {
      // The built-in defaults stopped assuming Israel (ILS, 18% VAT) and became quieter. A profile
      // that already exists keeps what it had: any of these keys it never stored
      // was being filled in from the old defaults, so write those values down
      // before the new ones take over. A fresh install has no stored version.
      const stored = await new Promise((r) => chrome.storage.sync.get(null, r));
      if (stored.settingsVersion !== undefined) {
        const missing = Object.fromEntries(Object.entries(V3_DEFAULTS).filter(([k]) => stored[k] === undefined));
        if (Object.keys(missing).length) await Storage.set(missing);
      }
    }

    // Until 5.0 only the first language of a game page was read, so a record with one
    // language says nothing about the others. Forget it once: the next visit reads them all.
    // gameFacts is local, so the "done" mark is local too. The synced settingsVersion
    // can be raised by another device, or lowered again by one still on 4.5.x.
    {
      const { gameFacts = {}, langsRereadV5 = false } = await new Promise((r) =>
        chrome.storage.local.get({ gameFacts: {}, langsRereadV5: false }, r)
      );
      if (!langsRereadV5) {
        const partial = Object.values(gameFacts).filter((f) => f?.langs && Object.keys(f.langs).length === 1);
        for (const f of partial) delete f.langs;
        /** @type {Record<string, any>} */
        const done = { langsRereadV5: true };
        if (partial.length) done.gameFacts = gameFacts;
        await new Promise((r) => chrome.storage.local.set(done, () => r(undefined)));
      }
    }

    await Storage.set({ settingsVersion: CURRENT_SETTINGS_VERSION });
  }

  const api = { run };
  if (typeof window !== "undefined") window.GOGPlusMigrations = api;
  if (typeof self !== "undefined") self.GOGPlusMigrations = api;
})();
