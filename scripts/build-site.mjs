// Builds the extension's website into build/site/, which .github/workflows/pages.yml publishes.
//
//   node scripts/build-site.mjs            (or npm run build:site)
//
// site/ holds the hand-written pages: English at its root, Hebrew in site/he/. The build
// copies them and fills in what has a source of its own elsewhere, so nothing is kept twice:
//   - privacy.html and he/privacy.html get their policy text from docs/PRIVACY.md (the marker
//     <!-- build:privacy -->);
//   - he/changelog.html gets its entries from site/changelog.html (<!-- build:changelog -->);
//   - {{version}} becomes extension/manifest.json's version;
//   - the pictures come from store-assets/ and extension/icons/ (they are not stored in site/).
// The page addresses never change: the store listings link to privacy.html.

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const SITE = join(ROOT, "site");
export const OUT = join(ROOT, "build", "site");

/** The site's pages, in each language. */
export const PAGES = ["index.html", "guide.html", "privacy.html", "changelog.html"];
export const LANGS = ["en", "he"];

/** Screenshots the pages show, by their file names in store-assets/screenshots/<lang>/. */
export const SHOTS = ["01-verdict", "02-popup", "03-watching", "04-currency", "06-library", "09-privacy"];

/** Pictures copied into the built site: [path in the site, source in the repository]. */
export function pictures() {
  const list = [
    ["assets/favicon.png", "extension/icons/icon48.png"],
    ["assets/hero-icon.png", "store-assets/brand/logo-1024.png"],
  ];
  for (const lang of LANGS) for (const s of SHOTS) list.push([`assets/screenshots/${lang}/${s}.png`, `store-assets/screenshots/${lang}/${s}.png`]);
  return list;
}

const escapeHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** An id for a heading: "3.1 `api.frankfurter.dev` — rates" -> "3-1-api-frankfurter-dev-rates". */
export function slug(text) {
  return text
    .toLowerCase()
    .replace(/[`*]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Bold, italics, code, links and bare addresses inside one block of text. */
export function inline(text) {
  const held = [];
  const hold = (html) => `\u0000${held.push(html) - 1}\u0000`;
  let s = escapeHtml(text);
  s = s.replace(/`([^`]+)`/g, (_, code) => hold(`<code>${code}</code>`));
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => hold(`<a href="${url}">${label}</a>`));
  s = s.replace(/https?:\/\/[^\s<)]+/g, (url) => {
    const trail = url.match(/[.,;:]+$/)?.[0] ?? "";
    const bare = trail ? url.slice(0, -trail.length) : url;
    return hold(`<a href="${bare}">${bare}</a>`) + trail;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?![*\w])/g, "$1<em>$2</em>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => held[Number(i)]);
}

/**
 * The Markdown docs/PRIVACY.md is written in, as HTML: headings, paragraphs, lists, tables
 * and rules. Not a general Markdown renderer; tests/site.test.js checks it against the policy.
 */
export function renderMarkdown(md) {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const html = [];
  let i = 0;
  const isBlockStart = (l) => /^(#{1,6} |- |\|)/.test(l) || /^---+\s*$/.test(l);
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const h = line.match(/^(#{1,6}) (.*)$/);
    if (h) {
      const level = h[1].length;
      html.push(`<h${level} id="${slug(h[2])}">${inline(h[2])}</h${level}>`);
      i++;
      continue;
    }
    if (/^---+\s*$/.test(line)) {
      html.push("<hr />");
      i++;
      continue;
    }
    if (line.startsWith("|")) {
      const rows = [];
      while (i < lines.length && lines[i].startsWith("|")) rows.push(lines[i++]);
      const cells = (row) => row.replace(/^\||\|\s*$/g, "").split("|").map((c) => c.trim());
      const head = cells(rows[0]);
      const body = rows.slice(2).map(cells);
      html.push(
        `<div class="policy-table-wrap"><table class="policy-table">`,
        `<thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead>`,
        `<tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody>`,
        "</table></div>",
      );
      continue;
    }
    if (line.startsWith("- ")) {
      const items = [];
      while (i < lines.length && (lines[i].startsWith("- ") || /^ {2,}\S/.test(lines[i]))) {
        if (lines[i].startsWith("- ")) items.push(lines[i].slice(2));
        else items[items.length - 1] += " " + lines[i].trim();
        i++;
      }
      html.push(`<ul>${items.map((t) => `<li>${inline(t)}</li>`).join("")}</ul>`);
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) para.push(lines[i++]);
    // A run of "**Label:** value" lines (the policy's header) keeps its line breaks.
    const joiner = para.length > 1 && para.every((l) => l.startsWith("**")) ? "<br />\n" : " ";
    html.push(`<p>${para.map(inline).join(joiner)}</p>`);
  }
  return html.join("\n");
}

/** docs/PRIVACY.md as the HTML of the privacy page, without its title (the page has its own). */
export function privacyHtml() {
  const md = readFileSync(join(ROOT, "docs", "PRIVACY.md"), "utf8").replace(/^# .*\r?\n/, "");
  return renderMarkdown(md);
}

/** The version entries of site/changelog.html, between its <!-- entries --> markers. */
export function changelogEntries() {
  const html = readFileSync(join(SITE, "changelog.html"), "utf8");
  const m = html.match(/<!-- entries -->([\s\S]*?)<!-- \/entries -->/);
  if (!m) throw new Error("site/changelog.html has no <!-- entries --> ... <!-- /entries --> block");
  return m[1];
}

function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** Builds the site into `out` (default build/site) and returns the files written, relative to it. */
export function buildSite(out = OUT) {
  const version = JSON.parse(readFileSync(join(ROOT, "extension", "manifest.json"), "utf8")).version;
  const fill = {
    "<!-- build:privacy -->": () => privacyHtml(),
    "<!-- build:changelog -->": () => changelogEntries(),
  };
  rmSync(out, { recursive: true, force: true });
  const written = [];
  for (const file of walk(SITE)) {
    const rel = relative(SITE, file).replace(/\\/g, "/");
    const dest = join(out, rel);
    mkdirSync(dirname(dest), { recursive: true });
    if (rel.endsWith(".html")) {
      let html = readFileSync(file, "utf8");
      for (const [marker, make] of Object.entries(fill)) if (html.includes(marker)) html = html.replace(marker, make);
      writeFileSync(dest, html.replaceAll("{{version}}", version));
    } else cpSync(file, dest);
    written.push(rel);
  }
  for (const [to, from] of pictures()) {
    const src = join(ROOT, from);
    if (!existsSync(src)) throw new Error(`${from} is missing (needed for ${to})`);
    mkdirSync(dirname(join(out, to)), { recursive: true });
    cpSync(src, join(out, to));
    written.push(to);
  }
  return written.sort();
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = buildSite();
  console.log(`Built ${files.length} files into ${relative(ROOT, OUT).replace(/\\/g, "/")}/`);
}
