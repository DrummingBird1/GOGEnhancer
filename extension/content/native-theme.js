/**
 * GOG+ "Native" theme — injected UI that looks like it belongs on whatever
 * gog.com currently looks like.
 *
 * The other themes hard-code a palette, which is exactly what stops matching
 * when the site is redesigned. This one hard-codes nothing: at apply time it
 * reads the page's own computed colours and font (background, text, and the
 * primary call-to-action colour for the accent) and writes them into the
 * --gp-* custom properties the injected UI already uses. A dark site gets the
 * dark base palette for the accessory colours, a light one the light palette.
 *
 * If the page can't be sampled (colours not rgb(), nothing opaque found) it
 * returns null and the caller falls back to the default theme — it never
 * guesses.
 */
// @ts-check

(() => {
  "use strict";

  /** @typedef {{ r: number, g: number, b: number, a: number }} Rgba */

  /**
   * Parses the rgb()/rgba() strings getComputedStyle() returns for sRGB
   * colours. Anything else (oklch(), color(), "transparent" is handled) → null.
   * @param {string | null | undefined} str
   * @returns {Rgba | null}
   */
  function parseColor(str) {
    if (!str) return null;
    if (str === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
    const m = str.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
    if (!m) return null;
    let a = 1;
    if (m[4] !== undefined) a = m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return { r: +m[1], g: +m[2], b: +m[3], a };
  }

  /** WCAG relative luminance, 0 (black) – 1 (white). @param {Rgba} c */
  function luminance(c) {
    const ch = [c.r, c.g, c.b].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  }

  /** Rough "is this a colour or a grey" test — 0 grey .. 1 vivid. @param {Rgba} c */
  function saturation(c) {
    const max = Math.max(c.r, c.g, c.b);
    const min = Math.min(c.r, c.g, c.b);
    return max === 0 ? 0 : (max - min) / max;
  }

  /** Linear blend of two colours; t=0 → a, t=1 → b. @param {Rgba} a @param {Rgba} b @param {number} t */
  function mix(a, b, t) {
    return {
      r: Math.round(a.r + (b.r - a.r) * t),
      g: Math.round(a.g + (b.g - a.g) * t),
      b: Math.round(a.b + (b.b - a.b) * t),
      a: 1,
    };
  }

  /** @param {Rgba} c @param {number} [alpha] */
  function css(c, alpha = c.a) {
    return alpha >= 1 ? `rgb(${c.r}, ${c.g}, ${c.b})` : `rgba(${c.r}, ${c.g}, ${c.b}, ${alpha})`;
  }

  /** WCAG contrast ratio of two opaque colours. @param {Rgba} a @param {Rgba} b */
  function contrast(a, b) {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  }

  /**
   * `c`, moved toward the page's text colour only as far as it takes to read it on `bg`.
   * @param {Rgba} c @param {Rgba} text @param {Rgba} bg @param {number} [min]
   */
  function readable(c, text, bg, min = 4.5) {
    for (let t = 0; t < 1; t += 0.05) {
      const m = mix(c, text, t);
      if (contrast(m, bg) >= min) return m;
    }
    return { ...text, a: 1 };
  }

  /**
   * The text colour at the lowest opacity, from `alpha` up, that still reads on `bg`.
   * @param {Rgba} text @param {Rgba} bg @param {number} alpha
   */
  function faded(text, bg, alpha) {
    let a = alpha;
    while (a < 1 && contrast(mix(bg, text, a), bg) < 4.5) a += 0.05;
    return css(text, Math.min(1, Math.round(a * 100) / 100));
  }

  // The accessory colours of the dark and the light palette in content.css.
  const ACCESSORY = {
    dark: { "--gp-green": "rgb(127, 255, 166)", "--gp-pink": "rgb(255, 107, 157)", "--gp-gold": "rgb(255, 211, 107)", "--gp-amber": "rgb(255, 191, 71)" },
    light: { "--gp-green": "rgb(19, 122, 66)", "--gp-pink": "rgb(179, 35, 106)", "--gp-gold": "rgb(122, 90, 0)", "--gp-amber": "rgb(138, 90, 0)" },
  };

  /**
   * @typedef {Object} SiteSample
   * @property {Rgba} bg
   * @property {Rgba} text
   * @property {Rgba | null} accent
   * @property {string} fontFamily
   */

  /**
   * Maps a sample of the site to the --gp-* tokens.
   * @param {SiteSample} s
   * @returns {{ isDark: boolean, vars: Record<string, string> }}
   */
  function deriveTokens(s) {
    const isDark = luminance(s.bg) < 0.4;
    const surface = mix(s.bg, s.text, 0.07);
    // The hardest background our text sits on: the panel itself on a dark site, its
    // slightly darker boxes (--gp-well) on a light one.
    const worst = isDark ? surface : mix(surface, { r: 0, g: 0, b: 0, a: 1 }, 0.05);
    /** @type {Record<string, string>} */
    const vars = {
      "--gp-bg": css(s.bg),
      "--gp-surface": css(surface),
      "--gp-text": css(s.text),
      "--gp-text-dim": faded(s.text, worst, 0.65),
      "--gp-text-muted": faded(s.text, worst, 0.4),
      "--gp-border": css(s.text, 0.12),
      "--gp-border-strong": css(s.text, 0.25),
    };
    for (const [name, value] of Object.entries(isDark ? ACCESSORY.dark : ACCESSORY.light)) {
      vars[name] = css(readable(/** @type {Rgba} */ (parseColor(value)), s.text, worst));
    }
    if (s.accent) {
      vars["--gp-magenta"] = css(readable(s.accent, s.text, worst, 3)); // fills and borders
      vars["--gp-cyan"] = css(readable(mix(s.accent, s.text, 0.35), s.text, worst));
    }
    if (s.fontFamily) vars["--gp-body"] = s.fontFamily;
    return { isDark, vars };
  }

  const TOKEN_NAMES = [
    "--gp-bg",
    "--gp-surface",
    "--gp-text",
    "--gp-text-dim",
    "--gp-text-muted",
    "--gp-border",
    "--gp-border-strong",
    "--gp-magenta",
    "--gp-cyan",
    "--gp-green",
    "--gp-pink",
    "--gp-gold",
    "--gp-amber",
    "--gp-body",
  ];

  // The page's primary call-to-action, most specific first. Its fill colour is
  // the closest thing a store has to a brand accent.
  const CTA_SELECTORS = [
    'button[class*="add-to-cart"]',
    'button[class*="AddToCart"]',
    '[class*="buy-button"]',
    '[class*="BuyButton"]',
    'button[class*="primary"]',
    'a[class*="button"][class*="primary"]',
    'button[class*="cart"]',
  ];

  /** @returns {SiteSample | null} */
  function sample() {
    // Background: nearest opaque ancestor of <main>/<body>.
    let bg = null;
    for (let el = document.querySelector("main, [role='main']") || document.body; el; el = el.parentElement) {
      const c = parseColor(getComputedStyle(el).backgroundColor);
      if (c && c.a >= 0.5) {
        bg = c;
        break;
      }
    }
    const bodyStyle = getComputedStyle(document.body);
    const text = parseColor(bodyStyle.color);
    if (!bg || !text) return null;

    /** @type {Rgba | null} */
    let accent = null;
    for (const sel of CTA_SELECTORS) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const cs = getComputedStyle(el);
      for (const raw of [cs.backgroundColor, cs.color]) {
        const c = parseColor(raw);
        if (c && c.a >= 0.5 && saturation(c) > 0.25) {
          accent = c;
          break;
        }
      }
      if (accent) break;
    }
    return { bg, text, accent, fontFamily: bodyStyle.fontFamily || "" };
  }

  /**
   * Writes the sampled tokens onto `el` (normally <html>).
   * @param {HTMLElement} [el] @param {SiteSample | null} [s] a sample taken already
   * @returns {{ isDark: boolean } | null} null when the page couldn't be sampled
   */
  function apply(el = document.documentElement, s = sample()) {
    if (!s) {
      clear(el);
      return null;
    }
    const { isDark, vars } = deriveTokens(s);
    for (const name of TOKEN_NAMES) {
      if (name in vars) el.style.setProperty(name, vars[name]);
      else el.style.removeProperty(name);
    }
    return { isDark };
  }

  /** Whether the page itself is light, whatever theme the user picked. @param {SiteSample | null} [s] */
  function siteIsLight(s = sample()) {
    return !!s && luminance(s.bg) >= 0.4;
  }

  /** @param {HTMLElement} [el] */
  function clear(el = document.documentElement) {
    for (const name of TOKEN_NAMES) el.style.removeProperty(name);
  }

  window.GOGPlusNativeTheme = { parseColor, luminance, saturation, mix, contrast, deriveTokens, sample, siteIsLight, apply, clear };
})();
