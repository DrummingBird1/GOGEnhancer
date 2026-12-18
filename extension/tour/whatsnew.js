/**
 * "GOG Enhancer was updated" — opened in a new tab by background.js after every
 * update, so nobody has to wonder whether it happened. Lists the changelog of every
 * version since the one they had (`?from=`), in their interface language.
 */
// @ts-check

(() => {
  "use strict";

  const $ = /** @type {(id: string) => any} */ ((id) => document.getElementById(id));
  const tx = (/** @type {string} */ s) => window.GOGPlusPageI18n?.tx(s) ?? s;
  const MAX_PER_VERSION = 16; // every line of the longest release so far (5.0.0 has 15)

  async function init() {
    const s = await window.GOGPlusStorage.get({ uiLanguage: "en" });
    const lang = s.uiLanguage || "en";
    const current = chrome.runtime.getManifest().version;
    const from = new URLSearchParams(location.search).get("from") || "";
    const api = window.GOGPlusChangelog;
    let versions = api ? api.versionsSince(from, current) : [];
    if (!versions.length && api && api.CHANGELOG[current]) versions = [current];

    $("wnPill").textContent = `GOG Enhancer ${current}`;
    const name = api?.TITLES?.[current];
    if (name) {
      $("wnName").textContent = `${current} “${name}”`;
      $("wnName").hidden = false;
    }
    $("wnTour").hidden = new URLSearchParams(location.search).get("tour") !== "1";
    $("wnIntro").textContent = from ? `Version ${from} → ${current}. Here is what changed:` : `You now have version ${current}. Here is what changed:`;

    const body = $("wnBody");
    for (const v of [...versions].reverse()) { // the newest first
      if (versions.length > 1) {
        const h = document.createElement("h2");
        h.className = "wn-version";
        h.textContent = `v${v}`;
        body.appendChild(h);
      }
      const lines = (api.CHANGELOG[v] || []).slice(0, MAX_PER_VERSION);
      const kinds = api.KINDS?.[v] || "";
      // New, then changed, then fixed; a version without kinds is one list.
      /** @type {Array<[string, string[]]>} */
      const groups = kinds.length === (api.CHANGELOG[v] || []).length
        ? [["n", "New"], ["c", "Changed"], ["f", "Fixed"]].map(([k, label]) => /** @type {[string, string[]]} */ ([label, lines.filter((_, i) => kinds[i] === k)]))
        : [["", lines]];
      for (const [label, items] of groups) {
        if (!items.length) continue;
        if (label) {
          // Under a version heading when several versions are listed, otherwise straight under the title.
          const h = document.createElement(versions.length > 1 ? "h3" : "h2");
          h.className = "wn-kind";
          h.textContent = label;
          body.appendChild(h);
        }
        const ul = document.createElement("ul");
        ul.className = "wn-list";
        for (const text of items) {
          const li = document.createElement("li");
          li.textContent = text;
          ul.appendChild(li);
        }
        body.appendChild(ul);
      }
    }
    window.GOGPlusI18n?.apply(lang);
    $("wnClose").addEventListener("click", () => window.close());
    void tx;
  }

  document.addEventListener("DOMContentLoaded", init, { once: true });
})();
