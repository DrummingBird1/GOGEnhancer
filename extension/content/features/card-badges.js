/**
 * GOG+ card-badge feature: refund/mod/lowest-price badges, tag-colour dot,
 * era-aware + genre-aware cover theming, and the hover quick-look tooltip
 * on every game card. Pulled out of the former single-file content.js
 * during the module split.
 *
 * applyCardBadges() is ARCHITECTURE.md's own documented "hot zone" — regression
 * coverage lives in tests/apply-card-badges.test.js. Read that file's
 * comments, and cardCoverHost() in content/gog-dom.js, before touching the
 * cover-host resolution logic.
 */
// @ts-check

(() => {
  "use strict";

  const state = window.GOGPlusContentState;
  const { escapeHtml } = window.GOGPlusDomSafety;
  const { symbolFor } = window.GOGPlusCurrencyFormat;
  const { matchGenrePattern } = window.GOGPlusGenres;
  const { slugFromHref } = window.GOGPlusContentUtils;

  // Build the quick-look HTML stamped on each game card as data-gog-plus-tip.
  // Shows price-history stats + a mini sparkline + the user's tags. Returns "" for
  // cards with no data so we don't clutter every fresh card with an empty tooltip.
  function buildQuickLookHtml(slug) {
    const ph = window.GOGPlusHistoryCore.comparable(state.settings.priceHistory?.[slug]);
    const tags = state.settings.tags?.[slug] || [];
    if ((!ph || !ph.length) && !tags.length) return "";
    const title = slug.split("_").map((w) => w[0]?.toUpperCase() + w.slice(1)).join(" ");
    let body = `<strong>${escapeHtml(title)}</strong>`;
    if (ph && ph.length) {
      const prices = ph.map((e) => e.p);
      const minP = Math.min(...prices);
      const latest = ph[ph.length - 1];
      const sym = symbolFor(latest.c || "USD");
      const minIdx = prices.indexOf(minP);
      const isAtLow = latest.p === minP;
      body += `<br><span class="gog-plus-ql-row"><em>Current:</em> ${sym}${latest.p.toFixed(2)}${isAtLow ? " ⭐" : ""}</span>`;
      body += `<span class="gog-plus-ql-row"><em>Lowest seen by you:</em> ${sym}${minP.toFixed(2)} <span class="gog-plus-ql-dim">(${ph[minIdx].d})</span></span>`;
      body += `<span class="gog-plus-ql-row"><em>Snapshots:</em> ${ph.length}</span>`;
      body += `<span class="gog-plus-ql-row"><em>Last visit:</em> ${latest.d}</span>`;
      if (ph.length >= 2) body += buildMiniSparkline(ph);
    }
    if (tags.length) {
      const chips = tags.map((t) => `<span class="gog-plus-ql-tag" data-no-i18n>${escapeHtml(t)}</span>`).join("");
      body += `<div class="gog-plus-ql-tags">${chips}</div>`;
    }
    return body;
  }

  // Inline SVG sparkline for the quick-look tooltip — last 10 snapshots,
  // single-line stroke, currentColor so theme picks the hue.
  function buildMiniSparkline(history) {
    const points = history.slice(-10);
    const prices = points.map((e) => e.p);
    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    const range = maxP - minP || 1;
    const W = 120, H = 22, PAD = 2;
    const coords = points.map((e, i) => ({
      x: PAD + (i / (points.length - 1)) * (W - PAD * 2),
      y: PAD + (H - PAD * 2) - ((e.p - minP) / range) * (H - PAD * 2),
    }));
    const pts = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`);
    const last = coords[coords.length - 1];
    // Soft area fill under the line + an emphasized endpoint dot, so the
    // "where are we now" read is immediate even at this small size — same
    // treatment as the full renderSparkline() in the game panel.
    const areaPath = `M${pts.join(" L")} L${last.x.toFixed(1)},${(H - PAD).toFixed(1)} L${PAD},${(H - PAD).toFixed(1)} Z`;
    return `<svg class="gog-plus-ql-mini-spark" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none" aria-hidden="true">
      <path d="${areaPath}" fill="currentColor" fill-opacity="0.12" stroke="none"/>
      <path d="M${pts.join(" L")}" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${last.x.toFixed(1)}" cy="${last.y.toFixed(1)}" r="1.6" fill="currentColor"/>
    </svg>`;
  }

  /**
   * The overlay the era/genre cover effects are drawn on (see
   * design-injection.css): a child of the cover host, so the host's own
   * ::before/::after (GOG's aspect-ratio spacer) are never replaced.
   * @param {Element} host
   */
  function ensureFx(host) {
    if (host.querySelector(":scope > .gog-plus-fx")) return;
    const fx = document.createElement("span");
    fx.className = "gog-plus-fx";
    fx.setAttribute("aria-hidden", "true");
    host.appendChild(fx);
  }


  function applyCardBadges(root = document) {
    // Tighter selector: skip cards we already processed, and only consider
    // anchors that have an image AND aren't tiny carousel previews.
    const { findCards, cardCoverHost } = window.GOGPlusGogDom;
    const seenSlugs = new Set();
    // Two phases. Reading layout (cardCoverHost → getBoundingClientRect,
    // getComputedStyle) between writes makes the browser re-layout the page for
    // every card; reading for all of them first and writing afterwards keeps it
    // to one layout per pass (a 400-tile page took ~240 ms before, measured by
    // the end-to-end performance budget).
    /** @type {Array<{ card: Element, slug: string, host: Element, wasStatic: boolean }>} */
    const jobs = [];
    findCards(root).forEach((card) => {
      const img = card.querySelector("img, picture");
      if (!img) return;

      // Many GOG cards are duplicate anchors (cover-link + body-link wrap the
      // same product). De-dupe per slug so we don't stamp twice.
      const slug = slugFromHref(card.getAttribute("href"));
      if (!slug) return;
      if (seenSlugs.has(slug)) return;

      // A SAFE host for the absolute-positioned strip — never the card
      // itself (see GOGPlusGogDom.cardCoverHost).
      const host = cardCoverHost(card, img);
      if (!host) return;

      seenSlugs.add(slug);
      jobs.push({ card, slug, host, wasStatic: getComputedStyle(host).position === "static" });
    });

    jobs.forEach(({ card, slug, host, wasStatic }) => {
      card.classList.add("gog-plus-card-done");
      card.classList.add("gog-plus-card");
      if (state.settings.richTooltips) {
        const ql = buildQuickLookHtml(slug);
        if (ql) /** @type {HTMLElement} */ (card).dataset.gogPlusTip = ql;
      }

      // Mark the chosen cover host so CSS scopes badges to it.
      host.classList.add("gog-plus-cover-host");
      // Ensure positioning context exists WITHOUT !important.
      if (wasStatic) {
        /** @type {HTMLElement} */ (host).style.position = "relative";
      }

      // Era-aware styling — applied to the cover host, not the whole card.
      const isClassic = !!card.querySelector(
        '[class*="good-old-game"], [class*="goodOldGame"]'
      ) || /good old game/i.test(card.textContent || "");
      if (isClassic && state.settings.designInjection) {
        ensureFx(host);
        host.classList.add("gog-plus-cover--classic");
      }
      if (/cyberpunk|witcher/i.test(slug) && state.settings.designInjection) {
        host.classList.add("gog-plus-cover--neon");
      }
      if (state.settings.designInjection) {
        // Prefer the real genre read off the game's own page (cached on
        // visit — see maybeRecordGameGenre) over the franchise/keyword
        // regex fallback (matchGenrePattern), which only recognizes titles
        // hand-listed in GENRE_PATTERNS.
        const genre = (state.settings.gameGenres && state.settings.gameGenres[slug]) || matchGenrePattern(slug);
        // Stored data from an older import can hold any string; a space in
        // it would make classList.add throw and drop the whole badge strip.
        if (genre && /^[a-z][a-z0-9-]*$/.test(genre)) {
          ensureFx(host);
          host.classList.add(`gog-plus-cover--genre-${genre}`);
        }
      }

      const strip = document.createElement("div");
      strip.className = "gog-plus-badges";

      if (state.settings.refundBadge) {
        const b = document.createElement("span");
        b.className = "gog-plus-badge gog-plus-badge-refund";
        b.innerHTML = `<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
          <path d="M6 1L1 4v3c0 2.5 2 4.5 5 5 3-.5 5-2.5 5-5V4L6 1z"
            fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
          <path d="M4 6l1.5 1.5L8 5" fill="none" stroke="currentColor" stroke-width="1.4"
            stroke-linecap="round" stroke-linejoin="round"/>
        </svg>30-day refund`;
        if (state.settings.richTooltips) {
          b.dataset.gogPlusTip =
            "<strong>30-day refund</strong><br>GOG offers a money-back guarantee within 30 days, no questions asked.";
        } else {
          b.title = "30-day money-back guarantee";
        }
        strip.appendChild(b);
      }

      if (
        state.settings.modIndicator &&
        Array.isArray(state.settings.modsList) &&
        state.settings.modsList.includes(slug)
      ) {
        const m = document.createElement("span");
        m.className = "gog-plus-badge gog-plus-badge-mod";
        m.textContent = "★ MOD";
        if (state.settings.richTooltips) {
          m.dataset.gogPlusTip =
            "<strong>★ One-click Mods</strong><br>This game has GOG-curated mods that install with a single click.";
        } else {
          m.title = "One-click Mods available";
        }
        strip.appendChild(m);
      }

      // Historical-low badge (#06). Uses the preloaded price-history cache — no
      // async read in the hot path. Mirrors the "at low" logic already used by
      // the hover quick-look: the game is flagged when its latest recorded
      // snapshot equals the lowest we've ever recorded, over >=2 snapshots.
      if (state.settings.lowestPriceBadge && state.settings.priceHistory) {
        const ph = window.GOGPlusHistoryCore.comparable(state.settings.priceHistory[slug]);
        if (Array.isArray(ph) && ph.length >= 2) {
          const prices = ph.map((e) => e.p);
          const minP = Math.min(...prices);
          const latest = ph[ph.length - 1];
          if (latest.p === minP) {
            const lo = document.createElement("span");
            lo.className = "gog-plus-badge gog-plus-badge-low";
            lo.textContent = "💎 Low";
            if (state.settings.richTooltips) {
              lo.dataset.gogPlusTip = `<strong>💎 Lowest seen by you</strong><br>This is the lowest price recorded here (${symbolFor(
                latest.c || "USD"
              )}${minP.toFixed(2)}), across ${ph.length} snapshots.`;
            } else {
              lo.title = "At the lowest price you have seen";
            }
            strip.appendChild(lo);
          }
        }
      }

      // Offer-ending badge: only for games whose offer end the extension saw on
      // their own page (the `timer` attribute — see recordGameFacts), and only
      // inside the last 3 days. It never guesses an end date.
      if (state.settings.offerTimer) {
        const pe = state.settings.gameFacts?.[slug]?.pe;
        const info = pe ? window.GOGPlusDeals?.offerEndsIn(pe) : null;
        if (info && info.soon) {
          const en = document.createElement("span");
          en.className = `gog-plus-badge gog-plus-badge-ends${info.urgent ? "" : " is-soon"}`;
          en.textContent = `⏳ ${info.label}`;
          if (state.settings.richTooltips) {
            en.dataset.gogPlusTip = `<strong>Offer ending</strong><br>The current discount ends in ${info.label} (as of when you last opened this game).`;
          } else {
            en.title = `Offer ends in ${info.label}`;
          }
          strip.appendChild(en);
        }
      }

      if (strip.childNodes.length) {
        host.appendChild(strip);
        host.classList.add("gog-plus-cover-host--has-badges");
      }

      // Tag-colour dot (#04). A small corner marker on cards you've tagged,
      // tinted with the first tag that has a colour. Removed + re-added on the
      // storage-change path (see the onChange cleanup), so it can't duplicate.
      if (state.settings.customTags && state.settings.tags) {
        refreshTagDot(host, slug);
      }

      // Quick-add-tag (v3.0.0) — a small hover button in the one corner the
      // badge strip and tag dot don't already use (bottom-start). Gated on
      // customTags same as the dot above. Lets a user tag a game straight
      // from a listing page without opening it — see openQuickAddTag() for
      // the popover this opens.
      if (state.settings.customTags && !host.querySelector(":scope > .gog-plus-quickadd-btn")) {
        const addBtn = document.createElement("button");
        addBtn.type = "button";
        addBtn.className = "gog-plus-quickadd-btn";
        addBtn.textContent = "+";
        addBtn.setAttribute("aria-label", "Add a tag");
        addBtn.title = "Add a tag";
        addBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          openQuickAddTag(host, slug);
        });
        host.appendChild(addBtn);
      }
    });
  }

  // Builds (or rebuilds) the tag-colour dot for one card's cover host. Split
  // out of the main applyCardBadges loop so the quick-add-tag popover can
  // call it again right after writing a new tag, without waiting for the
  // next debounced processAll() pass to notice the storage change.
  /**
   * @param {Element} host
   * @param {string} slug
   */
  function refreshTagDot(host, slug) {
    host.querySelector(".gog-plus-tag-dot")?.remove();
    const slugTags = state.settings.tags?.[slug];
    if (!Array.isArray(slugTags) || !slugTags.length) {
      host.classList.remove("gog-plus-cover-host--has-tagdot");
      return;
    }
    const dot = document.createElement("span");
    dot.className = "gog-plus-tag-dot";
    const colored = slugTags.find(
      (t) =>
        state.settings.tagColors?.[t] &&
        /^#[0-9a-f]{3,8}$/i.test(state.settings.tagColors[t])
    );
    if (colored) dot.style.setProperty("--gog-plus-tag-dot", state.settings.tagColors[colored]);
    const names = slugTags.join(", ");
    if (state.settings.richTooltips) {
      dot.dataset.gogPlusTip = `<strong>Your tags</strong><br>${escapeHtml(names)}`;
    } else {
      dot.title = `Tags: ${names}`;
    }
    host.appendChild(dot);
    host.classList.add("gog-plus-cover-host--has-tagdot");
  }

  // Anchored popover with a single text input, modeled after tags/features/
  // tag-management.js's openTagMenu (outside-click dismiss) since tooltips.js
  // is display-only and can't host an interactive control. Scoped INSIDE the
  // cover host (not document.body) so it never needs viewport-position math —
  // host is already the safe position:relative anchor applyCardBadges
  // established, never the card root (see this file's top-of-file comment).
  /**
   * @param {Element} host
   * @param {string} slug
   */
  function openQuickAddTag(host, slug) {
    host.querySelector(".gog-plus-quickadd-popover")?.remove();
    const pop = document.createElement("div");
    pop.className = "gog-plus-quickadd-popover";
    const input = document.createElement("input");
    input.type = "text";
    input.placeholder = "New tag…";
    input.maxLength = 40;
    const submit = document.createElement("button");
    submit.type = "button";
    submit.textContent = "Add";

    const close = () => {
      pop.remove();
      document.removeEventListener("mousedown", onOutside, true);
    };
    const onOutside = (e) => {
      if (!pop.contains(/** @type {Node} */ (e.target))) close();
    };

    const commit = async () => {
      const value = input.value.trim();
      if (!value) {
        close();
        return;
      }
      const current = state.settings.tags?.[slug] || [];
      if (!current.includes(value)) {
        const next = { ...(state.settings.tags || {}), [slug]: [...current, value] };
        state.settings.tags = next;
        await window.GOGPlusStorage.set({ tags: next });
        refreshTagDot(host, slug);
        window.GOGPlusToasts?.show(`Tag added: ${value}`);
      }
      close();
    };

    submit.addEventListener("click", (e) => {
      e.stopPropagation();
      commit();
    });
    input.addEventListener("click", (e) => e.stopPropagation());
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        commit();
      } else if (e.key === "Escape") {
        close();
      }
    });

    pop.appendChild(input);
    pop.appendChild(submit);
    host.appendChild(pop);
    input.focus();
    // Deferred so the click that opened this popover doesn't immediately
    // count as the "outside" click that closes it.
    setTimeout(() => document.addEventListener("mousedown", onOutside, true), 0);
  }

  window.GOGPlusCardBadges = {
    buildQuickLookHtml,
    buildMiniSparkline,
    applyCardBadges,
    refreshTagDot,
    openQuickAddTag,
  };
})();
