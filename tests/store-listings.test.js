// The store description for every language: one plain-text file per
// `extension/_locales` folder in `store-assets/listings/`, pasted as-is into the
// Chrome Web Store, Edge Add-ons and addons.mozilla.org. This fails when a
// language has no file, a required link is missing, Markdown slips in (the
// Chrome and Edge forms show it literally), a text outgrows a store's limit,
// or a translation drops part of the English text.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const LOCALES_DIR = join(ROOT, "extension", "_locales");
const LISTINGS_DIR = join(ROOT, "store-assets", "listings");
const LOCALES = readdirSync(LOCALES_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();

const manifest = JSON.parse(readFileSync(join(ROOT, "extension", "manifest.json"), "utf8"));
const read = (locale) => readFileSync(join(LISTINGS_DIR, `${locale}.txt`), "utf8");

// The Solvaris pages have a Hebrew version; every other language uses the root.
const solvarisRoot = (locale) => (locale === "he" ? "https://solvaris-website.pages.dev/he/" : "https://solvaris-website.pages.dev/");
const REQUIRED_LINKS = (locale) => [
  `${solvarisRoot(locale)}projects/gog-enhancer/`,
  solvarisRoot(locale),
  "https://drummingbird1.github.io/GOGEnhancer/privacy.html",
  "https://github.com/DrummingBird1/GOGEnhancer/issues",
  "https://ko-fi.com/solvaris1",
  "https://buymeacoffee.com/solvaris",
  "https://www.patreon.com/c/Solvaris",
];

const EDGE_MAX = 10000; // Edge Add-ons; the Chrome Web Store allows 16,000
const STORE_MIN = 250; // Edge Add-ons' minimum
const SUMMARY_MAX = 132; // Chrome Web Store short description

const headings = (text) => text.split("\n").filter((l) => /^\p{Extended_Pictographic}/u.test(l));
const bullets = (text) => text.split("\n").filter((l) => l.startsWith("• "));

describe("store descriptions", () => {
  it("finds the store languages", () => {
    expect(LOCALES).toContain("en");
    expect(LOCALES.length).toBeGreaterThanOrEqual(9);
  });

  it("has nothing in store-assets/listings but the language files and the index", () => {
    const extra = readdirSync(LISTINGS_DIR).filter((f) => f !== "README.md" && !LOCALES.includes(f.replace(/\.txt$/, "")));
    expect(extra).toEqual([]);
  });

  describe.each(LOCALES)("%s", (locale) => {
    it("has a description file", () => {
      expect(existsSync(join(LISTINGS_DIR, `${locale}.txt`))).toBe(true);
    });

    it("links the Solvaris pages, the privacy policy, support and all three donation pages", () => {
      const text = read(locale);
      for (const url of REQUIRED_LINKS(locale)) expect(text, url).toContain(url);
    });

    it("has no Markdown, which the Chrome and Edge forms would show as is", () => {
      const lines = read(locale).split("\n");
      for (const line of lines) {
        expect(line, line).not.toMatch(/^\s*#{1,6}\s/); // headings
        expect(line, line).not.toMatch(/\*\*|__|`|\]\(|^\s*[-*+]\s|^\s*>\s|^\s*\d+\.\s/); // bold, code, links, list markers, quotes
      }
    });

    it("fits the stores' length limits", () => {
      const length = [...read(locale)].length;
      expect(length).toBeGreaterThanOrEqual(STORE_MIN);
      expect(length).toBeLessThanOrEqual(EDGE_MAX);
    });

    it("is a full translation of the English text, section for section and line for line", () => {
      const en = read("en");
      const text = read(locale);
      expect(headings(text).length).toBe(headings(en).length);
      expect(bullets(text).length).toBe(bullets(en).length);
      // The headings use the same emoji, in the same order.
      expect(headings(text).map((l) => [...l][0])).toEqual(headings(en).map((l) => [...l][0]));
    });

    it("names the current version in its New-in block", () => {
      expect(read(locale)).toContain(manifest.version);
    });

    it("names Solvaris as the publisher and has no personal e-mail or local path", () => {
      const text = read(locale);
      expect(text).toContain("Solvaris");
      expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
      expect(text).not.toMatch(/[A-Za-z]:\\|\/Users\/|\/home\//);
    });

    it("keeps the short description within 132 characters", () => {
      const messages = JSON.parse(readFileSync(join(LOCALES_DIR, locale, "messages.json"), "utf8"));
      expect([...messages.extDescription.message].length).toBeLessThanOrEqual(SUMMARY_MAX);
    });
  });
});
