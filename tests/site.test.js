// The website (site/, built by scripts/build-site.mjs, published by .github/workflows/pages.yml):
// both languages have every page, every link inside the site resolves, the privacy page says
// exactly what docs/PRIVACY.md says, the changelog matches the extension's own, and no page
// makes a request of its own.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { buildSite, changelogEntries, inline, LANGS, PAGES, privacyHtml, renderMarkdown, ROOT, SITE } from "../scripts/build-site.mjs";

let OUT;
let files;
const page = (rel) => readFileSync(join(OUT, rel), "utf8");
const pathOf = (lang, name) => (lang === "en" ? name : `${lang}/${name}`);
const htmlFiles = () => files.filter((f) => f.endsWith(".html"));

beforeAll(() => {
  OUT = mkdtempSync(join(tmpdir(), "gog-site-"));
  files = buildSite(OUT);
});
afterAll(() => rmSync(OUT, { recursive: true, force: true }));

describe("the built site", () => {
  it.each(LANGS.flatMap((l) => PAGES.map((p) => [l, p])))("has %s %s", (lang, name) => {
    expect(files).toContain(pathOf(lang, name));
  });

  it("marks each language and its direction, and links each page to its other-language twin", () => {
    for (const lang of LANGS) {
      for (const name of PAGES) {
        const html = page(pathOf(lang, name));
        expect(html).toMatch(new RegExp(`<html lang="${lang}"${lang === "he" ? ' dir="rtl"' : ""}>`));
        const other = lang === "en" ? `he/${name}` : `../${name}`;
        expect(html, `${lang}/${name} switches language`).toContain(`class="nav-lang" href="${other}"`);
      }
    }
  });

  it("leaves no build marker or placeholder behind", () => {
    for (const f of htmlFiles()) expect(page(f), f).not.toMatch(/<!-- build:|\{\{/);
  });

  it("shows the manifest's version", () => {
    const { version } = JSON.parse(readFileSync(join(ROOT, "extension", "manifest.json"), "utf8"));
    for (const lang of LANGS) expect(page(pathOf(lang, "index.html"))).toContain(`v${version}`);
  });

  it("resolves every link and picture inside the site, anchors included", () => {
    const broken = [];
    for (const f of htmlFiles()) {
      const html = page(f);
      for (const [, url] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
        if (/^(https?:|mailto:)/.test(url)) continue;
        const [path, hash] = url.split("#");
        const target = path ? join(dirname(join(OUT, f)), path) : join(OUT, f);
        if (!existsSync(target) || !statSync(target).isFile()) {
          broken.push(`${f} -> ${url}`);
          continue;
        }
        if (hash && !readFileSync(target, "utf8").includes(`id="${hash}"`)) broken.push(`${f} -> ${url} (no #${hash})`);
      }
    }
    expect(broken).toEqual([]);
  });

  it("links every live store, the Solvaris page and the three donation pages from both home pages", () => {
    for (const lang of LANGS) {
      const html = page(pathOf(lang, "index.html"));
      for (const url of [
        "https://chromewebstore.google.com/detail/gog-enhancer/jdankolobgfapkmceohblhhnjcdidmfm",
        "https://solvaris-website.pages.dev/projects/gog-enhancer/",
        "https://ko-fi.com/solvaris1",
        "https://buymeacoffee.com/solvaris",
        "https://www.patreon.com/c/Solvaris",
      ])
        expect(html, `${lang} index links ${url}`).toContain(`href="${url}"`);
    }
  });

  it("makes no request of its own: no outside scripts, styles, fonts, frames or pictures, and no fetch", () => {
    const remote = (url) => /^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(url.trim());
    for (const f of files.filter((x) => /\.(html|css)$/.test(x))) {
      const text = page(f);
      // Inline styles and site.css alike: no imported sheet and no outside url().
      expect(text, f).not.toMatch(/@import|url\(\s*["']?(?:[a-z][a-z0-9+.-]*:)?\/\//i);
      if (!f.endsWith(".html")) continue;
      // Parsed as a browser would, so no spelling of a tag slips past a pattern.
      const doc = new DOMParser().parseFromString(text, "text/html");
      for (const s of doc.querySelectorAll("script")) {
        expect(s.hasAttribute("src"), `${f}: <script src>`).toBe(false);
        expect(s.textContent, f).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|\bimport\s*\(/);
      }
      for (const el of doc.querySelectorAll("link, img, iframe, frame, embed, object, source, track, video, audio, image, use")) {
        for (const attr of ["src", "href", "srcset", "data", "poster", "xlink:href"]) {
          const value = el.getAttribute(attr);
          if (value) expect(remote(value), `${f}: <${el.tagName.toLowerCase()} ${attr}="${value}">`).toBe(false);
        }
      }
    }
  });

  it("takes its pictures from store-assets and the extension, not from copies in site/", () => {
    const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
    const images = walk(SITE).filter((f) => /\.(png|jpe?g|gif|webp|svg|ico)$/i.test(f)).map((f) => relative(ROOT, f));
    expect(images).toEqual([]);
    for (const lang of LANGS) expect(files.some((f) => f.startsWith(`assets/screenshots/${lang}/`))).toBe(true);
  });
});

describe("the privacy page", () => {
  it("is docs/PRIVACY.md, in both languages, and the address the stores link to stays privacy.html", () => {
    const body = privacyHtml();
    expect(page("privacy.html")).toContain(body);
    expect(page("he/privacy.html")).toContain(body);
    expect(page("he/privacy.html")).toMatch(/<article[^>]*lang="en" dir="ltr">/);
  });

  it("names every network destination of the policy", () => {
    for (const host of ["api.frankfurter.dev", "www.gog.com", "www.cheapshark.com", "api.gog.com", "catalog.gog.com"]) {
      expect(page("privacy.html")).toContain(host);
    }
  });

  it("keeps every heading of the policy as a section with its own id", () => {
    const md = readFileSync(join(ROOT, "docs", "PRIVACY.md"), "utf8");
    const headings = [...md.matchAll(/^#{2,3} .+$/gm)].length;
    expect([...page("privacy.html").matchAll(/<h[23] id="[a-z0-9-]+">/g)].length).toBe(headings);
  });
});

describe("the Markdown renderer", () => {
  it("escapes HTML and keeps code verbatim", () => {
    expect(inline("`<game title>` & **bold** *it*")).toBe("<code>&lt;game title&gt;</code> &amp; <strong>bold</strong> <em>it</em>");
    expect(inline("`https://*/*` stays")).toBe("<code>https://*/*</code> stays");
  });

  it("links bare addresses without their trailing full stop", () => {
    expect(inline("See https://frankfurter.dev/.")).toBe('See <a href="https://frankfurter.dev/">https://frankfurter.dev/</a>.');
  });

  it("renders lists with continuation lines, tables and rules", () => {
    const html = renderMarkdown("- one\n  more\n- two\n\n| A | B |\n|---|---|\n| `x` | y |\n\n---\n");
    expect(html).toContain("<ul><li>one more</li><li>two</li></ul>");
    expect(html).toContain("<th>A</th><th>B</th>");
    expect(html).toContain("<td><code>x</code></td><td>y</td>");
    expect(html).toContain("<hr />");
  });
});

describe("the changelog", () => {
  const versionsJs = () => [...readFileSync(join(ROOT, "extension", "lib", "changelog.js"), "utf8").matchAll(/^ {4}"(\d+\.\d+\.\d+)": \[/gm)].map((m) => m[1]);
  const versionsHtml = (html) => [...html.matchAll(/class="cl-version">v(\d+\.\d+\.\d+)</g)].map((m) => m[1]);

  it("has a website entry for every version the extension's own changelog has", () => {
    const site = versionsHtml(changelogEntries());
    expect(versionsJs().filter((v) => !site.includes(v))).toEqual([]);
  });

  it("is the same list of entries in both languages", () => {
    expect(page("he/changelog.html")).toContain(changelogEntries());
    expect(versionsHtml(page("he/changelog.html"))).toEqual(versionsHtml(page("changelog.html")));
  });
});
