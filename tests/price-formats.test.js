import { describe, it, expect } from "vitest";

// As in the extension: the currency table (defaults.js) loads before the parser.
await import("../extension/lib/defaults.js");
await import("../extension/content/gog-dom.js");
await import("../extension/content/currency-detection.js");
const { parsePrice } = window.GOGPlusCurrency;

describe("parsePrice — every currency, in every site language's number format", () => {
  // On gog.com the decimal mark follows the site language, not the currency:
  // /de, /fr, /pl and /ru print a shekel price "55,80", /en and /zh "55.80"
  // (checked live, 2026-12-18).
  const styles = {
    en: (v, p) => v.toLocaleString("en-US", { minimumFractionDigits: p, maximumFractionDigits: p }),
    de: (v, p) => v.toLocaleString("de-DE", { minimumFractionDigits: p, maximumFractionDigits: p }),
    fr: (v, p) => v.toLocaleString("fr-FR", { minimumFractionDigits: p, maximumFractionDigits: p }),
    ru: (v, p) => v.toLocaleString("ru-RU", { minimumFractionDigits: p, maximumFractionDigits: p }),
    plain: (v, p) => v.toFixed(p),
    plainComma: (v, p) => v.toFixed(p).replace(".", ","),
  };
  it("reads the same amount whatever the format and the symbol's side", () => {
    const fails = [];
    for (const c of window.GOG_PLUS_CURRENCIES.TABLE) {
      for (const places of [2, 0]) {
        for (const raw of [9.99, 55.8, 1299.5, 26069]) {
          const val = places ? raw : Math.round(raw);
          for (const [name, fmt] of Object.entries(styles)) {
            const n = fmt(val, places);
            for (const t of [`${c.symbol}${n}`, `${n} ${c.symbol}`, `${c.symbol} ${n}`]) {
              const got = parsePrice(t, c.code);
              if (got === null || Math.abs(got - val) > 1e-9) fails.push(`${c.code} ${name} "${t}" -> ${got}`);
            }
          }
        }
      }
    }
    expect(fails).toEqual([]);
  });
  it("the cases that were wrong before: a comma decimal in a dot currency, and the reverse", () => {
    expect(parsePrice("₪55,80", "ILS")).toBe(55.8);
    expect(parsePrice("$186,00", "USD")).toBe(186);
    expect(parsePrice("€1,299", "EUR")).toBe(1299);
    expect(parsePrice("€1,299.00", "EUR")).toBe(1299);
  });
});
