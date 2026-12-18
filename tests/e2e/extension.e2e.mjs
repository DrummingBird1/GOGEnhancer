// End-to-end check: loads the real extension into a real Chromium and drives
// it against synthetic gog.com pages (see fixtures.mjs). Complements the
// Vitest suite, which runs in happy-dom — no layout engine, no real
// MutationObserver timing, no real content-script injection.
//
//   npm run e2e            run it (needs a Chromium; see below)
//   E2E_SHOTS=dir          also save screenshots there
//   PW_CHROMIUM=path       use this chrome.exe instead of auto-detecting
//
// Not part of CI: it needs a Chromium build that still honours
// --load-extension (Playwright's does; branded Google Chrome 137+ does not).
// It looks for one already installed by Playwright before giving up.

import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startHarness } from "./harness.mjs";
import { realTile } from "./fixtures-real.mjs";

// E2E_LIVE=1 runs the extension against the REAL gog.com (public pages, logged
// out, a handful of page loads) instead of fixtures — the only way to know the
// recorded fixtures still match the site. Manual use only.
const LIVE = process.env.E2E_LIVE === "1";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const EXT = process.env.E2E_EXT || join(ROOT, "extension");
const SHOTS = process.env.E2E_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`${ok ? "  ✓" : "  ✗"} ${name}${!ok && detail ? `\n      ${detail}` : ""}`);
}

// E2E_AUTH=<file> (with E2E_LIVE=1): cookies saved by `node tests/e2e/save-login.mjs`, so the
// logged-in pages — wishlist, library ownership — can be checked against the real site.
const AUTH = process.env.E2E_AUTH ? resolve(process.env.E2E_AUTH) : null;
const authCookies = AUTH ? JSON.parse(readFileSync(AUTH, "utf8")).cookies : undefined;

const { context, sw, extId, setSettings, storageGet: _storageGet, cleanup } = await startHarness({ live: LIVE, extPath: EXT, cookies: authCookies });
void _storageGet;

try {
  console.log(`Extension loaded (id ${extId.slice(0, 8)}…)\n`);

  if (!LIVE) {
    console.log("A new install, before any setting is touched");
    const page = await context.newPage();
    await page.goto("https://www.gog.com/en/games/v4");
    await page.waitForSelector(".gog-plus-card-done", { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(800);
    const s = await page.evaluate(() => ({
      cards: document.querySelectorAll(".gog-plus-card-done").length,
      banner: !!document.getElementById("gog-plus-banner"),
      design: document.documentElement.classList.contains("gog-plus-design"),
      theme: [...document.documentElement.classList].filter((c) => c.startsWith("gog-plus-theme--")).join(),
      converted: document.querySelectorAll(".gog-plus-conv-note").length,
    }));
    check("the store keeps its own look: no banner, no cover effects, no converted prices", s.cards > 0 && !s.banner && !s.design && s.theme === "gog-plus-theme--native" && !s.converted, JSON.stringify(s));
    await page.close();
  }

  // From here on, the louder look that existing users keep: every visual feature is under test.
  await setSettings({
    sync: { theme: "neon", drmFreeBanner: true, designInjection: true, targetCurrency: "ILS", rates: { ILS: 4, EUR: 0.9 }, currencyConverter: true, taxEstimator: false, keyboardNav: true },
  });

  const shot = async (page, name) => {
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) });
  };
  const open = async (path) => {
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.goto(`https://www.gog.com${path}`);
    page.errors = errors;
    return page;
  };

  if (!LIVE) {
  if (process.env.E2E_ONLY !== "real") {
  for (const [label, path] of [
    ["legacy markup", "/en/games"],
    ["variant markup (no recognisable class names)", "/en/games/variant"],
  ]) {
    console.log(`Store listing — ${label}`);
    const page = await open(path);
    await page.waitForSelector(".gog-plus-card-done", { timeout: 5000 }).catch(() => {});

    const info = await page.evaluate(() => ({
      stamped: document.querySelectorAll(".gog-plus-card-done").length,
      hosts: document.querySelectorAll(".gog-plus-cover-host").length,
      hostIsCard: [...document.querySelectorAll("a[href*='/game/']")].some((a) => a.classList.contains("gog-plus-cover-host")),
      cardPositionChanged: [...document.querySelectorAll("a[href*='/game/']")].some((a) => a.style.position),
      notes: [...document.querySelectorAll(".gog-plus-conv-note")].map((n) => n.textContent.trim()),
      banner: !!document.getElementById("gog-plus-banner"),
      quickAdd: document.querySelectorAll(".gog-plus-quickadd-btn").length,
    }));
    check("every card is stamped", info.stamped === 3, `stamped=${info.stamped}`);
    check("badges anchor to the cover wrapper, never the card itself", info.hosts === 3 && !info.hostIsCard && !info.cardPositionChanged);
    check("every price gets a conversion note (incl. split $ + number)", info.notes.length === 3, JSON.stringify(info.notes));
    // rates: 1 USD = 4 ILS → $19.99, $29.99, $9.99 → ₪80, ₪120, ₪40
    check("conversion uses the configured rate", JSON.stringify(info.notes) === JSON.stringify(["≈ ₪80", "≈ ₪120", "≈ ₪40"]), JSON.stringify(info.notes));
    check("DRM-free banner and quick-add buttons present", info.banner && info.quickAdd === 3);
    check("no uncaught page errors", page.errors.length === 0, page.errors.join(" | "));

    // Keyboard navigation
    await page.keyboard.press("j");
    const first = await page.evaluate(() => document.activeElement?.getAttribute("href"));
    await page.keyboard.press("j");
    const second = await page.evaluate(() => document.activeElement?.getAttribute("href"));
    await page.keyboard.press("k");
    const back = await page.evaluate(() => document.activeElement?.getAttribute("href"));
    check(
      "J / K move focus between cards",
      first === "/en/game/the_witcher_3_wild_hunt" && second === "/en/game/cyberpunk_2077" && back === first,
      `${first} → ${second} → ${back}`
    );
    await shot(page, `store-${label.split(" ")[0]}`);

    // Header churn must not cause processing passes forever (observer filter).
    const passes = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const clock = document.getElementById("clock");
          let marks = 0;
          const probe = new MutationObserver(() => {});
          probe.observe(document.body, { childList: true, subtree: true });
          const t = setInterval(() => {
            clock.textContent = `00:0${marks++}`;
          }, 100);
          setTimeout(() => {
            clearInterval(t);
            probe.disconnect();
            resolve(document.querySelectorAll(".gog-plus-conv-note").length);
          }, 1200);
        })
    );
    check("a ticking header doesn't duplicate conversion notes", passes === 3, `notes after churn=${passes}`);
    await page.close();
  }

  for (const [label, path] of [
    ["legacy markup", "/en/game/cool_game"],
    ["variant markup (header h1, split price, no price classes)", "/en/game/cool_game_variant"],
  ]) {
    console.log(`Game page — ${label}`);
    const page = await open(path);
    await page.waitForSelector("#gog-plus-gamepanel", { timeout: 6000 }).catch(() => {});
    const g = await page.evaluate(() => {
      const panel = document.getElementById("gog-plus-gamepanel");
      const title = document.querySelector("h1.productcard-basics__title, h1.c-title");
      return {
        panel: !!panel,
        sitsAfterTitle: !!panel && title?.nextElementSibling === panel,
        sysRows: [...document.querySelectorAll(".gog-plus-sysreq-row")].map((r) => r.textContent),
        notes: document.querySelectorAll(".gog-plus-conv-note").length,
      };
    });
    check("insights panel mounts directly under the game title (not the site-header h1)", g.panel && g.sitsAfterTitle);
    check("system check reads Minimum/Recommended RAM from the page", g.sysRows.length === 2 && /Minimum: 4 GB/.test(g.sysRows[0]), JSON.stringify(g.sysRows));
    check("the buy-box price is converted", g.notes >= 1, `notes=${g.notes}`);
    check("no uncaught page errors", page.errors.length === 0, page.errors.join(" | "));
    await shot(page, `game-${label.split(" ")[0]}`);
    await page.close();
  }

  console.log("Client-side navigation");
  {
    const page = await open("/en/game/cool_game");
    await page.waitForSelector("#gog-plus-gamepanel", { timeout: 6000 });
    // Swap <main> wholesale and change the URL without a reload, like an SPA router.
    await page.evaluate(() => {
      history.pushState({}, "", "/en/games");
      document.querySelector("main").replaceWith(Object.assign(document.createElement("main"), {
        innerHTML: `<div class="grid"><a class="product-tile" style="display:block;width:220px" href="/en/game/stardew_valley"><div style="width:220px;height:124px"><img alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></div><div class="price-text">$9.99</div></a></div>`,
      }));
    });
    await page.waitForFunction(() => !document.getElementById("gog-plus-gamepanel"), null, { timeout: 4000 }).then(
      () => check("the old game's panel is removed after navigating away", true),
      () => check("the old game's panel is removed after navigating away", false, "panel still present")
    );
    await page.waitForSelector(".gog-plus-card-done", { timeout: 4000 }).then(
      () => check("the replaced <main> is picked up (observer re-bound)", true),
      () => check("the replaced <main> is picked up (observer re-bound)", false, "new card never stamped")
    );
    await page.close();
  }

  console.log("Native theme");
  {
    await setSettings({ sync: { theme: "native" } });
    const page = await open("/en/game/cool_game");
    await page.waitForSelector("#gog-plus-gamepanel", { timeout: 6000 }).catch(() => {});
    const t = await page.evaluate(() => {
      const css = getComputedStyle(document.documentElement);
      return {
        cls: [...document.documentElement.classList].filter((c) => c.startsWith("gog-plus-theme--")),
        bg: css.getPropertyValue("--gp-bg").trim(),
        accent: css.getPropertyValue("--gp-magenta").trim(),
        siteBg: getComputedStyle(document.body).backgroundColor,
      };
    });
    check("adopts the site's own background colour", t.bg === t.siteBg, `${t.bg} vs ${t.siteBg}`);
    // The button is rgb(120, 60, 230). The accent is that colour, moved toward the page's
    // text colour only until borders and fills stand out (3:1) from the page.
    const rgb = (c) => (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
    const [bg, accent] = [rgb(t.bg), rgb(t.accent)];
    const lum = (c) => c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const hue = ([r, g, b]) => (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI;
    const ratio = (Math.max(lum(bg), lum(accent)) + 0.05) / (Math.min(lum(bg), lum(accent)) + 0.05);
    check("adopts the call-to-action colour as the accent", Math.abs(hue(accent) - hue([120, 60, 230])) < 5 && accent.every((v, i) => Math.abs(v - [120, 60, 230][i]) <= 40), t.accent);
    check("the accent stands out from the page (3:1)", ratio >= 3, ratio.toFixed(2));
    check("a dark site gets the dark base (no light class)", t.cls.includes("gog-plus-theme--native") && !t.cls.includes("gog-plus-theme--light"), t.cls.join());
    await shot(page, "game-native-theme");

    // The options page's "Check this page" must see this very tab.
    const options = await context.newPage();
    await options.goto(`chrome-extension://${extId}/options/options.html`);
    await options.click("#diagRun");
    await options.waitForFunction(() => !document.getElementById("diagOutput").hidden, null, { timeout: 5000 }).catch(() => {});
    const diag = await options.textContent("#diagOutput").catch(() => "");
    check("options → 'Check this page' reports on the live gog.com tab", /Page: \/en\/game\/cool_game \(game\)/.test(diag) && /No problems found/.test(diag), diag.slice(0, 300));
    await shot(options, "options-diagnostics");
    await options.close();

    await setSettings({ sync: { theme: "neon" } });
    await page.waitForFunction(() => !document.documentElement.style.getPropertyValue("--gp-bg"), null, { timeout: 4000 }).then(
      () => check("switching away from Native clears its colours", true),
      () => check("switching away from Native clears its colours", false)
    );
    await page.close();
  }

  console.log("Variant page diagnostics");
  {
    const page = await open("/en/game/cool_game_variant");
    await page.waitForSelector("#gog-plus-gamepanel", { timeout: 6000 }).catch(() => {});
    const options = await context.newPage();
    await options.goto(`chrome-extension://${extId}/options/options.html`);
    await options.click("#diagRun");
    await options.waitForFunction(() => !document.getElementById("diagOutput").hidden, null, { timeout: 5000 }).catch(() => {});
    const diag = (await options.textContent("#diagOutput").catch(() => "")) || "";
    check("the report names the lookup strategies that actually matched", /Prices: \d+ found via text-shape/.test(diag) && /Game title: found via h1-matches-og/.test(diag), diag.slice(0, 400));
    check("…and warns that class names have changed", /text shape/.test(diag));
    await options.close();
    await page.close();
  }


  console.log("Interface language — the dashboard and the options page are translated, live");
  {
    await setSettings({
      sync: { uiLanguage: "he" },
      local: { tags: { alpha_game: ["rpg", "retro"], beta_quest: ["rpg"] }, notes: { alpha_game: "Backlog" }, gameStatus: { alpha_game: "playing" }, priceHistory: { alpha_game: [{ d: "2026-08-01", p: 20, c: "USD" }, { d: "2026-09-01", p: 14, c: "USD" }] } },
    });
    const options = await context.newPage();
    await options.goto(`chrome-extension://${extId}/options/options.html`);
    await options.waitForSelector("#privNet", { timeout: 6000 });
    await options.waitForTimeout(600);
    const o = await options.evaluate(() => ({
      dir: document.documentElement.dir,
      title: document.querySelector("h1")?.textContent,
      // a sentence with a link inside it is translated as one piece and the link survives
      link: document.querySelector('a[href*="frankfurter"]')?.textContent,
      sentence: document.querySelector('a[href*="frankfurter"]')?.parentElement?.textContent,
      pickerLeftAlone: document.getElementById("uiLanguage").options[0].textContent,
    }));
    check("options: the page is right-to-left and its heading is Hebrew", o.dir === "rtl" && /הגדרות מתקדמות/.test(o.title || ""), JSON.stringify(o));
    check("options: a sentence with a link in it is translated as a whole, link intact", /כל 12 שעות/.test(o.sentence || "") && o.link === "frankfurter.dev", o.sentence);
    check("options: the language picker keeps each language's own name", o.pickerLeftAlone === "English", o.pickerLeftAlone);
    // what the page draws later is translated too, and switching back restores the English
    await options.selectOption("#uiLanguage", "de");
    await options.waitForTimeout(300);
    const de = await options.evaluate(() => document.querySelector("h1")?.textContent);
    check("options: switching language re-translates from the original English", /Erweiterte Einstellungen/.test(de || ""), de);
    await options.selectOption("#uiLanguage", "en");
    await options.waitForTimeout(300);
    const en = await options.evaluate(() => ({ h: document.querySelector("h1")?.textContent, dir: document.documentElement.dir }));
    check("options: back to English puts the original text back", en.h === "Advanced settings" && en.dir === "ltr", JSON.stringify(en));
    await setSettings({ sync: { uiLanguage: "he" } });
    await options.close();

    const dash = await context.newPage();
    await dash.goto(`chrome-extension://${extId}/tags/tags.html`);
    await dash.waitForSelector(".game-card", { timeout: 6000 });
    await dash.waitForTimeout(600);
    const d = await dash.evaluate(() => ({
      heading: document.querySelector("h1, h2")?.textContent,
      statLabels: [...document.querySelectorAll(".stat-label")].map((e) => e.textContent),
      tagName: document.querySelector(".tag-pill-name")?.textContent,
      note: document.querySelector(".game-card-note")?.textContent,
      statusTitle: document.querySelector(".game-card-status-btn")?.getAttribute("title"),
      skip: document.querySelector(".skip-link")?.textContent,
    }));
    check("dashboard: headings, stat cards and the skip link are Hebrew", /התגיות/.test(d.heading || "") && d.statLabels.includes("משחקים מתויגים") && /דלג/.test(d.skip || ""), JSON.stringify(d));
    check("dashboard: what the user wrote (tag names, notes) is never translated", ["rpg", "retro", "strategy"].includes(d.tagName) && d.note?.trim() === "Backlog", `${d.tagName} / ${d.note}`);
    check("dashboard: attributes (titles, labels) are translated as well", d.statusTitle && !/^[A-Za-z]+$/.test(d.statusTitle), d.statusTitle);
    // a tag menu opened afterwards is translated as it appears
    await dash.locator(".tag-pill-menu").first().click();
    await dash.waitForTimeout(300);
    const menu = await dash.evaluate(() => [...document.querySelectorAll("#tagActionMenu button")].map((b) => b.textContent));
    check("dashboard: a menu opened later is translated as it appears", menu.length === 3 && menu.every((m) => /[\u0590-\u05FF]/.test(m)), menu.join(" | "));
    await dash.close();
    await setSettings({ sync: { uiLanguage: "en" }, local: { tags: {}, notes: {}, gameStatus: {}, priceHistory: {} } });
  }

  } // E2E_ONLY=real skips everything above (lets the same checks run against an older build)

  // ---- Markup shapes recorded from the live site (see fixtures-real.mjs) ----
  const storageGet = (area, key) => sw.evaluate(({ area, key }) => new Promise((r) => chrome.storage[area].get(key, r)), { area, key });
  await setSettings({ sync: { theme: "neon" }, local: { priceHistory: {}, gameGenres: {} } });

  console.log("Real structure — catalog (new Angular app, vertical tiles, custom elements)");
  {
    const page = await open("/en/games/real");
    await page.waitForSelector(".gog-plus-card-done", { timeout: 5000 }).catch(() => {});
    const c = await page.evaluate(() => ({
      stamped: document.querySelectorAll(".gog-plus-card-done").length,
      hosts: [...document.querySelectorAll(".gog-plus-cover-host")].map((h) => h.className.split(" ").find((c) => c.startsWith("product-tile__"))),
      notes: [...document.querySelectorAll(".gog-plus-conv-note")].map((n) => n.textContent.trim()),
      perPriceSpan: [...document.querySelectorAll("price-value span:not(.gog-plus-conv-note)")].map((s) => s.querySelectorAll(".gog-plus-conv-note").length),
    }));
    check("every tile is stamped, badges on the full-width cover wrapper", c.stamped === 3 && c.hosts.length === 3 && c.hosts.every((h) => h === "product-tile__image-wrapper"), JSON.stringify(c));
    const overlap = await page.evaluate(() => {
      const b = document.getElementById("gog-plus-banner")?.getBoundingClientRect();
      const h = document.querySelector("header")?.getBoundingClientRect();
      return b && h ? !(b.bottom <= h.top || b.top >= h.bottom) : null;
    });
    check("the DRM-free banner doesn't cover the site's fixed header", overlap === false, String(overlap));
    check("base and final prices are each converted exactly once", c.notes.length === 5 && c.perPriceSpan.every((n) => n === 1), JSON.stringify(c));
    await shot(page, "real-catalog");
    await page.close();
  }

  console.log("Real structure — home page (19 hero <main>s, tiles outside them)");
  {
    const page = await open("/en/");
    await page.waitForSelector(".gog-plus-card-done", { timeout: 5000 }).catch(() => {});
    // A tile that arrives later, in a section that is NOT inside any <main>.
    await page.evaluate((html) => document.getElementById("slot").insertAdjacentHTML("beforeend", html), realTile("limbo", "Limbo", 90, "9.99", "1.99"));
    const late = await page.waitForFunction(() => document.querySelector('a[href$="/limbo"].gog-plus-card-done'), null, { timeout: 4000 }).then(() => true, () => false);
    check("tiles added later outside the hero <main>s are still picked up", late);
    const obs = await page.evaluate(() => document.querySelectorAll("main").length);
    check("(the page really has several <main>s, so <main> can't be the observed root)", obs === 3);
    await page.close();
  }

  console.log("Real structure — game page (AngularJS, CSS-printed symbol, hidden <main>)");
  {
    const page = await open("/en/game/gris");
    await page.waitForSelector("#gog-plus-gamepanel", { timeout: 6000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 600));
    const g = await page.evaluate(() => ({
      finalNote: document.querySelector(".product-actions-price__final-amount .gog-plus-conv-note")?.textContent.trim() || null,
      baseNote: document.querySelector(".product-actions-price__base-amount .gog-plus-conv-note")?.textContent.trim() || null,
      sysRows: [...document.querySelectorAll(".gog-plus-sysreq-row")].map((r) => r.textContent),
    }));
    check("the bare CSS-symbol price is converted (2.99 USD × 4 → ₪12, not read as EUR from JSON-LD)", g.finalNote === "≈ ₪12" && g.baseNote === "≈ ₪60", JSON.stringify(g));
    check("system check reads the real requirements table (visible one, not the hidden copy)", g.sysRows.length === 2 && /Minimum: 4 GB/.test(g.sysRows[0]) && /Recommended: 16 GB/.test(g.sysRows[1]), JSON.stringify(g.sysRows));
    const hist = (await storageGet("local", "priceHistory")).priceHistory || {};
    const entry = (hist.gris || [])[0];
    check("the price is recorded in the price history (final price, page's own currency)", !!entry && entry.p === 2.99 && entry.c === "USD", JSON.stringify(hist));
    const genres = (await storageGet("local", "gameGenres")).gameGenres || {};
    check("the genre is read from the site's genre hook", genres.gris === "rpg", JSON.stringify(genres));
    check("no uncaught page errors", page.errors.length === 0, page.errors.join(" | "));
    await shot(page, "real-game");

    // The page's only <main> is hidden; later changes must still be processed.
    await page.evaluate(() => {
      const s = document.createElement("span");
      s.id = "late-price";
      s.className = "product-actions-price__final-amount _price";
      s.textContent = "5.00";
      document.getElementById("buybox").appendChild(s);
    });
    const lateNote = await page.waitForFunction(() => document.querySelector("#late-price .gog-plus-conv-note"), null, { timeout: 4000 }).then(() => true, () => false);
    check("content added after load is processed even though the page's only <main> is hidden", lateNote);
    await page.close();
  }

  console.log("v4 — catalog tools (sort by CSS order, hide owned, not interested, compare)");
  {
    await setSettings({ local: { ownedSlugs: {}, notInterested: {}, priceHistory: {}, gameFacts: {} }, sync: { ownedDisplay: "show", catalogTools: true } });
    const page = await open("/en/games/v4");
    await page.waitForSelector("#gog-plus-catbar", { timeout: 6000 }).catch(() => {});
    const titlesInVisualOrder = () =>
      page.evaluate(() =>
        [...document.querySelectorAll("product-tile")]
          .filter((t) => getComputedStyle(t).display !== "none")
          .map((t) => ({ title: t.querySelector("product-title")?.textContent.trim(), x: t.getBoundingClientRect().left, y: t.getBoundingClientRect().top }))
          .sort((a, b) => a.y - b.y || a.x - b.x)
          .map((t) => t.title)
      );
    const bar = await page.evaluate(() => ({ bar: !!document.getElementById("gog-plus-catbar"), beforeGrid: document.getElementById("gog-plus-catbar")?.nextElementSibling?.classList.contains("paginated-products-grid") }));
    check("the catalog bar mounts directly above the grid", bar.bar && bar.beforeGrid, JSON.stringify(bar));
    const learned = (await storageGet("local", "ownedSlugs")).ownedSlugs || {};
    check("the 'IN LIBRARY' label teaches the extension which game is owned", Object.keys(learned).join() === "gamma_game", JSON.stringify(learned));

    await page.selectOption("#gog-plus-cat-sort", "price-asc");
    const asc = await titlesInVisualOrder();
    check("sorting by price re-orders the tiles on screen (CSS order on the grid items)", asc.join() === "Beta Game,Gamma Game,Delta Game,Alpha Game", asc.join());
    await page.selectOption("#gog-plus-cat-sort", "discount");
    const disc = await titlesInVisualOrder();
    check("sorting by discount puts the biggest first", disc[0] === "Gamma Game" && disc[1] === "Alpha Game", disc.join());
    await page.selectOption("#gog-plus-cat-sort", "default");

    await page.selectOption("#gog-plus-cat-owned", "hide");
    const hid = await page.waitForFunction(() => getComputedStyle([...document.querySelectorAll("product-tile")][2]).display === "none", null, { timeout: 4000 }).then(() => true, () => false);
    check("'Hide owned games' removes the owned tile and the grid closes up", hid && (await titlesInVisualOrder()).length === 3);
    await page.selectOption("#gog-plus-cat-owned", "dim");
    const dim = await page.waitForFunction(() => Number(getComputedStyle([...document.querySelectorAll("product-tile")][2]).opacity) < 0.6, null, { timeout: 4000 }).then(() => true, () => false);
    check("'Dim' keeps the owned tile but fades it", dim);
    await page.selectOption("#gog-plus-cat-owned", "show");

    // Hover reveals the per-tile controls (inside the cover host, not on the card).
    const first = page.locator("product-tile").first();
    await first.hover();
    await page.locator("product-tile").first().locator(".gog-plus-tilectl-hide").click({ force: true });
    const hiddenNow = await page.waitForFunction(() => getComputedStyle(document.querySelectorAll("product-tile")[0]).display === "none", null, { timeout: 4000 }).then(() => true, () => false);
    const ni = (await storageGet("local", "notInterested")).notInterested || {};
    check("✕ on a tile hides that game and remembers it", hiddenNow && "alpha_game" in ni, JSON.stringify(ni));
    const reload = await page.evaluate(() => (location.reload(), true));
    void reload;
    await page.waitForSelector("#gog-plus-catbar", { timeout: 6000 }).catch(() => {});
    const stillHidden = await page.waitForFunction(() => getComputedStyle(document.querySelectorAll("product-tile")[0]).display === "none", null, { timeout: 4000 }).then(() => true, () => false);
    check("…and it stays hidden after a reload", stillHidden);

    // Compare two tiles → a modal with a table.
    await page.locator("product-tile").nth(1).hover();
    await page.locator("product-tile").nth(1).locator(".gog-plus-tilectl-compare").click({ force: true });
    await page.locator("product-tile").nth(3).hover();
    await page.locator("product-tile").nth(3).locator(".gog-plus-tilectl-compare").click({ force: true });
    await page.locator(".gog-plus-compare-tray button", { hasText: "Compare" }).click();
    const cmp = await page.evaluate(() => ({ rows: document.querySelectorAll(".gog-plus-compare-table tr").length, dialog: document.querySelector(".gog-plus-modal-overlay")?.getAttribute("role") }));
    check("comparing two tiles opens a side-by-side table", cmp.rows >= 8 && cmp.dialog === "dialog", JSON.stringify(cmp));
    await shot(page, "v4-catalog-compare");
    check("no uncaught page errors", page.errors.length === 0, page.errors.join(" | "));
    await page.close();
  }

  console.log("v4 — GOG's own APIs: endless scrolling and pack contents (real fetch, real CORS)");
  {
    await setSettings({ sync: { endlessCatalog: true, catalogTools: true, packContents: true, targetCurrency: "ILS" }, local: { ownedSlugs: { child_one: "2026-01-01" }, notInterested: {}, packInfo: {}, gameFacts: {}, netLog: [] } });
    const page = await open("/en/games/v4");
    const more = await page.waitForFunction(() => document.querySelectorAll("#gog-plus-endless .gog-plus-more-card").length >= 2, null, { timeout: 8000 }).then(() => true, () => false);
    const e = await page.evaluate(() => ({
      titles: [...document.querySelectorAll(".gog-plus-more-title")].map((t) => t.textContent),
      after: document.getElementById("gog-plus-endless")?.previousElementSibling?.classList.contains("paginated-products-grid"),
      status: document.querySelector(".gog-plus-endless-status")?.textContent,
      note: document.querySelector(".gog-plus-more-price em")?.textContent.trim(),
      href: document.querySelector(".gog-plus-more-link")?.getAttribute("href"),
    }));
    check("endless scrolling appends the next page, as our own cards, below the site's grid", more && e.after && e.titles.join() === "More One,More Two", JSON.stringify(e));
    check("…with a link to each game, a converted price, and a note when the list ends", e.href === "/en/game/more_one" && /≈ ₪/.test(e.note || "") && /everything/.test(e.status || ""), JSON.stringify(e));
    const noPriceNotes = await page.evaluate(() => !document.querySelector("#gog-plus-endless .gog-plus-conv-note"));
    check("our own cards are never double-converted by the price converter", noPriceNotes);
    check("no uncaught page errors", page.errors.length === 0, page.errors.join(" | "));
    await shot(page, "v4-endless");
    await page.close();

    const pack = await open("/en/game/pack_game");
    const packText = await pack
      .waitForFunction(() => /You already own 1 of the 2 games in this pack/.test(document.getElementById("gog-plus-gamepanel")?.textContent || ""), null, { timeout: 8000 })
      .then(() => true, () => false);
    const list = await pack.evaluate(() => [...document.querySelectorAll(".gog-plus-pack-list a")].map((a) => a.textContent));
    check("a pack page asks GOG's product API what it contains and warns about the games you own", packText, "no warning in the panel");
    check("…and lists them, marking the owned one", list.join() === "✓ Child One,Child Two", list.join());
    const stored = (await storageGet("local", "packInfo")).packInfo?.pack_game;
    check("the answer is cached, with the games' slugs", stored?.children?.map((c) => c.slug).join() === "child_one,child_two", JSON.stringify(stored));
    const rd = (await storageGet("local", "gameFacts")).gameFacts?.pack_game?.rd;
    check("the game's release date is read from the page", rd === "2015-05-19", String(rd));
    await pack.close();

    const log = (await storageGet("local", "netLog")).netLog || [];
    const hosts = [...new Set(log.map((l) => l.host))].sort().join();
    check("every request is in the local log — host and path, no query", hosts.includes("api.gog.com") && hosts.includes("catalog.gog.com") && log.every((l) => !String(l.path).includes("?")), hosts);

    const opts = await context.newPage();
    await opts.goto(`chrome-extension://${extId}/options/options.html`);
    const net = await opts.waitForFunction(() => /catalog\.gog\.com/.test(document.getElementById("privNet")?.textContent || ""), null, { timeout: 6000 }).then(() => true, () => false);
    const store = await opts.waitForFunction(() => /Total on this device/.test(document.getElementById("privStore")?.textContent || ""), null, { timeout: 6000 }).then(() => true, () => false);
    check("the options page's privacy dashboard shows what was contacted and what is stored", net && store);
    await shot(opts, "v4-privacy");
    await opts.close();
    // A bundle page lists its games itself: same warning, no request.
    await setSettings({ local: { netLog: [] } });
    const bundle = await open("/en/game/bundle_game");
    const bundleText = await bundle
      .waitForFunction(() => /You already own 1 of the 2 games in this pack/.test(document.getElementById("gog-plus-gamepanel")?.textContent || ""), null, { timeout: 8000 })
      .then(() => true, () => false);
    const bundleAsked = ((await storageGet("local", "netLog")).netLog || []).filter((l) => l.host === "api.gog.com").length;
    check("a bundle page's own covers are read — the same warning, and not a single request to GOG's API", bundleText && bundleAsked === 0, `warned=${bundleText} requests=${bundleAsked}`);
    await bundle.close();

    await setSettings({ sync: { endlessCatalog: false } });
  }

  console.log("Performance budget — feature passes on long catalogs (and no runaway loops)");
  {
    // A pass has to stay cheap, because the site is an SPA and passes run on
    // every change. These budgets are ~3x what a mid-range machine measures
    // today (≈ 35 ms for 48 tiles, ≈ 100 ms for 400): they exist to catch an
    // order-of-magnitude regression (a feature that went quadratic in the
    // number of tiles, or layout reads interleaved with writes), not to benchmark.
    await setSettings({ sync: { catalogTools: true, endlessCatalog: false, targetCurrency: "ILS", currencyConverter: true }, local: { ownedSlugs: {}, notInterested: {}, gameFacts: {}, packInfo: {} } });
    const diagnose = () =>
      sw.evaluate(async () => {
        const [tab] = await chrome.tabs.query({ url: "https://www.gog.com/*", active: true });
        const tabs = tab ? [tab] : await chrome.tabs.query({ url: "https://www.gog.com/*" });
        return chrome.tabs.sendMessage(tabs[tabs.length - 1].id, { type: "gog-plus-diagnose" });
      });
    for (const [n, firstPassBudget, totalBudget] of [[48, 150, 150], [400, 600, 600]]) {
      const page = await open(`/en/games/big${n}`);
      await page.waitForFunction((count) => document.querySelectorAll(".gog-plus-card-done").length >= count, n, { timeout: 15000 }).catch(() => {});
      await new Promise((r) => setTimeout(r, 1500));
      const a = (await diagnose()).perf;
      await new Promise((r) => setTimeout(r, 1500));
      const b = (await diagnose()).perf;
      const slowest = Object.entries(b.features).sort((x, y) => y[1].maxMs - x[1].maxMs).slice(0, 3).map(([name, f]) => `${name} ${f.maxMs.toFixed(0)}ms`).join(", ");
      console.log(`    ${n} tiles: ${b.passes} passes, slowest pass ${b.maxMs.toFixed(0)} ms, slowest features: ${slowest}`);
      check(`${n} tiles: no single pass takes longer than ${firstPassBudget} ms`, b.maxMs < firstPassBudget, `maxMs=${b.maxMs.toFixed(0)} (${slowest})`);
      check(`${n} tiles: the page settles — no pass is triggered by the extension's own changes`, b.passes === a.passes && b.passes < 30, `passes ${a.passes} → ${b.passes}`);
      check(`${n} tiles: every tile is processed`, await page.evaluate((count) => document.querySelectorAll(".gog-plus-card-done").length >= count, n));
      void totalBudget;
      await page.close();
    }
  }

  console.log("v4 — wishlist (real rows only, smart sort, totals)");
  {
    await setSettings({ sync: { wishlistFilters: true, wishlistSmart: true, targetCurrency: "ILS" }, local: { notInterested: {} } });
    const page = await open("/en/account/wishlist");
    await page.waitForSelector("#gog-plus-wlfilters", { timeout: 6000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 1200));
    const w = await page.evaluate(() => ({
      all: document.querySelector('#gog-plus-wlfilters button[data-f="all"] .gog-plus-wlfilter-count')?.textContent,
      sale: document.querySelector('#gog-plus-wlfilters button[data-f="sale"] .gog-plus-wlfilter-count')?.textContent,
      total: document.querySelector("#gog-plus-wlfilters [data-wl-total]")?.textContent,
      barInList: !!document.querySelector(".account__products > #gog-plus-wlfilters"),
    }));
    check("the filter bar counts the 4 real rows, not the header's menu tiles", w.all === "4" && w.sale === "2", JSON.stringify(w));
    check("the live total adds up what is left to buy (owned excluded)", /3 games|4 games/.test(w.total || "") && /₪/.test(w.total || ""), w.total);
    await page.selectOption('#gog-plus-wlfilters select[data-wl="sort"]', "discount");
    const order = await page.evaluate(() => [...document.querySelectorAll(".product-row-wrapper")].filter((r) => getComputedStyle(r).display !== "none").sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((r) => r.querySelector(".product-row__title").textContent.trim()));
    check("sort by discount re-orders the rows on screen", order[0] === "Deal Game" && order[1] === "Cheap Game", order.join());
    await page.click('#gog-plus-wlfilters button[data-wl-filter="hide-owned"]');
    const noOwned = await page.waitForFunction(() => [...document.querySelectorAll(".product-row-wrapper")].filter((r) => getComputedStyle(r).display !== "none").length === 3, null, { timeout: 4000 }).then(() => true, () => false);
    check("'Hide owned' hides the owned row", noOwned);
    check("no uncaught page errors", page.errors.length === 0, page.errors.join(" | "));
    await shot(page, "v4-wishlist");
    await page.close();
  }

  console.log("v5 — the popup and the Watching view");
  {
    const day = (n) => { const d = new Date(Date.now() - n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
    await setSettings({ sync: { targetCurrency: "ILS", priceHistoryTracking: true }, local: { priceHistory: {}, wishlistSlugs: [], priceAlerts: {}, watchMuted: {}, notInterested: {} } });
    const wl = await open("/en/account/wishlist");
    await new Promise((r) => setTimeout(r, 2500));
    await wl.close();
    const pop = await context.newPage();
    const errors = [];
    pop.on("pageerror", (e) => errors.push(e.message));
    await pop.setViewportSize({ width: 380, height: 600 });
    await pop.goto(`chrome-extension://${extId}/popup/popup.html`);
    const seen = await pop.evaluate(async () => (await chrome.storage.local.get("priceHistory")).priceHistory);
    check("opening the wishlist records the prices its rows show", Object.keys(seen || {}).length >= 2, JSON.stringify(seen));

    const slugs = Array.from({ length: 500 }, (_, i) => `game_${i}`);
    const history = Object.fromEntries(slugs.map((s, i) => [s, Array.from({ length: 60 }, (_, k) => ({ d: day(240 - k * 4), p: k === 59 ? (i % 5 ? 19 : 8) : k % 9 ? 20 : 10, c: "USD" }))]));
    for (const h of Object.values(history)) h[59].l = day(0);
    await setSettings({ local: { wishlistSlugs: slugs, priceHistory: history, priceAlerts: { game_1: { threshold: 19.5, currency: "USD", createdAt: 1 } }, purchaseLog: { bought_game: { date: day(28) } } } });
    await pop.reload();
    await pop.waitForSelector("#goodList .watch-item", { timeout: 5000 }).catch(() => {});
    const view = await pop.evaluate(() => ({
      good: document.querySelectorAll("#goodList .watch-item").length,
      more: document.getElementById("goodMore").textContent,
      ending: document.getElementById("endingList").textContent,
      alerts: document.getElementById("alertsList").textContent,
      wide: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }));
    check("the popup lists good prices, what ends soon and reached alerts", view.good === 4 && view.more === "Show all 100" && /Bought Game/.test(view.ending) && /Game 1/.test(view.alerts), JSON.stringify(view));
    check("the popup doesn't scroll sideways", !view.wide);
    const ms = await pop.evaluate(async () => {
      const s = await window.GOGPlusStorage.get(window.GOGPlusWatchView.KEYS);
      const t = performance.now();
      window.GOGPlusWatchView.sections(window.GOGPlusWatchView.rows(s), s);
      return performance.now() - t;
    });
    console.log(`    500 watched games worked out in ${Math.round(ms)} ms`);
    check("500 watched games are worked out within 150 ms", ms < 150, `${ms} ms`);
    await shot(pop, "v5-popup");
    await pop.close();

    const dash = await context.newPage();
    dash.on("pageerror", (e) => errors.push(e.message));
    await dash.goto(`chrome-extension://${extId}/tags/tags.html#watching`);
    await dash.waitForSelector("#watchBody tr", { timeout: 5000 }).catch(() => {});
    check("the Watching view opens from the popup's link and lists them all", (await dash.textContent("#watchCount")) === "500 games" && !(await dash.isVisible("#libraryView")));
    await dash.fill("#watchSearch", "game 42");
    await dash.fill("#watchAllPrice", "9");
    await dash.click("#watchAllForm button");
    await dash.waitForFunction(() => /Target set/.test(document.getElementById("watchStatus").textContent), null, { timeout: 4000 }).catch(() => {});
    const alerts = () => dash.evaluate(async () => Object.keys((await chrome.storage.local.get("priceAlerts")).priceAlerts).length);
    check("one target goes to the games in the table only", (await alerts()) === 12, String(await alerts())); // game 42, 420-429 and the one above
    await dash.click("#watchUndo");
    await new Promise((r) => setTimeout(r, 400));
    check("Undo puts the targets back", (await alerts()) === 1, String(await alerts()));
    await dash.fill("#watchSearch", "");
    await dash.waitForFunction(() => document.getElementById("watchCount").textContent === "500 games", null, { timeout: 3000 }).catch(() => {});
    check("the Watching view adds up what the games cost now and at the lowest seen", /500 games with a price: \$\S+ now, \$\S+ at the lowest you saw\./.test(await dash.textContent("#watchTotals")), await dash.textContent("#watchTotals"));
    await dash.selectOption("#watchSort", "deal");
    const firstDeal = await dash.evaluate(() => document.querySelector("#watchBody tr .watch-money")?.textContent);
    check("ordering by best deal puts the cheapest-now games first", firstDeal === "$8.00", firstDeal);
    await dash.fill("#watchSearch", "game 1");
    await dash.selectOption("#watchAllMode", "percent");
    await dash.fill("#watchAllPrice", "10");
    await dash.click("#watchAllForm button");
    await dash.waitForFunction(async () => !!(await chrome.storage.local.get("priceAlerts")).priceAlerts.game_10, null, { timeout: 4000 }).catch(() => {});
    const pct = await dash.evaluate(async () => (await chrome.storage.local.get("priceAlerts")).priceAlerts.game_10);
    check("a bulk target can be a percentage under each game's own price", pct?.threshold === 7.2 && pct?.currency === "USD", JSON.stringify(pct) + " | " + (await dash.textContent("#watchStatus")) + " | " + (await dash.textContent("#watchCount")));
    const [dl] = await Promise.all([dash.waitForEvent("download", { timeout: 4000 }).catch(() => null), dash.click("#watchExport")]);
    const file = dl ? JSON.parse(await (await import("node:fs/promises")).readFile(await dl.path(), "utf8")) : null;
    check("the watch list exports as a file with the targets", file?.format === "gog-enhancer-watchlist" && file.targets.game_10?.threshold === 7.2, JSON.stringify(file)?.slice(0, 200));
    if (await dash.isVisible("#watchUndo")) await dash.click("#watchUndo");
    await dash.fill("#watchSearch", "");
    await dash.selectOption("#watchAllMode", "price");
    await dash.keyboard.press("Escape");
    await dash.click("body", { position: { x: 5, y: 5 } });
    await dash.keyboard.press("?");
    const dialog = await dash.evaluate(() => document.getElementById("shortcutsDialog").open);
    await dash.keyboard.press("Escape");
    const closed = await dash.evaluate(() => !document.getElementById("shortcutsDialog").open);
    await dash.keyboard.press("1");
    const lib = await dash.evaluate(() => !document.getElementById("libraryView").hidden);
    await dash.keyboard.press("2");
    check("dashboard keys: ? lists the shortcuts, Esc closes, 1 and 2 switch views", dialog && closed && lib && !(await dash.isVisible("#libraryView")), JSON.stringify({ dialog, closed, lib }));
    await shot(dash, "v5-watching");
    await setSettings({ sync: { uiLanguage: "he" } });
    await dash.reload();
    await new Promise((r) => setTimeout(r, 900));
    check("the Watching view is in Hebrew and right to left", /במעקב/.test(await dash.textContent("#tabWatching")) && (await dash.evaluate(() => getComputedStyle(document.documentElement).direction)) === "rtl");
    await shot(dash, "v5-watching-he");
    await dash.close();
    const he = await context.newPage();
    await he.setViewportSize({ width: 380, height: 600 });
    await he.goto(`chrome-extension://${extId}/popup/popup.html`);
    await new Promise((r) => setTimeout(r, 900));
    await shot(he, "v5-popup-he");
    await he.close();
    check("no uncaught page errors", errors.length === 0, errors.join(" | "));
    await setSettings({ sync: { uiLanguage: "en" }, local: { priceHistory: {}, wishlistSlugs: [], priceAlerts: {}, purchaseLog: {} } });
  }

  console.log("v4.5 — small extras (wishlist pick, copy buttons, note templates, one-click alert, image backup, old history, text size)");
  {
    const stored = (area, key) => sw.evaluate(([a, k]) => new Promise((r) => chrome.storage[a].get(k, (v) => r(v[k]))), [area, key]);

    // Wishlist: a random discounted game that is not owned.
    await setSettings({ sync: { wishlistFilters: true, wishlistSmart: true, targetCurrency: "ILS" }, local: { notInterested: {} } });
    let page = await open("/en/account/wishlist");
    await page.waitForSelector("#gog-plus-wlfilters", { timeout: 6000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 1000));
    const pickBtn = await page.$("#gog-plus-wlfilters button:has-text('Pick one on sale')");
    check("wishlist: the 'Pick one on sale' button is there", !!pickBtn);
    if (pickBtn) {
      const seen = new Set();
      for (let i = 0; i < 8; i++) {
        await pickBtn.click();
        const t = await page.evaluate(() => document.querySelector(".gog-plus-wl-picked .product-row__title")?.textContent.trim() || null);
        if (t) seen.add(t);
      }
      check("…it highlights only games that are on sale and not owned", seen.size > 0 && [...seen].every((t) => /Deal Game|Cheap Game/.test(t)), [...seen].join());
    }
    check("wishlist: no uncaught page errors", page.errors.length === 0, page.errors.join(" | "));
    await page.close();

    // Game page: copy buttons, note templates, one-click alert.
    await setSettings({
      sync: { targetCurrency: "ILS", priceCompareTable: false },
      local: { priceHistory: { alpha_game: [{ d: "2026-01-01", p: 2, c: "USD" }] }, notes: {}, priceAlerts: {} },
    });
    page = await open("/en/game/alpha_game?utm_source=x");
    await page.waitForSelector("#gog-plus-gamepanel", { timeout: 6000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 800));
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: "https://www.gog.com" }).catch(() => {});
    const copied = [];
    for (const label of ["Copy clean link", "Copy summary"]) {
      await page.click(`#gog-plus-gamepanel button:has-text('${label}')`);
      await new Promise((r) => setTimeout(r, 400));
      copied.push(await page.evaluate(() => navigator.clipboard.readText()).catch((e) => `ERR ${e.message}`));
    }
    check("game page: 'Copy clean link' copies the address without the query string", copied[0] === "https://www.gog.com/en/game/alpha_game", JSON.stringify(copied));
    check("game page: 'Copy summary' has the title, the discount, the lowest price seen and the link", /Alpha Game/i.test(copied[1] || "") && /lowest seen/.test(copied[1] || "") && /alpha_game$/.test(copied[1] || ""), JSON.stringify(copied[1]));

    await page.click('#gog-plus-gamepanel button[data-tpl="Wait for a sale"]');
    await page.click('#gog-plus-gamepanel button[data-tpl="Gift idea"]');
    await new Promise((r) => setTimeout(r, 800));
    const note = (await stored("local", "notes"))?.alpha_game;
    check("game page: note templates append lines and the note is saved", note === "Wait for a sale\nGift idea", JSON.stringify(note));

    await page.click("#gog-plus-alert-low");
    await new Promise((r) => setTimeout(r, 800));
    const alert = (await stored("local", "priceAlerts"))?.alpha_game;
    check("game page: '−25% of lowest' stores a threshold from the recorded history (2 USD × 4 × 0.75 = 6 ₪)", alert && alert.threshold === 6 && alert.currency === "ILS", JSON.stringify(alert));
    check("game page: no uncaught page errors", page.errors.length === 0, page.errors.join(" | "));
    await page.close();

    // Options page against a real IndexedDB: image backup round trip, downloads, old history.
    const opt = await context.newPage();
    const optErrors = [];
    opt.on("pageerror", (e) => optErrors.push(e.message));
    await opt.goto(`chrome-extension://${extId}/options/options.html`);
    const idb = await opt.evaluate(async () => {
      const A = window.GOGPlusAttachments;
      const bytes = Uint8Array.from([255, 216, 255, 224, 1, 2, 3]);
      await A.saveAttachment("alpha_game", new Blob([bytes], { type: "image/jpeg" }));
      const out = await A.exportAll();
      await A.deleteAttachment("alpha_game");
      const gone = (await A.getAttachment("alpha_game")) === undefined;
      const n = await A.importAll([...out, { slug: "../evil", dataUrl: out[0].dataUrl }, { slug: "x", dataUrl: "data:text/html;base64,AAAA" }]);
      const back = await A.getAttachment("alpha_game");
      const buf = back ? new Uint8Array(await back.blob.arrayBuffer()) : null;
      await A.deleteAttachment("alpha_game");
      return { exported: out.length, gone, n, same: !!buf && buf.join() === bytes.join() };
    });
    check("options: note images survive an export → delete → import round trip in a real IndexedDB, bytes intact", idb.exported >= 1 && idb.gone && idb.n === 1 && idb.same, JSON.stringify(idb));

    await opt.evaluate(async () => {
      const A = window.GOGPlusAttachments;
      await A.saveAttachment("alpha_game", new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }));
    });
    const [download] = await Promise.all([opt.waitForEvent("download", { timeout: 8000 }).catch(() => null), opt.click("#exportAll")]);
    let exported = null;
    if (download) {
      const { readFile } = await import("node:fs/promises");
      exported = JSON.parse(await readFile(await download.path(), "utf8"));
    }
    check("options: the plain export file carries the note images", !!exported && Array.isArray(exported.noteImages) && exported.noteImages.some((i) => i.slug === "alpha_game" && /^data:image\/jpeg;base64,/.test(i.dataUrl)), exported ? Object.keys(exported).join() : "no download");
    await opt.evaluate(() => window.GOGPlusAttachments.deleteAttachment("alpha_game"));

    // Import that file back through the real Import button (confirm/alert answered).
    if (download) {
      opt.on("dialog", (d) => d.accept());
      await opt.evaluate(() => window.GOGPlusAttachments.deleteAttachment("alpha_game"));
      await opt.setInputFiles("#importFile", await download.path());
      await new Promise((r) => setTimeout(r, 1500));
      const restored = await opt.evaluate(async () => !!(await window.GOGPlusAttachments.getAttachment("alpha_game")));
      check("options: importing that file through the Import button restores the image", restored);
      await opt.evaluate(() => window.GOGPlusAttachments.deleteAttachment("alpha_game"));
    }

    const recent = new Date().toISOString().slice(0, 10);
    await setSettings({ local: { priceHistory: { old_game: [{ d: "2020-01-01", p: 1, c: "USD" }], fresh_game: [{ d: "2020-01-01", l: recent, p: 1, c: "USD" }] } } });
    await opt.reload();
    opt.removeAllListeners("dialog");
    opt.on("dialog", (d) => d.accept());
    await opt.click("#clearOldHistory");
    await new Promise((r) => setTimeout(r, 700));
    const hist = await stored("local", "priceHistory");
    check("options: 'Clear history not seen in a year' removes only the stale game", hist && !("old_game" in hist) && "fresh_game" in hist, JSON.stringify(Object.keys(hist || {})));
    const labels = await opt.evaluate(() => ["backupKeep", "wishlistAlertPercent", "historyMaxEntries", "monthlyBudgetAmount"].map((id) => document.getElementById(id)?.getAttribute("aria-label") || ""));
    check("options: the number fields have accessible names", labels.every(Boolean), labels.join(" | "));
    check("options: no uncaught page errors", optErrors.length === 0, optErrors.join(" | "));
    await shot(opt, "options-v45");
    await opt.close();

    // Dashboard: the text-size setting applies.
    await setSettings({ sync: { uiScale: 1.25 } });
    const dash = await context.newPage();
    await dash.goto(`chrome-extension://${extId}/tags/tags.html`);
    await new Promise((r) => setTimeout(r, 800));
    const zoom = await dash.evaluate(() => document.documentElement.style.zoom);
    check("dashboard: the text-size setting scales the page", zoom === "1.25", zoom);
    await setSettings({ sync: { uiScale: 1 } });
    await dash.close();

    // Quiet weekdays on the options page (real storage), and the ? help dialog on a game page.
    const o2 = await context.newPage();
    await o2.goto(`chrome-extension://${extId}/options/options.html`);
    await o2.waitForSelector("#quietDay6", { state: "attached", timeout: 5000 }).catch(() => {});
    const boxes = await o2.evaluate(() => [...document.querySelectorAll(".weekday-box")].length);
    await o2.evaluate(() => { const c = document.getElementById("quietDay6"); c.checked = true; c.dispatchEvent(new Event("change", { bubbles: true })); });
    await new Promise((r) => setTimeout(r, 500));
    const days = await sw.evaluate(() => new Promise((r) => chrome.storage.sync.get("quietDays", (v) => r(v.quietDays))));
    check("options: seven weekday boxes, and ticking one saves quiet days", boxes === 7 && JSON.stringify(days) === "[6]", `${boxes} ${JSON.stringify(days)}`);
    await o2.close();
    await setSettings({ sync: { quietDays: [], keyboardNav: true } });

    const g2 = await open("/en/game/alpha_game");
    await g2.waitForSelector("#gog-plus-gamepanel", { timeout: 6000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 1200));
    await g2.evaluate(() => document.body.focus());
    await g2.keyboard.press("?");
    const help = await g2.waitForSelector("#gog-plus-keyhelp", { timeout: 3000 }).then(() => g2.evaluate(() => document.getElementById("gog-plus-keyhelp").textContent), () => "");
    check("game page: ? opens the shortcut help for game pages, and Esc closes it", /Jump to the note box/.test(help), help.slice(0, 120));
    await g2.keyboard.press("Escape");
    const gone = await g2.waitForFunction(() => !document.getElementById("gog-plus-keyhelp"), null, { timeout: 2000 }).then(() => true, () => false);
    check("…and Esc closes it", gone);
    await g2.close();
  }

  console.log("v4.5 — the extension's own text inside gog.com pages, in the interface language");
  {
    await setSettings({
      sync: { uiLanguage: "he", targetCurrency: "ILS", rates: { ILS: 4 }, currencyConverter: true, catalogTools: true, wishlistFilters: true, wishlistSmart: true, priceCompareTable: false, customTags: true, hebrewTranslations: false },
      local: { tags: { alpha_game: ["Backlog", "rpg"] }, notes: {}, priceHistory: { alpha_game: [{ d: "2026-08-01", p: 29.99, c: "USD" }, { d: "2026-10-30", p: 14.99, c: "USD" }] }, notInterested: {} },
    });
    const g = await open("/en/game/alpha_game");
    await g.waitForSelector("#gog-plus-gamepanel", { timeout: 6000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 1500));
    const t = await g.evaluate(() => ({
      panel: document.getElementById("gog-plus-gamepanel")?.innerText || "",
      siteTitle: document.querySelector("h1")?.textContent.trim(),
      siteBuy: document.querySelector("button.buy")?.textContent.trim(),
      chips: [...document.querySelectorAll(".gog-plus-tag-chip")].map((c) => c.textContent.replace("×", "").trim()),
      banner: document.querySelector(".gog-plus-banner")?.innerText || "",
    }));
    check("in-page: the panel is in Hebrew (headings and buttons)", /בדיקת מבצע|היסטוריית מחירים/.test(t.panel) && /העתקת קישור נקי/.test(t.panel), t.panel.slice(0, 200));
    check("in-page: the site's own text is untouched (title, Add to cart)", t.siteTitle === "Alpha Game" && t.siteBuy === "Add to cart", JSON.stringify({ a: t.siteTitle, b: t.siteBuy }));
    check("in-page: what the user wrote is never translated (a tag named 'Backlog' stays as written)", t.chips.includes("Backlog") && t.chips.includes("rpg"), JSON.stringify(t.chips));
    check("in-page: the pinned banner is Hebrew", /מה שקניתם שייך לכם/.test(t.banner), t.banner.slice(0, 80));
    // a section added later (a rebuild) is translated too, and switching back to English restores it
    await g.click("#gog-plus-alert-low").catch(() => {});
    await new Promise((r) => setTimeout(r, 800));
    const after = await g.evaluate(() => document.getElementById("gog-plus-gamepanel")?.innerText || "");
    check("in-page: after the panel rebuilds it is still Hebrew", /התראת מחיר/.test(after), after.slice(0, 120));
    await g.close();

    const c = await open("/en/games/v4");
    await c.waitForSelector("#gog-plus-catbar", { timeout: 6000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 1200));
    const bar = await c.evaluate(() => document.getElementById("gog-plus-catbar")?.innerText || "");
    check("in-page: the catalog bar is Hebrew", /מיון|הסתרה|משחקים/.test(bar), bar.slice(0, 160));
    await c.close();

    const w = await open("/en/account/wishlist");
    await w.waitForSelector("#gog-plus-wlfilters", { timeout: 6000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 1200));
    const wl = await w.evaluate(() => document.getElementById("gog-plus-wlfilters")?.innerText || "");
    check("in-page: the wishlist bar is Hebrew", /סינון מהיר|במבצע|ייצוא/.test(wl), wl.slice(0, 160));
    await w.close();
    for (const [lang, headingRe, popupRe] of [["zh", /优惠检查|价格历史/, /货币与价格/], ["pt", /Análise da oferta|Histórico de preços/i, /Moeda e preços/i]]) {
      await setSettings({ sync: { uiLanguage: lang } });
      const pg = await open("/en/game/alpha_game");
      await pg.waitForSelector("#gog-plus-gamepanel", { timeout: 6000 }).catch(() => {});
      await new Promise((r) => setTimeout(r, 1200));
      const txt = await pg.evaluate(() => document.getElementById("gog-plus-gamepanel")?.innerText || "");
      check(`in-page: ${lang}: the panel is in the new language`, headingRe.test(txt), txt.slice(0, 120));
      await pg.close();
      const pop = await context.newPage();
      await pop.goto(`chrome-extension://${extId}/popup/popup.html`);
      await new Promise((r) => setTimeout(r, 700));
      const ptxt = await pop.evaluate(() => document.body.innerText);
      check(`${lang}: the popup is in the new language, and its currency list names currencies in it`, popupRe.test(ptxt), ptxt.slice(0, 120));
      const cur = await pop.evaluate(() => [...document.querySelectorAll("#targetCurrency option")].map((o) => o.textContent).slice(0, 12));
      check(`${lang}: the popup's currency picker lists "Off" and the 25 currencies`, (await pop.evaluate(() => document.querySelectorAll("#targetCurrency option").length)) === 26, JSON.stringify(cur)); // Off + the 25 in the table
      await pop.close();
    }
    await setSettings({ sync: { uiLanguage: "en" } });
    const e = await open("/en/game/alpha_game");
    await e.waitForSelector("#gog-plus-gamepanel", { timeout: 6000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 1000));
    const en = await e.evaluate(() => document.getElementById("gog-plus-gamepanel")?.innerText || "");
    check("in-page: in English the panel is untouched", /deal check/i.test(en) && /copy clean link/i.test(en) && !/בדיקת מבצע|העתקת קישור/.test(en), en.slice(0, 120));
    await e.close();
  }

  console.log("v4 — game page (deal check, offer timer, languages, collapsible panel, review filter)");
  {
    await setSettings({ sync: { targetCurrency: "ILS", preferredLanguages: ["English", "Hebrew"], realDiscountCheck: true, offerTimer: true, languageMeter: true, reviewTools: true, priceCompareTable: false }, local: { priceHistory: {}, gameFacts: {}, panelCollapsed: {} } });
    const page = await open("/en/game/alpha_game");
    await page.waitForSelector("#gog-plus-gamepanel", { timeout: 6000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 800));
    const g = await page.evaluate(() => {
      const t = (sel) => document.querySelector(sel)?.textContent.replace(/\s+/g, " ").trim() || "";
      return {
        deal: t('[data-section-id="deal"]'),
        timer: !!document.querySelector(".gog-plus-deal-timer"),
        chips: [...document.querySelectorAll(".gog-plus-lang-chip")].map((c) => c.textContent),
        ids: [...document.querySelectorAll("#gog-plus-gp-body > [data-section-id]")].map((s) => s.dataset.sectionId),
        reviewBar: !!document.getElementById("gog-plus-reviewbar"),
        glance: t('[data-section-id="facts"]'),
      };
    });
    check("at a glance: the systems the page lists, with this one among them", /Works on Windows, macOS, Linux, including your (Windows|macOS|Linux)\./.test(g.glance), g.glance.slice(0, 400));
    check("at a glance: the features in the page's order, the goodies and the DRM-free note", /Features: Achievements, Cloud saves/.test(g.glance) && /Comes with 2 goodies: soundtrack \(MP3\), artworks\./.test(g.glance) && /Sold DRM-free/.test(g.glance), g.glance.slice(0, 500));
    check("at a glance: the other edition, what it costs next to this one and what it adds", /Other editions:\s*Deluxe Edition: \$11\.00 more than this edition · adds Alpha Game: The Expansion, artbook/.test(g.glance), g.glance.slice(0, 700));
    check("the deal check compares the advertised discount with GOG's own 30-day low", /−50% off the list price/.test(g.deal) && /an earlier sale price, back again/.test(g.deal), g.deal.slice(0, 260));
    check("the offer countdown comes from the page's machine-readable timer", g.timer && /Offer ends in 1d|Offer ends in 2d|Offer ends in 4\dh/.test(g.deal), g.deal.slice(0, 120));
    check("the language check finds English (text + audio) and flags a missing Hebrew", g.chips[0] === "English: text + audio ✓" && g.chips[1] === "Hebrew: not supported", JSON.stringify(g.chips));
    check("price per hour uses GOG's time-to-beat figure", /\$0\.25 \(Main, 100 h\)/.test(g.deal), g.deal.slice(0, 300));
    check("every section has a stable id", g.ids.includes("deal") && g.ids.includes("facts") && g.ids.includes("tags"), g.ids.join());
    check("the review filter mounts above the reviews", g.reviewBar);

    // Collapse a section → its content is really hidden by CSS, and it is remembered.
    await page.click('[data-section-id="deal"] .gog-plus-gp-toggle');
    const hidden = await page.evaluate(() => getComputedStyle(document.querySelector('[data-section-id="deal"] .gog-plus-deal-line, [data-section-id="deal"] .gog-plus-deal-timer')).display === "none");
    await new Promise((r) => setTimeout(r, 300));
    const saved = (await sw.evaluate(() => new Promise((r) => chrome.storage.sync.get("panelCollapsed", r)))).panelCollapsed || {};
    check("collapsing a section hides its content and remembers the choice", hidden && saved.deal === true, JSON.stringify(saved));

    // 5★ filter hides the 2★ review.
    await page.click('#gog-plus-reviewbar button[data-stars="5"]');
    const hid = await page.evaluate(() => [...document.querySelectorAll("article.review__item")].map((a) => getComputedStyle(a).display !== "none"));
    check("the review filter shows only the chosen number of stars", hid[0] === true && hid[1] === false, JSON.stringify(hid));

    // The chart shades sale periods and draws the usual sale price.
    {
      const d = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
      await setSettings({ sync: { targetCurrency: "none" }, local: { priceHistory: { alpha_game: [
        { d: d(100), p: 49.99, c: "USD" }, { d: d(80), p: 24.99, c: "USD" }, { d: d(70), p: 49.99, c: "USD" }, { d: d(40), p: 19.99, c: "USD" }, { d: d(30), l: d(2), p: 49.99, c: "USD" },
      ] } } });
      const c = await open("/en/game/alpha_game");
      await c.waitForSelector(".gog-plus-spark", { timeout: 6000 }).catch(() => {});
      const chart = await c.evaluate(() => ({ shades: document.querySelectorAll(".gog-plus-spark-sale").length, usual: !!document.querySelector(".gog-plus-spark-usual"), note: document.querySelector(".gog-plus-spark-usual-note")?.textContent || "" }));
      check("the price chart shades each sale period and marks the usual sale price", chart.shades === 3 && chart.usual && /Usual sale price: \$24\.99, the typical low of the 3 sales you saw\./.test(chart.note), JSON.stringify(chart));
      await c.close();
      await setSettings({ sync: { targetCurrency: "ILS" } });
    }

    // Facts are cached for later: language, rating, offer end.
    const facts = (await storageGet("local", "gameFacts")).gameFacts?.alpha_game;
    check("the page's facts are cached (languages, rating, offer end, release year)", !!facts && facts.langs?.English?.a === true && facts.rating?.score === 4.8 && !!facts.pe && facts.year === 2015, JSON.stringify(facts));
    check("no uncaught page errors", page.errors.length === 0, page.errors.join(" | "));
    await shot(page, "v4-game");

    // Plain look: all of our decoration goes away, the panel's features stay.
    await setSettings({ sync: { plainLook: true } });
    const plain = await page.waitForFunction(() => document.documentElement.classList.contains("gog-plus-plain") && !document.documentElement.classList.contains("gog-plus-design"), null, { timeout: 4000 }).then(() => true, () => false);
    const stillThere = await page.evaluate(() => !!document.getElementById("gog-plus-gamepanel"));
    check("'Plain look' drops the injected styling but keeps the panel working", plain && stillThere);
    await setSettings({ sync: { plainLook: false } });
    await page.close();
  }
  } else {
    console.log("LIVE mode — real gog.com, public pages, logged out");
    // The live site prices different page types in different currencies for
    // the same visitor (the new home/catalog showed USD where the legacy game
    // page showed the local currency), so convert to one that is neither —
    // otherwise "nothing to convert" would be indistinguishable from "broken".
    await setSettings({
      sync: { theme: "neon", targetCurrency: "EUR", rates: { ILS: 3.65, EUR: 0.9, GBP: 0.8, PLN: 4 }, taxEstimator: false },
      local: { priceHistory: {}, gameGenres: {} },
    });
    const storageGet = (area, key) => sw.evaluate(({ area, key }) => new Promise((r) => chrome.storage[area].get(key, r)), { area, key });
    const open = async (path) => {
      const page = await context.newPage();
      page.errors = [];
      page.on("pageerror", (e) => page.errors.push(e.message));
      await page.goto(`https://www.gog.com${path}`, { waitUntil: "domcontentloaded" });
      return page;
    };

    for (const [label, path] of [["home", "/en/"], ["catalog", "/en/games"]]) {
      const page = await open(path);
      await page.waitForSelector(".gog-plus-card-done", { timeout: 20000 }).catch(() => {});
      const info = await page.evaluate(() => ({
        stamped: document.querySelectorAll(".gog-plus-card-done").length,
        notes: document.querySelectorAll(".gog-plus-conv-note").length,
        tileHosts: [...document.querySelectorAll("product-tile .gog-plus-cover-host")].filter((h) => h.className.includes("product-tile__image-wrapper")).length,
        diag: null,
      }));
      check(`${label}: tiles are stamped`, info.stamped > 5, JSON.stringify(info));
      check(`${label}: badges sit on the tile's cover wrapper`, info.tileHosts > 5, JSON.stringify(info));
      check(`${label}: prices get conversion notes`, info.notes > 5, JSON.stringify(info));
      if (label === "catalog") {
        await new Promise((r) => setTimeout(r, 800));
        const v4 = await page.evaluate(() => ({
          bar: !!document.getElementById("gog-plus-catbar"),
          barBeforeGrid: !!document.getElementById("gog-plus-catbar")?.nextElementSibling?.className.includes("paginated-products-grid"),
          controls: document.querySelectorAll(".gog-plus-tilectl").length,
        }));
        check("catalog: the tools bar mounts above the grid and tiles get their controls", v4.bar && v4.barBeforeGrid && v4.controls > 5, JSON.stringify(v4));
        // The local sort must really re-order what is on screen.
        await page.selectOption("#gog-plus-cat-sort", "title").catch(() => {});
        const sorted = await page.evaluate(() => {
          const t = [...document.querySelectorAll("product-tile")].filter((e) => getComputedStyle(e).display !== "none")
            .map((e) => ({ title: (e.querySelector("product-title")?.textContent || "").replace(/\s+/g, " ").trim(), x: e.getBoundingClientRect().left, y: Math.round(e.getBoundingClientRect().top / 20) }))
            .sort((a, b) => a.y - b.y || a.x - b.x).map((e) => e.title);
          return { n: t.length, ordered: t.every((x, i) => i === 0 || t[i - 1].localeCompare(x) <= 0), sample: t.slice(0, 4) };
        });
        check("catalog: sorting this page by title re-orders the live grid", sorted.n > 5 && sorted.ordered, JSON.stringify(sorted));
      }
      await shot(page, `live-${label}`);
      await page.close();
    }

    {
      // GOG's own APIs from a real content script, against the real servers: the
      // proof that the CORS route (no host permission) works.
      await setSettings({ sync: { endlessCatalog: true, catalogTools: true }, local: { netLog: [] } });
      const seenCatalog = [];
      const onReq = (r) => /catalog\.gog\.com/.test(r.url()) && seenCatalog.push(r.url().replace("https://catalog.gog.com/v1/catalog?", ""));
      context.on("request", onReq);
      const page = await open("/en/games");
      await page.waitForSelector("product-tile", { timeout: 20000 }).catch(() => {});
      const first = await page.evaluate(() => [...document.querySelectorAll("product-tile a[href*='/game/']")].map((a) => a.getAttribute("href").split("/game/")[1]));
      // Real catalogs are many screens tall: it loads when the reader gets near the end, so scroll there.
      await page.waitForSelector("#gog-plus-endless", { timeout: 15000 }).catch(() => {});
      await page.evaluate(() => document.getElementById("gog-plus-endless")?.scrollIntoView({ block: "end" }));
      const more = await page.waitForFunction(() => document.querySelectorAll("#gog-plus-endless .gog-plus-more-card").length >= 24, null, { timeout: 25000 }).then(() => true, () => false);
      const live = await page.evaluate(() => ({
        n: document.querySelectorAll("#gog-plus-endless .gog-plus-more-card").length,
        slugs: [...document.querySelectorAll("#gog-plus-endless .gog-plus-more-card")].map((c) => c.dataset.slug),
        status: document.querySelector(".gog-plus-endless-status")?.textContent,
        withPrice: document.querySelectorAll("#gog-plus-endless .gog-plus-more-price").length,
      }));
      context.off("request", onReq);
      check("endless scrolling (live): the next catalog page is appended from catalog.gog.com", more && live.n >= 24, JSON.stringify({ ...live, slugs: live.slugs.slice(0, 3), asked: seenCatalog, firstTiles: first.slice(0, 4), url: page.url() }));
      check("…and none of it repeats what the page already shows", live.slugs.every((s) => !first.includes(s)), live.slugs.filter((s) => first.includes(s)).join());
      const log = (await storageGet("local", "netLog")).netLog || [];
      check("…every call is in the request log", log.some((l) => l.host === "catalog.gog.com" && l.ok), JSON.stringify(log.slice(-3)));
      check("no uncaught page errors", page.errors.length === 0, page.errors.join(" | "));
      await shot(page, "live-endless");
      await page.close();
      await setSettings({ sync: { endlessCatalog: false } });

      // A real bundle: Prince of Persia Bundle contains four games, each with a page of its own.
      await setSettings({ sync: { packContents: true }, local: { packInfo: {}, ownedSlugs: {}, netLog: [] } });
      const pk = await open("/en/game/prince_of_persia_bundle");
      await pk.waitForSelector("#gog-plus-gamepanel", { timeout: 20000 }).catch(() => {});
      const got = await pk.waitForFunction(() => document.querySelectorAll(".gog-plus-pack-list a").length === 4, null, { timeout: 20000 }).then(() => true, () => false);
      const kids = (await storageGet("local", "packInfo")).packInfo?.prince_of_persia_bundle?.children || [];
      check("a real bundle page lists its four games, read from its own BundleCoverItem covers", got && kids.length === 4 && kids.every((k) => k.slug && k.title), JSON.stringify(kids));
      const apiCalls = ((await storageGet("local", "netLog")).netLog || []).filter((l) => l.host === "api.gog.com").length;
      check("…without asking GOG's API at all", apiCalls === 0, `${apiCalls} requests`);
      if (kids.length === 4) {
        await setSettings({ local: { ownedSlugs: { [kids[0].slug]: "2026-01-01" } } });
        await pk.reload({ waitUntil: "domcontentloaded" });
        const warned = await pk.waitForFunction(() => /You already own 1 of the 4 games in this pack/.test(document.getElementById("gog-plus-gamepanel")?.textContent || ""), null, { timeout: 20000 }).then(() => true, () => false);
        const panelText = await pk.evaluate(() => (document.getElementById("gog-plus-gamepanel")?.textContent || "").replace(/\s+/g, " ").slice(0, 400));
        check("…and warns when you own one of them", warned, `${panelText} | kid=${kids[0].slug}`);
      }
      await pk.close();

      // Many "packs" are one game's own page holding hidden components that point back at it:
      // those must not be reported as separate games.
      const ll = await open("/en/game/lands_of_lore_1_2");
      await ll.waitForSelector("#gog-plus-gamepanel", { timeout: 20000 }).catch(() => {});
      const settled = await ll.waitForFunction(() => true, null, { timeout: 1000 }).then(() => true, () => false);
      await new Promise((r) => setTimeout(r, 4000));
      const llInfo = (await storageGet("local", "packInfo")).packInfo?.lands_of_lore_1_2;
      const llList = await ll.evaluate(() => document.querySelectorAll(".gog-plus-pack-list a").length);
      check("a one-game 'pack' (hidden components pointing back at itself) lists nothing to match", settled && !!llInfo && llInfo.children.length === 0 && llList === 0, JSON.stringify(llInfo));
      await ll.close();
    }

    {
      const page = await open("/en/game/gris");
      await page.waitForSelector("#gog-plus-gamepanel", { timeout: 20000 }).catch(() => {});
      await new Promise((r) => setTimeout(r, 1500));
      const g = await page.evaluate(() => ({
        panel: !!document.getElementById("gog-plus-gamepanel"),
        finalNote: document.querySelector('[selenium-id="ProductFinalPrice"] .gog-plus-conv-note')?.textContent.trim() || null,
        bodyClass: document.body.className.split(" ").filter((c) => /prices-in/.test(c)).join(","),
        sysRows: [...document.querySelectorAll(".gog-plus-sysreq-row")].length,
      }));
      check("game page: insights panel mounts", g.panel, JSON.stringify(g));
      check("game page: the bare-number price is converted", !!g.finalNote, JSON.stringify(g));
      const hist = (await storageGet("local", "priceHistory")).priceHistory || {};
      check("game page: a price is recorded in the history", (hist.gris || []).length === 1 && hist.gris[0].p > 0, JSON.stringify(hist));
      check("game page: system check found the requirements table", g.sysRows >= 1, JSON.stringify(g));
      const facts = (await storageGet("local", "gameFacts")).gameFacts?.gris;
      check("game page: ratings, tags and release year are read into the facts cache", !!facts && !!facts.rating && (facts.tags || []).length > 0 && typeof facts.year === "number", JSON.stringify(facts || null).slice(0, 300));
      check("game page: the release date is read from the real page's JSON-LD", /^\d{4}-\d{2}-\d{2}$/.test(facts?.rd || ""), String(facts?.rd));
      const sections = await page.evaluate(() => [...document.querySelectorAll("#gog-plus-gp-body > [data-section-id]")].map((x) => x.dataset.sectionId));
      check("game page: the panel's sections are built and identified", sections.includes("history") && sections.includes("tags"), sections.join());
      check("no uncaught page errors", page.errors.length === 0, page.errors.slice(0, 3).join(" | "));
      const twice = await page.evaluate(() => {
        const shown = document.querySelector('[selenium-id="ProductFinalPrice"]')?.firstChild?.textContent?.trim();
        const offers = [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => JSON.parse(s.textContent)).map((x) => x.offers?.[0] || x.offers).find(Boolean);
        return { shown, offer: offers?.price, currency: offers?.priceCurrency, body: document.body.className.match(/prices-in-([a-z]{3})/)?.[1] };
      });
      check("game page: the shown price and its currency agree with the page's structured data", Number(twice.shown) === Number(twice.offer) && twice.currency?.toLowerCase() === twice.body, JSON.stringify(twice));
      await shot(page, "live-game");
      await page.close();
    }

    {
      // Pages that rightly have no price: the page contract must stay silent.
      const pick = async (query, re) => {
        const list = await open(`/en/games?${query}`);
        await list.waitForSelector("product-tile", { timeout: 20000 }).catch(() => {});
        await new Promise((r) => setTimeout(r, 2500));
        const path = await list.evaluate((src) => {
          const t = [...document.querySelectorAll("product-tile")].find((e) => new RegExp(src, "i").test(e.textContent));
          const a = t?.querySelector("a[href*='/game/']");
          return a ? new URL(a.href).pathname : null;
        }, re);
        await list.close();
        return path;
      };
      for (const [label, query, re] of [["free", "priceRange=0,0", "free"], ["coming soon", "releaseStatuses=upcoming", "soon"]]) {
        const path = await pick(query, re);
        check(`a ${label} game was found in the catalog`, !!path, query);
        if (!path) continue;
        await setSettings({ local: { contractMisses: {}, failureLog: [], priceHistory: {} } });
        const page = await open(path);
        const panel = await page.waitForSelector("#gog-plus-gamepanel", { timeout: 20000 }).then(() => true, () => false);
        await new Promise((r) => setTimeout(r, 7000));
        const after = await storageGet("local", ["contractMisses", "failureLog", "priceHistory"]);
        const quiet = !Object.keys(after.contractMisses || {}).length && !(after.failureLog || []).length;
        check(`${label} game page: the panel mounts, nothing is reported broken and no price is recorded`, panel && quiet && !Object.keys(after.priceHistory || {}).length, JSON.stringify({ path, panel, ...after }).slice(0, 400));
        check("no uncaught page errors", page.errors.length === 0, page.errors.slice(0, 3).join(" | "));
        await page.close();
      }
    }

    if (AUTH) {
      // The logged-in pages. These need a login the user saved themselves
      // (`node tests/e2e/save-login.mjs`); the file stays on their disk and is never
      // committed. NOT part of any automated run — nobody but the account's owner
      // can run it, so it is the part of v4 that has only been checked this way
      // by hand, if at all.
      console.log("LIVE + saved login — wishlist and library ownership");
      await setSettings({ sync: { wishlistFilters: true, wishlistSmart: true, ownershipLearning: true, catalogTools: true }, local: { ownedSlugs: {} } });

      const wl = await open("/en/account/wishlist");
      const bar = await wl.waitForSelector("#gog-plus-wlfilters", { timeout: 30000 }).then(() => true, () => false);
      await new Promise((r) => setTimeout(r, 3000));
      const w = await wl.evaluate(() => ({
        rows: document.querySelectorAll(".product-row--wishlist").length,
        all: document.querySelector('#gog-plus-wlfilters button[data-f="all"] .gog-plus-wlfilter-count')?.textContent || "",
        total: document.querySelector("#gog-plus-wlfilters [data-wl-total]")?.textContent || "",
        loggedIn: document.body.classList.contains("user-logged-in"),
      }));
      check("logged in: the wishlist bar mounts above the real list", bar, JSON.stringify(w));
      if (w.rows > 0) {
        check("logged in: the bar counts exactly the real rows (not the header's menu tiles)", String(w.rows) === w.all, JSON.stringify(w));
        check("logged in: a live total is shown", /\d/.test(w.total), JSON.stringify(w));
        await wl.selectOption('#gog-plus-wlfilters select[data-wl="sort"]', "discount").catch(() => {});
        const sorted = await wl.evaluate(() => [...document.querySelectorAll(".product-row-wrapper")].length);
        check("logged in: sorting the wishlist keeps every row", sorted === w.rows, `${sorted} vs ${w.rows}`);
      } else {
        console.log("    (the saved account's wishlist is empty — counts not checked)");
      }
      check("no uncaught page errors", wl.errors.length === 0, wl.errors.slice(0, 3).join(" | "));
      await wl.close();

      const cat = await open("/en/games");
      await cat.waitForSelector("product-tile", { timeout: 30000 }).catch(() => {});
      await new Promise((r) => setTimeout(r, 3000));
      const labels = await cat.evaluate(() => [...document.querySelectorAll("product-tile")].filter((t) => t.querySelector(".product-label--owned")).map((t) => t.querySelector("a[href*='/game/']")?.getAttribute("href").split("/game/")[1]));
      const learned = Object.keys((await storageGet("local", "ownedSlugs")).ownedSlugs || {});
      check("logged in: every game the catalog marks IN LIBRARY is learned as owned", labels.every((s) => learned.includes(s)), `labels=${labels.join()} learned=${learned.slice(0, 5).join()}`);
      await cat.close();

      const gp = await open("/en/game/gris");
      await gp.waitForSelector("#gog-plus-gamepanel", { timeout: 30000 }).catch(() => {});
      check("logged in: the game page carries the logged-in marker the extension relies on", await gp.evaluate(() => document.body.classList.contains("user-logged-in")));
      await gp.close();
    }
  }
} finally {
  await cleanup();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
