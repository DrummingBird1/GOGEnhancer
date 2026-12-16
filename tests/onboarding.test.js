import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

await import("../extension/lib/defaults.js");
await import("../extension/lib/i18n.js");
await import("../extension/lib/storage.js");

// The real page, so a control that is renamed or dropped fails here.
const fixtureHtml = () =>
  readFileSync(resolve(__dirname, "../extension/onboarding/onboarding.html"), "utf8")
    .match(/<body[^>]*>([\s\S]*)<\/body>/)[1]
    .replace(/<script[\s\S]*?<\/script>/g, "");

async function bootOnboarding() {
  document.body.innerHTML = fixtureHtml();
  await import("../extension/onboarding/onboarding.js");
  await new Promise((r) => setTimeout(r, 0));
}

const ORIGINAL_GET_MANIFEST = chrome.runtime.getManifest;

beforeEach(() => {
  globalThis.__resetChromeStores();
  vi.resetModules();
  chrome.runtime.getManifest = ORIGINAL_GET_MANIFEST;
  window.scrollTo = vi.fn();
  window.close = vi.fn();
});

describe("boot", () => {
  it("starts on step 1 and sets the version badge", async () => {
    chrome.runtime.getManifest = () => ({ version: "9.9.9" });
    await bootOnboarding();
    expect(document.querySelector('.step[data-step="1"]').classList.contains("active")).toBe(true);
    expect(document.getElementById("onboardingVersion").textContent).toBe("v9.9.9");
  });

  it("applies the stored UI language on load", async () => {
    await new Promise((r) => chrome.storage.sync.set({ uiLanguage: "he" }, r));
    await bootOnboarding();
    expect(document.documentElement.getAttribute("lang")).toBe("he");
  });
});

describe("step 1 — currency", () => {
  it("enables Continue only after a currency is picked", async () => {
    await bootOnboarding();
    expect(document.getElementById("next1").disabled).toBe(true);
    document.querySelector('.currency-card[data-cur="ILS"]').click();
    expect(document.getElementById("next1").disabled).toBe(false);
    expect(document.querySelector('.currency-card[data-cur="ILS"]').classList.contains("selected")).toBe(true);
  });

  it("persists the chosen currency and advances, adding no tax unless asked", async () => {
    await bootOnboarding();
    document.querySelector('.currency-card[data-cur="EUR"]').click();
    document.getElementById("next1").click();
    await new Promise((r) => setTimeout(r, 0));
    const s = await new Promise((r) => chrome.storage.sync.get(["targetCurrency", "currencyConverter", "taxEstimator", "vatPercent"], r));
    expect(s.targetCurrency).toBe("EUR");
    expect(s.taxEstimator).toBe(false);
    expect(s.vatPercent).toBe(0);
    expect(s.currencyConverter).toBe(true);
    expect(document.querySelector('.step[data-step="2"]').classList.contains("active")).toBe(true);
  });

  it("sets currencyConverter to false when 'none' is chosen", async () => {
    await bootOnboarding();
    document.querySelector('.currency-card[data-cur="none"]').click();
    document.getElementById("next1").click();
    await new Promise((r) => setTimeout(r, 0));
    const s = await new Promise((r) => chrome.storage.sync.get(["currencyConverter"], r));
    expect(s.currencyConverter).toBe(false);
  });
});

describe("step 1 — the other currencies", () => {
  it("lists every supported currency that has no card, named in the page's language", async () => {
    await new Promise((r) => chrome.storage.sync.set({ uiLanguage: "de" }, r));
    await bootOnboarding();
    await new Promise((r) => setTimeout(r, 20));
    const values = [...document.querySelectorAll("#moreCurrency option")].map((o) => o.value);
    expect(values).toContain("CHF");
    expect(values).toContain("IDR");
    expect(values).not.toContain("EUR"); // has a card
    expect(document.querySelector('#moreCurrency option[value="CHF"]').textContent).toMatch(/Franken/); // Intl names it in German
  });

  it("picking one enables Continue, deselects the cards and is what gets saved", async () => {
    await bootOnboarding();
    await new Promise((r) => setTimeout(r, 20));
    document.querySelector('.currency-card[data-cur="ILS"]').click();
    const sel = document.getElementById("moreCurrency");
    sel.value = "SEK";
    sel.dispatchEvent(new Event("change"));
    expect(document.querySelector('.currency-card.selected')).toBeNull();
    expect(document.getElementById("next1").disabled).toBe(false);
    document.getElementById("next1").click();
    await new Promise((r) => setTimeout(r, 0));
    const s = await new Promise((r) => chrome.storage.sync.get(["targetCurrency", "currencyConverter"], r));
    expect(s.targetCurrency).toBe("SEK");
    expect(s.currencyConverter).toBe(true);
    // choosing a card again clears the list
    document.querySelector('.currency-card[data-cur="EUR"]').click();
    expect(sel.value).toBe("");
  });
});

const sync = (keys) => new Promise((r) => chrome.storage.sync.get(keys, r));
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("step 1 — tax, only if asked for", () => {
  it("adds the region's tax and keeps the chosen currency", async () => {
    await bootOnboarding();
    document.querySelector('.currency-card[data-cur="ILS"]').click();
    document.querySelector('.region-card[data-preset="uk"]').click();
    document.getElementById("next1").click();
    await tick();
    expect(await sync(["targetCurrency", "vatPercent", "taxEstimator"])).toEqual({ targetCurrency: "ILS", vatPercent: 20, taxEstimator: true });
  });

  it("stays off for a region without tax", async () => {
    await bootOnboarding();
    document.querySelector('.currency-card[data-cur="EUR"]').click();
    document.querySelector('.region-card[data-preset="us"]').click();
    document.getElementById("next1").click();
    await tick();
    expect((await sync(["taxEstimator"])).taxEstimator).toBe(false);
  });
});

describe("step 2 — notifications and finish", () => {
  it("leaves notifications off when nothing is ticked, and completes the setup", async () => {
    await bootOnboarding();
    document.getElementById("finish").click();
    await tick();
    expect(await sync(["desktopNotifications", "wishlistPriceAlerts", "onboardingComplete"])).toEqual({
      desktopNotifications: false, wishlistPriceAlerts: false, onboardingComplete: true,
    });
    expect(document.querySelector('.step[data-step="3"]').classList.contains("active")).toBe(true);
  });

  it("ticking wishlist drops turns notifications on with it, and off again together", async () => {
    await bootOnboarding();
    const notify = document.getElementById("f-notify");
    const drops = document.getElementById("f-wishlistDrops");
    drops.click();
    expect(notify.checked).toBe(true);
    notify.click();
    expect(drops.checked).toBe(false);
    drops.click();
    document.getElementById("finish").click();
    await tick();
    expect(await sync(["desktopNotifications", "wishlistPriceAlerts"])).toEqual({ desktopNotifications: true, wishlistPriceAlerts: true });
  });

  it("closing the page halfway stores nothing but the answers given", async () => {
    await bootOnboarding();
    document.querySelector('.currency-card[data-cur="EUR"]').click();
    const s = await sync(["targetCurrency", "taxEstimator", "desktopNotifications"]);
    expect(s).toEqual({});
  });
});

describe("navigation", () => {
  it("back buttons step backward but never below step 1", async () => {
    await bootOnboarding();
    document.getElementById("next1").disabled = false;
    document.getElementById("next1").click();
    await new Promise((r) => setTimeout(r, 0));
    expect(document.querySelector('.step[data-step="2"]').classList.contains("active")).toBe(true);
    document.querySelector('[data-action="back"]').click();
    expect(document.querySelector('.step[data-step="1"]').classList.contains("active")).toBe(true);
  });

  it("the last step leads to all settings", async () => {
    chrome.runtime.openOptionsPage = vi.fn();
    await bootOnboarding();
    document.getElementById("openSettings").click();
    expect(chrome.runtime.openOptionsPage).toHaveBeenCalled();
  });

  it("back on the first step stays there", async () => {
    await bootOnboarding();
    document.querySelector('[data-action="back"]').click();
    expect(document.querySelector('.step[data-step="1"]').classList.contains("active")).toBe(true);
  });

  it("closeBtn closes the window", async () => {
    await bootOnboarding();
    document.getElementById("closeBtn").click();
    expect(window.close).toHaveBeenCalled();
  });
});
