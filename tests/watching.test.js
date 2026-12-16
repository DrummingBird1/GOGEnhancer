import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { dayOffset } from "./helpers/days.js";

await import("../extension/lib/defaults.js");
await import("../extension/lib/storage.js");
await import("../extension/lib/validate.js");
await import("../extension/lib/currency-format.js");
await import("../extension/lib/history-core.js");
await import("../extension/lib/purchases.js");
await import("../extension/lib/deals.js");
await import("../extension/lib/verdict.js");
await import("../extension/lib/watch-view.js");
await import("../extension/tags/state.js");

// The dashboard's Watching view, on the page's own markup.
const state = window.GOGPlusTagsState;
const $ = (id) => document.getElementById(id);
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const getLocal = (k) => new Promise((r) => chrome.storage.local.get(k, r));
const setLocal = (o) => new Promise((r) => chrome.storage.local.set(o, r));
const rows = () => [...$("watchBody").children].map((r) => r.querySelector("a").textContent);
const row = (title) => [...$("watchBody").children].find((r) => r.querySelector("a").textContent === title);
const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(readFileSync(resolve(__dirname, "../extension/tags/tags.html"), "utf8"))[1].replace(/<script[\s\S]*?<\/script>/gi, "");

beforeEach(async () => {
  globalThis.__resetChromeStores();
  vi.resetModules();
  document.body.innerHTML = body;
  history.replaceState(null, "", "#watching");
  const alerts = { hades: { threshold: 15, currency: "USD", createdAt: 1 } };
  Object.assign(state, {
    allWishlistSlugs: ["hades", "celeste"], alerts, tagAlerts: { soon: { threshold: 5, currency: "USD" } }, allTags: { fez: ["soon"] },
    allHistory: { hades: [{ d: dayOffset(0), p: 11, c: "USD" }] }, allFacts: {}, allOwned: {}, allPurchases: {}, watchMuted: {}, rates: {}, targetCurrency: "none",
  });
  await setLocal({ priceAlerts: structuredClone(alerts) });
  await import("../extension/tags/features/watching.js");
  window.GOGPlusTagsWatching.bind();
});

describe("the Watching view", () => {
  it("opens from the address and lists every watched game, reached targets first", () => {
    expect($("watchingView").hidden).toBe(false);
    expect($("libraryView").hidden).toBe(true);
    expect(rows()).toEqual(["Hades", "Celeste", "Fez"]);
    expect(row("Hades").textContent).toContain("target reached");
    expect(row("Celeste").textContent).toContain("not seen yet");
    expect(row("Fez").textContent).toContain("by tag: $5.00");
  });

  it("switches views by click and by arrow key, with one tab stop", () => {
    $("tabLibrary").click();
    expect($("libraryView").hidden).toBe(false);
    expect([$("tabLibrary").tabIndex, $("tabWatching").tabIndex]).toEqual([0, -1]);
    $("tabLibrary").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    expect($("watchingView").hidden).toBe(false);
    expect($("tabWatching").getAttribute("aria-selected")).toBe("true");
  });

  it("saving a target leaves the next box, and what is typed in it, alone", async () => {
    await tick(30); // happy-dom delivers a late hashchange from the previous test; browsers send none for replaceState
    const box = (title) => row(title).querySelector("input");
    box("Hades").value = "12";
    box("Hades").dispatchEvent(new Event("change"));
    const next = box("Celeste");
    next.focus();
    next.value = "7";
    await tick(50);
    expect(next.isConnected).toBe(true); // a click already on its way still lands
    await tick(400);
    expect((await getLocal(["priceAlerts"])).priceAlerts.hades.threshold).toBe(12);
    expect(document.activeElement).toBe(box("Celeste"));
    expect(box("Celeste").value).toBe("7");
  });

  it("filters by text and by reason", () => {
    $("watchSearch").value = "cel";
    $("watchSearch").dispatchEvent(new Event("input"));
    expect(rows()).toEqual(["Celeste"]);
    $("watchSearch").value = "";
    $("watchSearch").dispatchEvent(new Event("input"));
    $("watchSource").value = "tag";
    $("watchSource").dispatchEvent(new Event("change"));
    expect(rows()).toEqual(["Fez"]);
  });

  it("saves a target, removes it when emptied, and refuses a bad one", async () => {
    const set = async (title, v) => {
      const i = row(title).querySelector("input");
      i.value = v;
      i.dispatchEvent(new Event("change"));
      await tick();
      return (await getLocal(["priceAlerts"])).priceAlerts;
    };
    expect((await set("Celeste", "7.5")).celeste).toMatchObject({ threshold: 7.5, currency: "USD" });
    expect((await set("Celeste", "-3")).celeste.threshold).toBe(7.5);
    expect(await set("Celeste", "")).not.toHaveProperty("celeste");
  });

  it("stops watching a game and puts everything back with Undo", async () => {
    row("Hades").querySelector("button").click();
    await tick();
    expect(rows()).toEqual(["Celeste", "Fez"]);
    let s = await getLocal(["priceAlerts", "watchMuted"]);
    expect(s.priceAlerts).toEqual({});
    expect(s.watchMuted).toEqual({ hades: dayOffset(0) });
    $("watchUndo").click();
    await tick();
    s = await getLocal(["priceAlerts", "watchMuted"]);
    expect(s.priceAlerts.hades.threshold).toBe(15);
    expect(s.watchMuted).toEqual({});
    expect(rows()[0]).toBe("Hades");
    expect($("watchUndo").hidden).toBe(true);
  });

  it("sets one target for the games in the table only, and undoes it without touching newer alerts", async () => {
    $("watchSource").value = "wishlist";
    $("watchSource").dispatchEvent(new Event("change"));
    $("watchAllPrice").value = "9";
    $("watchAllForm").dispatchEvent(new Event("submit", { cancelable: true }));
    await tick();
    const { priceAlerts } = await getLocal(["priceAlerts"]);
    expect(Object.keys(priceAlerts).sort()).toEqual(["celeste", "hades"]);
    expect(priceAlerts.hades.threshold).toBe(9);
    await setLocal({ priceAlerts: { ...priceAlerts, later: { threshold: 1, currency: "USD" } } }); // set on a game page meanwhile
    $("watchUndo").click();
    await tick();
    const after = (await getLocal(["priceAlerts"])).priceAlerts;
    expect(Object.keys(after).sort()).toEqual(["hades", "later"]);
    expect(after.hades.threshold).toBe(15);
  });

  it("shows titles and tags as text", () => {
    state.allFacts = { celeste: { title: "<b>x</b>" } };
    window.GOGPlusTagsWatching.render();
    expect(rows()).toContain("<b>x</b>");
    expect($("watchBody").querySelector("b")).toBeNull();
  });
});
