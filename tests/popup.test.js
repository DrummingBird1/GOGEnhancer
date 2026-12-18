import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { dayOffset } from "./helpers/days.js";

await import("../extension/lib/defaults.js");
await import("../extension/lib/i18n.js");
await import("../extension/lib/storage.js");
await import("../extension/lib/changelog.js");
await import("../extension/lib/digest-html.js");

await import("../extension/lib/validate.js");
await import("../extension/lib/history-core.js");
await import("../extension/lib/deals.js");
await import("../extension/lib/purchases.js");
await import("../extension/lib/verdict.js");
await import("../extension/lib/watch-view.js");

/** The page's own markup, so the test can't drift from what ships. */
const fixtureHtml = () =>
  /<body[^>]*>([\s\S]*)<\/body>/i.exec(readFileSync(resolve(__dirname, "../extension/popup/popup.html"), "utf8"))[1].replace(/<script[\s\S]*?<\/script>/gi, "");

const $ = (id) => document.getElementById(id);
const setLocal = (o) => new Promise((r) => chrome.storage.local.set(o, r));
/** Months at 20, one sale at 12, then `price` seen `ago` days ago. */
const history = (price, ago = 0) => [
  { d: dayOffset(200), p: 20, c: "USD" }, { d: dayOffset(150), p: 12, c: "USD" }, { d: dayOffset(140), p: 20, c: "USD" }, { d: dayOffset(ago), p: price, c: "USD" },
];
const names = (id) => [...document.querySelectorAll(`#${id} .watch-name`)].map((n) => n.textContent);

async function bootPopup() {
  document.body.innerHTML = fixtureHtml();
  await import("../extension/popup/popup.js");
  document.dispatchEvent(new Event("DOMContentLoaded"));
  // load() is async (storage.get) — flush microtasks before asserting.
  await new Promise((r) => setTimeout(r, 0));
}

const ORIGINAL_GET_MANIFEST = chrome.runtime.getManifest;

beforeEach(() => {
  globalThis.__resetChromeStores();
  vi.resetModules();
  chrome.runtime.getManifest = ORIGINAL_GET_MANIFEST;
});

describe("popup load()", () => {
  it("reflects stored settings into the master toggle and the currency", async () => {
    await new Promise((r) =>
      chrome.storage.sync.set({ enabled: false, targetCurrency: "EUR" }, r)
    );
    await bootPopup();
    expect(document.getElementById("masterEnabled").checked).toBe(false);
    expect(document.getElementById("targetCurrency").value).toBe("EUR");
    expect(document.body.classList.contains("disabled")).toBe(true);
  });

  it("falls back to bundled-rates copy when no rate has ever been fetched", async () => {
    await bootPopup();
    expect(document.getElementById("rateStrip").textContent).toContain("bundled rates");
  });

  it("shows the fresh rate and age once rates have been fetched", async () => {
    await new Promise((r) =>
      chrome.storage.sync.set(
        { targetCurrency: "ILS", rates: { ILS: 3.7 }, ratesUpdatedAt: Date.now() - 2 * 3600000 },
        r
      )
    );
    await bootPopup();
    const text = document.getElementById("rateStrip").textContent;
    expect(text).toContain("1 USD = 3.700 ILS");
    expect(text).toContain("2h ago");
  });

  it("flags a stale-fetch error on the rate strip", async () => {
    await new Promise((r) =>
      chrome.storage.sync.set({ ratesUpdatedAt: Date.now(), lastFxError: "network down" }, r)
    );
    await bootPopup();
    const el = document.getElementById("rateStrip");
    expect(el.classList.contains("has-error")).toBe(true);
    expect(el.textContent).toContain("refresh failed");
  });
});

describe("What's new panel", () => {
  it("stays hidden once lastSeenVersion matches the installed version", async () => {
    await new Promise((r) => chrome.storage.local.set({ lastSeenVersion: "2.9.0" }, r));
    await bootPopup();
    expect(document.getElementById("whatsNew").hidden).toBe(true);
  });

  it("shows bullets for a version newer than lastSeenVersion", async () => {
    // Pin "current version" to a real CHANGELOG key so this doesn't depend
    // on a changelog entry existing yet for whatever this shim's default
    // getManifest() version is.
    const known = Object.keys(window.GOGPlusChangelog.CHANGELOG).sort(
      window.GOGPlusChangelog.compareVersions
    );
    const target = known[known.length - 1];
    chrome.runtime.getManifest = () => ({ version: target });
    await new Promise((r) => chrome.storage.local.set({ lastSeenVersion: "" }, r));
    await bootPopup();
    const panel = document.getElementById("whatsNew");
    expect(panel.hidden).toBe(false);
    expect(document.getElementById("whatsNewList").children.length).toBeGreaterThan(0);
  });

  it("shows the new version's first four lines and a link to its what's-new page", async () => {
    const many = Array.from({ length: 11 }, (_, i) => `change ${i + 1}`);
    window.GOGPlusChangelog.CHANGELOG["9.9.9"] = many;
    chrome.runtime.getManifest = () => ({ version: "9.9.9" });
    await new Promise((r) => chrome.storage.local.set({ lastSeenVersion: "9.0.0" }, r));
    try {
      await bootPopup();
      const items = [...document.getElementById("whatsNewList").children];
      expect(items.filter((li) => !li.classList.contains("whatsnew-more")).map((li) => li.textContent)).toEqual(many.slice(0, 4));
      const more = items.find((li) => li.classList.contains("whatsnew-more")).querySelector("a");
      expect(more.textContent).toBe("Everything new in this version");
      expect(more.href).toBe("chrome-extension://test-id/tour/whatsnew.html?from=9.0.0");
      expect(more.rel).toContain("noopener");
      expect(document.getElementById("whatsNewLink").href).toBe("chrome-extension://test-id/tour/whatsnew.html");
    } finally {
      delete window.GOGPlusChangelog.CHANGELOG["9.9.9"];
    }
  });

  it("hides the summary on Got it and keeps the what's-new link", async () => {
    window.GOGPlusChangelog.CHANGELOG["9.9.8"] = ["only one"];
    chrome.runtime.getManifest = () => ({ version: "9.9.8" });
    await new Promise((r) => chrome.storage.local.set({ lastSeenVersion: "" }, r));
    try {
      await bootPopup();
      expect(document.querySelectorAll("#whatsNewList li:not(.whatsnew-more)")).toHaveLength(1);
      document.getElementById("whatsNewDismiss").click();
      await vi.waitFor(async () => expect((await new Promise((r) => chrome.storage.local.get("lastSeenVersion", r))).lastSeenVersion).toBe("9.9.8"));
      expect(document.getElementById("whatsNew").hidden).toBe(true);
      expect(document.getElementById("whatsNewLink").hidden).toBe(false);
    } finally {
      delete window.GOGPlusChangelog.CHANGELOG["9.9.8"];
    }
  });


  it("dismiss button hides the panel and persists lastSeenVersion", async () => {
    const known = Object.keys(window.GOGPlusChangelog.CHANGELOG).sort(
      window.GOGPlusChangelog.compareVersions
    );
    const target = known[known.length - 1];
    chrome.runtime.getManifest = () => ({ version: target });
    await new Promise((r) => chrome.storage.local.set({ lastSeenVersion: "" }, r));
    await bootPopup();
    document.getElementById("whatsNewDismiss").click();
    await new Promise((r) => setTimeout(r, 0));
    expect(document.getElementById("whatsNew").hidden).toBe(true);
    const s = await new Promise((r) => chrome.storage.local.get(["lastSeenVersion"], r));
    expect(s.lastSeenVersion).toBe(target);
  });
});

describe("binding — writes back to storage on change", () => {
  it("toggling masterEnabled saves it and updates the disabled class immediately", async () => {
    await bootPopup();
    const el = document.getElementById("masterEnabled");
    el.checked = false;
    el.dispatchEvent(new Event("change"));
    expect(document.body.classList.contains("disabled")).toBe(true);
  });

  it("changing currency also flips currencyConverter off for 'none'", async () => {
    await bootPopup();
    const sel = document.getElementById("targetCurrency");
    sel.value = "none";
    sel.dispatchEvent(new Event("change"));
    const s = await new Promise((r) =>
      chrome.storage.sync.get(["targetCurrency", "currencyConverter"], r)
    );
    expect(s.targetCurrency).toBe("none");
    expect(s.currencyConverter).toBe(false);
  });
});

describe("footer buttons", () => {
  it("openOptions opens the options page", async () => {
    await bootPopup();
    document.getElementById("openOptions").click();
    expect(chrome.runtime.openOptionsPage).toHaveBeenCalled();
  });

  it("openTags opens the tag dashboard in a new tab", async () => {
    await bootPopup();
    document.getElementById("openTags").click();
    expect(chrome.tabs.create).toHaveBeenCalledWith({
      url: expect.stringContaining("tags/tags.html"),
    });
  });

  it("reload queries the active tab and reloads it", async () => {
    await bootPopup();
    document.getElementById("reload").click();
    expect(chrome.tabs.query).toHaveBeenCalled();
  });
});

describe("what is worth knowing now", () => {
  it("says so when nothing is watched yet", async () => {
    await bootPopup();
    for (const id of ["goodList", "endingList", "alertsList"]) expect($(id).hidden, id).toBe(true);
    for (const id of ["goodEmpty", "endingEmpty", "alertsEmpty"]) expect($(id).hidden, id).toBe(false);
    expect($("watchNote").textContent).toContain("Nothing is being watched yet");
  });

  it("lists a good price with its age, linked to the game page", async () => {
    await setLocal({ wishlistSlugs: ["disco_elysium", "dear"], priceHistory: { disco_elysium: history(11, 1), dear: history(19) } });
    await bootPopup();
    expect(names("goodList")).toEqual(["Disco Elysium"]);
    const a = document.querySelector("#goodList a");
    expect(a.href).toBe("https://www.gog.com/en/game/disco_elysium");
    expect(a.rel).toContain("noopener");
    expect(a.textContent).toContain("$11.00");
    expect([...a.querySelectorAll(".watch-fact")].map((e) => e.textContent)).toEqual(["the lowest you've seen", "seen yesterday"]);
    expect($("watchNote").textContent).toMatch(/^Watching 2 games\./);
  });

  it("never presents an old price as a good one or as a reached alert", async () => {
    await setLocal({ wishlistSlugs: ["hades"], priceAlerts: { hades: { threshold: 15, currency: "USD" } }, priceHistory: { hades: history(11, 30) } });
    await bootPopup();
    expect(names("goodList")).toEqual([]);
    expect(names("alertsList")).toEqual([]);
  });

  it("shows a refund window about to close, and an alert that was reached with its target", async () => {
    await setLocal({
      purchaseLog: { hades: { date: dayOffset(28) } },
      priceAlerts: { celeste: { threshold: 15, currency: "USD" } },
      priceHistory: { celeste: [{ d: dayOffset(0), p: 9.99, c: "USD" }] },
    });
    await bootPopup();
    expect(names("endingList")).toEqual(["Hades"]);
    expect($("endingList").textContent).toContain("refund window");
    expect(names("alertsList")).toEqual(["Celeste"]);
    expect($("alertsList").textContent).toContain("your target: $15.00");
  });

  it("stays short: four rows, then a button to the full list", async () => {
    const slugs = ["a", "b", "c", "d", "e", "f"];
    await setLocal({ wishlistSlugs: slugs, priceHistory: Object.fromEntries(slugs.map((x) => [x, history(11)])) });
    await bootPopup();
    expect(names("goodList")).toHaveLength(4);
    expect($("goodMore").textContent).toBe("Show all 6");
    $("goodMore").click();
    expect(chrome.tabs.create).toHaveBeenCalledWith({ url: expect.stringContaining("tags/tags.html#watching") });
  });

  it("shows a title from a page as text, never as markup", async () => {
    await setLocal({ wishlistSlugs: ["x"], gameFacts: { x: { title: "<img src=x onerror=1>" } }, priceHistory: { x: history(11) } });
    await bootPopup();
    expect(names("goodList")).toEqual(["<img src=x onerror=1>"]);
    expect(document.querySelector("#goodList img")).toBeNull();
  });
});

describe("saving the weekly digest from the popup", () => {
  it("saves the digest as a self-contained web page", async () => {
    await new Promise((r) =>
      chrome.storage.local.set(
        { weeklyDigest: { generatedAt: Date.parse("2026-10-03T12:00:00Z"), dropsThisWeek: 0, refundClosing: [{ slug: "hades", daysLeft: 2 }], priceAlertHits: [], wishlistDrops: [] } },
        r
      )
    );
    await bootPopup();
    const made = [];
    const clicked = [];
    URL.createObjectURL = vi.fn((blob) => {
      made.push(blob);
      return "blob:digest";
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function () {
      clicked.push(this.download);
    });
    document.getElementById("digestDownload").click();
    await new Promise((r) => setTimeout(r, 0));
    expect(clicked).toEqual(["gog-enhancer-digest-2026-10-03.html"]);
    expect(made[0].type).toBe("text/html");
    const html = await made[0].text();
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("Hades");
    expect(html).toContain("closes in 2 days");
    expect(html).not.toMatch(/<script/i);
  });

  it("does nothing when there is no digest to save", async () => {
    await bootPopup();
    URL.createObjectURL = vi.fn();
    document.getElementById("digestDownload").click();
    await new Promise((r) => setTimeout(r, 0));
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("offers no button when there is no weeklyDigest yet (fresh install, alarm hasn't fired)", async () => {
    await bootPopup();
    expect($("digestDownload").hidden).toBe(true);
  });

  it("offers no button when the digest exists but has nothing actionable, even with a nonzero dropsThisWeek trivia count", async () => {
    await new Promise((r) =>
      chrome.storage.local.set(
        {
          weeklyDigest: {
            generatedAt: Date.now(),
            dropsThisWeek: 12,
            refundClosing: [],
            priceAlertHits: [],
            wishlistDrops: [],
          },
        },
        r
      )
    );
    await bootPopup();
    expect($("digestDownload").hidden).toBe(true);
  });
});
