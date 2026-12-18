import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { resetEnv, getLocal } from "./helpers/content-env.js";

// Regression tests for the fixes that open 5.0.0. Each one fails on 4.5.2.

const setLocal = (items) => new Promise((r) => chrome.storage.local.set(items, r));
const setSync = (items) => new Promise((r) => chrome.storage.sync.set(items, r));
const getSync = (keys) => new Promise((r) => chrome.storage.sync.get(keys, r));
const settle = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const created = () => chrome.notifications.create.mock.calls;
const L = () => globalThis.__chromeListeners;

/** The local calendar day, `n` days ago. */
function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function loadBackground() {
  globalThis.__resetChromeStores();
  vi.resetModules();
  for (const k of ["alarm", "onMessage", "onInstalled"]) L()[k].length = 0;
  L().notificationClicked = [];
  chrome.notifications.onClicked = { addListener: (fn) => L().notificationClicked.push(fn) };
  chrome.notifications.clear = vi.fn();
  await import("../extension/lib/defaults.js");
  await import("../extension/lib/storage.js");
  await import("../extension/background/background.js");
}
const fireDaily = () => L().alarm.forEach((fn) => fn({ name: "gog-plus-daily" }));
function fireMessage(msg, sender = {}) {
  return new Promise((done) => {
    let waits = false;
    for (const fn of L().onMessage) if (fn(msg, sender, done)) waits = true;
    if (!waits) done(undefined);
  });
}
const SEND = chrome.runtime.sendMessage;

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  chrome.runtime.sendMessage = SEND;
  delete chrome.storage.local.QUOTA_BYTES;
});

describe("alerts only speak about a price seen in the last 48 hours", () => {
  beforeEach(loadBackground);
  const alert = { hades: { threshold: 50, currency: "USD", createdAt: 0 } };

  it("stays silent about an old price, for game, wishlist and tag alerts", async () => {
    await setSync({ desktopNotifications: true, wishlistPriceAlerts: true, wishlistAlertPercent: 20 });
    await setLocal({
      priceAlerts: alert,
      wishlistSlugs: ["hades"],
      tags: { hades: ["rpg"] },
      tagAlerts: { rpg: { threshold: 50, currency: "USD" } },
      priceHistory: { hades: [{ d: daysAgo(90), p: 100, c: "USD" }, { d: daysAgo(30), p: 10, c: "USD" }] },
    });
    fireDaily();
    await settle();
    expect(created()).toHaveLength(0);
    expect((await getLocal(["notifLog"])).notifLog || {}).toEqual({});
  });

  it("uses the last day the price was seen, not the day it first appeared", async () => {
    await setSync({ desktopNotifications: true });
    await setLocal({ priceAlerts: alert, priceHistory: { hades: [{ d: daysAgo(40), l: daysAgo(1), p: 45, c: "USD" }] } });
    fireDaily();
    await vi.waitFor(() => expect(created()).toHaveLength(1));
  });

  it("leaves month-old prices out of the weekly digest", async () => {
    await setLocal({ priceAlerts: alert, priceHistory: { hades: [{ d: daysAgo(30), p: 10, c: "USD" }] } });
    await fireMessage({ type: "force-digest-refresh" });
    expect((await getLocal(["weeklyDigest"])).weeklyDigest.priceAlertHits).toEqual([]);
  });
});

describe("clicking a notification", () => {
  beforeEach(loadBackground);
  const click = async (id) => {
    for (const fn of L().notificationClicked) await fn(id);
    return chrome.tabs.create.mock.calls.map((c) => c[0].url);
  };
  it("opens the game it is about and dismisses it", async () => {
    expect(await click("priceAlert:hades:50")).toEqual(["https://www.gog.com/en/game/hades"]);
    expect(chrome.notifications.clear).toHaveBeenCalledWith("priceAlert:hades:50");
  });
  it("opens the wishlist, the store or the dashboard for the others", async () => {
    expect(await click("wishlist-jump:1")).toEqual(["https://www.gog.com/en/account/wishlist"]);
    expect((await click("sale:Summer"))[1]).toBe("https://www.gog.com/en");
    expect((await click("batch:1"))[2]).toContain("tags/tags.html");
  });
  it("never builds an address from something that isn't a slug", async () => {
    expect((await click("priceAlert:../../evil:5"))[0]).toContain("tags/tags.html");
  });
});

describe("notification language", () => {
  beforeEach(loadBackground);
  it("follows the interface language", async () => {
    await setSync({ desktopNotifications: true, uiLanguage: "he" });
    await setLocal({
      priceAlerts: { hades: { threshold: 50, currency: "USD", createdAt: 0 } },
      priceHistory: { hades: [{ d: daysAgo(0), p: 45, c: "USD" }] },
    });
    fireDaily();
    await vi.waitFor(() => expect(created()).toHaveLength(1));
    expect(created()[0][1].title).toMatch(/[\u0590-\u05FF].*Hades/);
    expect(created()[0][1].message).toContain("$45.00");
  });
  it("has every message in all nine languages, with the same placeholders", async () => {
    const { TEXT, LANGS } = self.GOGPlusNotifyText;
    expect(LANGS).toHaveLength(9);
    const slots = (s) => (s.match(/\{\w+\}/g) || []).sort();
    for (const lang of LANGS) {
      expect(Object.keys(TEXT[lang]).sort(), lang).toEqual(Object.keys(TEXT.en).sort());
      for (const [k, v] of Object.entries(TEXT[lang])) expect(slots(v), `${lang}.${k}`).toEqual(slots(TEXT.en[k]));
    }
  });
});

describe("price history has one writer", () => {
  beforeEach(loadBackground);
  it("loses nothing when many tabs report at once", async () => {
    const slugs = Array.from({ length: 25 }, (_, i) => `game_${i}`);
    await Promise.all(slugs.map((slug) => fireMessage({ type: "price-observed", slug, price: 9.99, currency: "USD" })));
    expect(Object.keys((await getLocal(["priceHistory"])).priceHistory).sort()).toEqual([...slugs].sort());
  });
  it("refuses a report that isn't a price", async () => {
    for (const bad of [{ slug: "__proto__", price: 1, currency: "USD" }, { slug: "a", price: -1, currency: "USD" }, { slug: "a", price: 1, currency: "dollars" }]) {
      expect(await fireMessage({ type: "price-observed", ...bad })).toEqual({ ok: false });
    }
    expect((await getLocal(["priceHistory"])).priceHistory || {}).toEqual({});
  });
  it("the content script reports and does not write", async () => {
    resetEnv({ path: "/en/game/hades" });
    const sent = [];
    chrome.runtime.sendMessage = (m, cb) => { sent.push(m); cb?.({ ok: true }); };
    await window.GOGPlusPriceHistory.record("hades", 9.99, "USD", 19.99);
    expect(sent).toEqual([{ type: "price-observed", slug: "hades", price: 9.99, currency: "USD", base: 19.99 }]);
    expect((await getLocal(["priceHistory"])).priceHistory).toBeUndefined();
  });
});

describe("prices in different currencies are not compared as bare numbers", () => {
  const mixed = [{ d: "2026-01-01", p: 10, c: "USD" }, { d: "2026-02-01", p: 30, c: "ILS" }];
  it("lowest() converts, and skips what it cannot convert", async () => {
    resetEnv();
    await setLocal({ priceHistory: { g: mixed } });
    // 30 ILS at 4 per dollar is 7.5 USD: cheaper than 10 USD although 10 < 30.
    expect(await window.GOGPlusPriceHistory.lowest("g", "USD", { ILS: 4 })).toMatchObject({ price: 7.5, currency: "USD", date: "2026-02-01" });
    expect(await window.GOGPlusPriceHistory.lowest("g", "USD", {})).toMatchObject({ price: 10, date: "2026-01-01" });
    expect(await window.GOGPlusPriceHistory.lowest("g")).toMatchObject({ price: 30, currency: "ILS" });
  });
});

describe("which price on a game page is recorded", () => {
  const { maybeRecordPriceHistory } = window.GOGPlusGamePage;
  const recorded = async (html) => {
    resetEnv({ path: "/en/game/hades", settings: { priceHistoryTracking: true }, bodyClass: "_prices-in-usd" });
    const sent = [];
    chrome.runtime.sendMessage = (m, cb) => { if (m.type === "price-observed") sent.push(m.price); cb?.({ ok: true }); };
    document.body.insertAdjacentHTML("afterbegin", html);
    await maybeRecordPriceHistory("hades");
    // 4.5.2 wrote storage itself: look there too, so these tests fail on it.
    const { priceHistory = {} } = await getLocal(["priceHistory"]);
    return [...sent, ...(priceHistory.hades || []).map((e) => e.p)];
  };
  it("never takes the price of another game shown on the page", async () => {
    expect(await recorded(`<h1>Hades</h1><a href="/en/game/other"><span class="product-price">$0.99</span></a>`)).toEqual([]);
  });
  it("reads the buy area when the usual hook is missing, ignoring the struck-through price", async () => {
    expect(await recorded(`<div class="product-actions"><s class="product-price">$24.99</s><span class="product-price">$12.49</span></div>
      <a href="/en/game/other"><span class="product-price">$0.99</span></a>`)).toEqual([12.49]);
  });
  it("records nothing when the buy area shows two different prices", async () => {
    expect(await recorded(`<div class="product-actions"><span class="product-price">$24.99</span><span class="product-price">$12.49</span></div>`)).toEqual([]);
  });
});

describe("the remembered wishlist", () => {
  beforeEach(loadBackground);
  const report = (slugs, complete) => fireMessage({ type: "wishlist-report", discountedCount: 0, total: slugs.length, slugs, complete });
  const known = async () => (await getLocal(["wishlistSlugs"])).wishlistSlugs;
  it("keeps games a partial read did not show, and drops them only after a complete one", async () => {
    await setLocal({ wishlistSlugs: ["a", "b", "c"] });
    await report(["c", "d"], false);
    expect([...(await known())].sort()).toEqual(["a", "b", "c", "d"]);
    await report([], false);
    expect(await known()).toHaveLength(4);
    await report(["a", "d"], true);
    expect(await known()).toEqual(["a", "d"]);
  });
  it("a failed write answers the tab and does not block the next report", async () => {
    await setLocal({ wishlistSlugs: ["a"] });
    const set = vi.spyOn(self.GOGPlusStorage, "set").mockRejectedValueOnce(new Error("quota"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await report(["b"], false)).toEqual({ ok: true });
    set.mockRestore();
    await report(["c"], false);
    expect([...(await known())].sort()).toEqual(["a", "c"]);
    vi.restoreAllMocks();
  });
  it("loses no page when two tabs report different pages at the same time", async () => {
    await setLocal({ wishlistSlugs: ["a"] });
    await Promise.all([report(["b"], false), report(["c"], false), report(["d"], false)]);
    expect([...(await known())].sort()).toEqual(["a", "b", "c", "d"]);
  });
});

describe("clearing price history goes through the worker's history queue", () => {
  beforeEach(loadBackground);
  const h = () => ({ a: [{ d: "2026-01-01", p: 5, c: "USD" }], b: [{ d: "2026-01-01", p: 6, c: "USD" }] });
  it("forgets the named games, or all of them", async () => {
    await setLocal({ priceHistory: h() });
    expect(await fireMessage({ type: "forget-price-history", slugs: ["a"] })).toEqual({ ok: true });
    expect(Object.keys((await getLocal(["priceHistory"])).priceHistory)).toEqual(["b"]);
    await fireMessage({ type: "forget-price-history", slugs: "all" });
    expect((await getLocal(["priceHistory"])).priceHistory).toEqual({});
    expect(await fireMessage({ type: "forget-price-history", slugs: 7 })).toEqual({ ok: false });
  });
  it("ignores the request from a web page's content script", async () => {
    await setLocal({ priceHistory: h() });
    expect(await fireMessage({ type: "forget-price-history", slugs: "all" }, { tab: { id: 1 }, url: "https://www.gog.com/en/" })).toBeUndefined();
    expect(Object.keys((await getLocal(["priceHistory"])).priceHistory)).toEqual(["a", "b"]);
  });
});

describe("prices the wishlist page showed", () => {
  beforeEach(loadBackground);
  it("a later page adds its games without touching the sale count", async () => {
    await setLocal({ wishlistCache: { discountedCount: 4, total: 100 }, wishlistSlugs: ["a"] });
    await fireMessage({ type: "wishlist-report", discountedCount: 1, total: 20, slugs: ["b"], complete: false, partial: true });
    const s = await getLocal(["wishlistCache", "wishlistSlugs"]);
    expect(s.wishlistCache).toEqual({ discountedCount: 4, total: 100 });
    expect(s.wishlistSlugs).toEqual(["b", "a"]);
  });

  const report = (prices) => fireMessage({ type: "wishlist-report", discountedCount: 0, total: 1, slugs: ["a"], complete: false, prices });
  const stored = async () => (await getLocal(["priceHistory"])).priceHistory || {};
  it("are all recorded, in one write, and join what is already known", async () => {
    await setLocal({ priceHistory: { a: [{ d: "2026-01-01", p: 20, c: "USD" }] } });
    await report([{ slug: "a", price: 10, currency: "USD" }, { slug: "b", price: 5, currency: "EUR" }]);
    const h = await stored();
    expect(h.a.map((e) => e.p)).toEqual([20, 10]);
    expect(h.b).toHaveLength(1);
  });
  it("skips broken items and a report with none", async () => {
    await report([null, { slug: "__proto__", price: 1, currency: "USD" }, { slug: "c", price: 0, currency: "USD" }, { slug: "d", price: 3, currency: "??" }]);
    await report(undefined);
    expect(await stored()).toEqual({});
  });
});

describe("knowing that the whole wishlist is on the page", () => {
  // happy-dom lays nothing out: give every element a size, as if it were visible.
  beforeEach(() => vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ width: 10, height: 10 }));
  afterEach(() => vi.restoreAllMocks());
  const whole = (extra = "", path = "/en/account/wishlist") => {
    resetEnv({ path });
    document.body.insertAdjacentHTML("afterbegin", `<div class="account"><div class="list">
      <div class="product-row product-row--wishlist" gog-product="1"><a href="/en/game/a">A</a></div></div>${extra}</div>`);
    return window.GOGPlusGogDom.wishlistIsWhole();
  };
  it("a plain list is whole; a pager or a typed search says there may be more", () => {
    expect(whole()).toBe(true);
    expect(whole(`<div class="list-pagination pagination">1 / 3</div>`)).toBe(false);
    expect(whole(`<input type="text" value="witcher">`)).toBe(false);
    expect(whole(`<input type="text" value="">`)).toBe(true);
    expect(whole("", "/en/account/wishlist?page=2")).toBe(false);
  });
  it("a drawn list with no game in it is empty; one that is loading, filtered or unknown is not", () => {
    const empty = (html, path = "/en/account/wishlist") => {
      resetEnv({ path });
      document.body.insertAdjacentHTML("afterbegin", html);
      return window.GOGPlusGogDom.wishlistIsEmpty();
    };
    expect(empty(`<div class="account__products"><p>Nothing here</p></div>`)).toBe(true);
    expect(empty("")).toBe(false);
    expect(empty(`<div class="account__products"><i class="spinner"></i></div>`)).toBe(false);
    expect(empty(`<div class="account__products"><a href="/en/game/a">A</a></div>`)).toBe(false);
    expect(empty(`<div class="account__products"></div>`, "/en/account/wishlist?page=2")).toBe(false);
  });
  it("a page without rows proves nothing", () => {
    resetEnv({ path: "/en/account/wishlist" });
    expect(window.GOGPlusGogDom.wishlistIsWhole()).toBe(false);
  });
});

describe("defaults for a new install", () => {
  it("assume no country, currency or tax", () => {
    expect(window.GOG_PLUS_DEFAULTS).toMatchObject({ targetCurrency: "none", taxEstimator: false, vatPercent: 0, vatLabel: "", regionPreset: "none" });
  });
  it("forget saved languages that came from reading only the first one", async () => {
    await setSync({ settingsVersion: 3 });
    const en = { English: { a: true, t: true } };
    const two = { ...en, polski: { a: false, t: true } };
    await setLocal({ gameFacts: { a: { title: "A", langs: en }, b: { title: "B", langs: two }, c: { title: "C" } } });
    await window.GOGPlusMigrations.run();
    expect((await getLocal(["gameFacts"])).gameFacts).toEqual({ a: { title: "A" }, b: { title: "B", langs: two }, c: { title: "C" } });
  });
  it("pin what an existing user was silently relying on", async () => {
    globalThis.__resetChromeStores();
    await import("../extension/lib/migrations.js");
    await setSync({ settingsVersion: 3, targetCurrency: "EUR" });
    await window.GOGPlusMigrations.run();
    expect(await getSync(null)).toMatchObject({ settingsVersion: 4, targetCurrency: "EUR", taxEstimator: true, vatPercent: 18, regionPreset: "il" });
  });
  it("pin nothing on a fresh install", async () => {
    globalThis.__resetChromeStores();
    await window.GOGPlusMigrations.run();
    expect((await getSync(null)).vatPercent).toBeUndefined();
  });
});

describe("importing a backup", () => {
  it("keeps as many price points as the setting allows", () => {
    const max = window.GOGPlusValidate.HISTORY_LIMITS.max;
    const pts = Array.from({ length: max + 5 }, (_, i) => ({ d: "2026-01-01", p: i + 1, c: "USD" }));
    const { clean } = window.GOGPlusValidate.sanitizeStorage({ priceHistory: { g: pts } }, window.GOG_PLUS_DEFAULTS);
    expect(max).toBe(500);
    expect(clean.priceHistory.g).toHaveLength(500);
  });
});

describe("wording and site", () => {
  const read = (p) => readFileSync(resolve(__dirname, "..", p), "utf8");
  it("does not call what one browser saw an all-time low", () => {
    for (const f of ["content/features/game-page.js", "content/features/card-badges.js", "tags/features/stats.js", "popup/popup.html", "lib/i18n.js"]) {
      expect(read(`extension/${f}`), f).not.toMatch(/all-time low/i);
    }
  });
  it("the website no longer says the extension is missing from the Chrome Web Store", () => {
    expect(read("docs/index.html")).not.toContain("Not on the Chrome Web Store yet");
  });
  it("the storage card uses the browser's own quota", () => {
    expect(read("extension/tags/features/stats.js")).toContain("QUOTA_BYTES");
  });
});
