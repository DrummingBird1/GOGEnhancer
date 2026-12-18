import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { resetEnv, getLocal } from "./helpers/content-env.js";
import { gamePageHtml, gridHtml, wishlistPageHtml } from "./helpers/fixtures.js";

const C = () => window.GOGPlusDomContract;
// The page's structured data, as the live site wrote it on 2026-12-16.
const OFFER = (price = "24.99") => `<script type="application/ld+json">${JSON.stringify({ "@type": "Product", offers: [{ "@type": "Offer", price, priceCurrency: "USD" }] })}</script>`;
const RECS = '<section><a href="/en/game/other"><img src="x.jpg"><span class="_price">$1.00</span></a></section>';
const noPrice = (html) => html.replace(/selenium-id="ProductFinalPrice"/g, "").replace(/product-actions-price__final-amount/g, "renamed").replace(/_price/g, "renamed");
const go = (path) => resetEnv({ path, bodyClass: "productcard _prices-in-usd" });
const failed = () => C().inspect().filter((c) => !c.ok).map((c) => c.id);

beforeEach(async () => {
  go("/en/game/one");
  window.GOGPlusFailureLog._lastWrite.clear();
  // No layout in the test DOM: everything in it counts as visible.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(/** @type {any} */ ({ width: 100, height: 20, top: 0, left: 0, right: 100, bottom: 20 }));
  await window.GOGPlusStorage.set({ contractMisses: {}, failureLog: [] });
});
afterEach(() => vi.restoreAllMocks());

describe("page contract", () => {
  it("is content with a healthy game page", () => {
    document.body.innerHTML = gamePageHtml() + OFFER();
    expect(C().inspect().length).toBe(1);
    expect(failed()).toEqual([]);
  });
  it("notices a game for sale without a readable price, and does not borrow another game's", () => {
    document.body.innerHTML = noPrice(gamePageHtml()) + OFFER() + RECS;
    expect(failed()).toEqual(["game-price"]);
    expect(window.GOGPlusGogDom.askingPrice()).toBe(24.99);
  });
  it("does not use structured data in another currency as the price", () => {
    document.body.innerHTML = noPrice(gamePageHtml()) + OFFER().replace("USD", "EUR");
    expect(window.GOGPlusGogDom.askingPrice()).toBeNull();
  });
  it("says nothing about a free game, which shows no number at all", () => {
    document.body.innerHTML = noPrice(gamePageHtml()) + OFFER("0");
    expect(C().inspect()).toEqual([]);
    expect(window.GOGPlusGogDom.askingPrice()).toBeNull();
  });
  it("says nothing about a game that is not for sale yet", () => {
    document.body.innerHTML = noPrice(gamePageHtml()) + '<div selenium-id="ProductActionsBody">Coming soon</div>';
    expect(C().inspect()).toEqual([]);
  });
  it("notices a catalog whose tiles were renamed, but not an empty search", () => {
    go("/en/games");
    const tiles = Array.from({ length: 6 }, (_, i) => ({ slug: `g${i}` }));
    document.body.innerHTML = gridHtml(tiles);
    expect(failed()).toEqual([]);
    document.body.innerHTML = gridHtml(tiles).replace(/product-tile/g, "shop-card");
    expect(failed()).toEqual(["catalog-tiles"]);
    document.body.innerHTML = "<main>No results</main>";
    expect(C().inspect()).toEqual([]);
  });
  it("notices wishlist rows that were renamed, but not an empty wishlist", () => {
    go("/en/account/wishlist");
    document.body.innerHTML = wishlistPageHtml([{ slug: "a", price: "5.00" }]);
    expect(failed()).toEqual([]);
    document.body.innerHTML = wishlistPageHtml([{ slug: "a", price: "5.00" }]).replace(/product-row--wishlist/g, "wl-row");
    expect(failed()).toEqual(["wishlist-rows"]);
    document.body.innerHTML = wishlistPageHtml([]);
    expect(C().inspect()).toEqual([]);
  });

  const visit = async (path, html) => {
    window.history.replaceState({}, "", path);
    document.body.innerHTML = html;
    await C().run();
    return (await getLocal("failureLog")).failureLog || [];
  };
  it("reports only after two different pages, and starts over once a page works", async () => {
    const bad = noPrice(gamePageHtml()) + OFFER();
    const good = gamePageHtml() + OFFER();
    expect(await visit("/en/game/one", bad)).toEqual([]);
    expect(await visit("/en/game/one", bad)).toEqual([]);
    expect(await visit("/en/game/two", good)).toEqual([]);
    expect(await visit("/en/game/three", bad)).toEqual([]);
    const log = await visit("/en/game/four", bad);
    expect(log.map((e) => e.feature)).toContain("game price");
    expect(JSON.stringify(log)).not.toContain("four");
  });
  it("judges an address once, after the page has settled", () => {
    vi.useFakeTimers();
    document.body.innerHTML = gamePageHtml() + OFFER();
    const get = vi.spyOn(window.GOGPlusStorage, "get");
    C().schedule();
    vi.advanceTimersByTime(3000);
    C().schedule();
    vi.advanceTimersByTime(3000);
    expect(get).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(get).toHaveBeenCalledTimes(1);
    C().schedule();
    vi.advanceTimersByTime(9000);
    expect(get).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});

describe("the prices the wishlist page reports", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const reported = async (tracking) => {
    go("/en/account/wishlist");
    window.GOGPlusContentState.settings.priceHistoryTracking = tracking;
    document.body.innerHTML = wishlistPageHtml([{ slug: "a", price: "5.00" }, { slug: "b", price: "7.50" }]);
    const spy = vi.spyOn(chrome.runtime, "sendMessage").mockResolvedValue({ ok: true });
    window.GOGPlusWishlistFeature.reportWishlistCount();
    await vi.advanceTimersByTimeAsync(1600);
    return spy.mock.calls.map((c) => c[0]).find((m) => m?.type === "wishlist-report").prices;
  };
  it("are the ones its rows show", async () => {
    expect(await reported(true)).toEqual([{ slug: "a", price: 5, currency: "USD" }, { slug: "b", price: 7.5, currency: "USD" }]);
  });
  it("name no game from a page without real rows: a link may be a recommendation", async () => {
    go("/en/account/wishlist");
    document.body.innerHTML = `<main><a href="/en/game/recommended">Recommended -50%</a></main>`;
    const spy = vi.spyOn(chrome.runtime, "sendMessage").mockResolvedValue({ ok: true });
    window.GOGPlusWishlistFeature.reportWishlistCount();
    await vi.advanceTimersByTimeAsync(7000);
    expect(spy.mock.calls.map((c) => c[0]).find((m) => m?.type === "wishlist-report")).toMatchObject({ slugs: [], complete: false });
  });
  it("are reported again when another page of the list replaces the rows", async () => {
    go("/en/account/wishlist");
    Object.assign(window.GOGPlusContentState.settings, { wishlistFilters: true, priceHistoryTracking: true });
    document.body.innerHTML = wishlistPageHtml([{ slug: "a", price: "5.00" }]);
    const spy = vi.spyOn(chrome.runtime, "sendMessage").mockResolvedValue({ ok: true });
    const reports = () => spy.mock.calls.map((c) => c[0]).filter((m) => m?.type === "wishlist-report").map((m) => m.slugs);
    window.GOGPlusWishlistFeature.ensureWishlistFilters();
    await vi.advanceTimersByTimeAsync(3000);
    expect(reports()).toEqual([["a"]]);
    const row = document.querySelector(".product-row--wishlist");
    const next = document.createElement("div");
    next.innerHTML = wishlistPageHtml([{ slug: "b", price: "7.50" }]);
    row.replaceWith(next.querySelector(".product-row--wishlist"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(reports()).toEqual([["a"], ["b"]]);
  });
  it("are left out when price tracking is off", async () => {
    expect(await reported(false)).toEqual([]);
  });
});
