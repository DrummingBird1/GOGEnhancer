import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

// The repository front page exists in every interface language; the translations must keep the
// English structure (sections, tables, bullets, links) so a change to one is easy to port.
// README.md stays at the root; the translations live in documentation/readme/.
const ROOT = resolve(__dirname, "..");
const DIR = "documentation/readme";
const read = (f) => readFileSync(resolve(ROOT, f), "utf8").replace(/\r\n/g, "\n");
const CODES = ["he", "ru", "pl", "de", "fr", "es", "zh-CN", "pt-BR"];
const en = read("README.md");
const lines = (t, re) => t.split("\n").filter((l) => re.test(l)).length;
const shape = (t) => ({
  headings: lines(t, /^#/),
  tableRows: lines(t, /^\|/),
  links: (t.match(/\]\(https?:/g) || []).length,
});

describe("README in every language", () => {
  it("links every language from every README", () => {
    for (const c of CODES) expect(en, `README.md links README.${c}.md`).toContain(`href="${DIR}/README.${c}.md"`);
    for (const f of CODES.map((c) => `${DIR}/README.${c}.md`)) {
      const t = read(f);
      expect(t, `${f} links back to README.md`).toContain(`href="../../README.md"`);
      for (const c of CODES) expect(t, `${f} links README.${c}.md`).toContain(`href="README.${c}.md"`);
    }
  });

  it("every relative link and image in a translation points at a file that exists", () => {
    for (const f of CODES.map((c) => `${DIR}/README.${c}.md`)) {
      const refs = [...read(f).matchAll(/(?:href|src)="([^"#:]+)"/g)].map((m) => m[1]);
      expect(refs.length).toBeGreaterThan(0);
      for (const r of refs) expect(existsSync(resolve(ROOT, DIR, r)), `${f} -> ${r}`).toBe(true);
    }
  });

  it.each(CODES.filter((c) => c !== "he"))("README.%s.md keeps the English structure", (code) => {
    const f = `${DIR}/README.${code}.md`;
    expect(existsSync(resolve(ROOT, f))).toBe(true);
    const t = read(f);
    expect(shape(t)).toEqual(shape(en));
    expect(t).not.toMatch(/\{\{(?!\s*product\.title)/); // no leftover template placeholders
    expect(t).toContain("DrummingBird1/GOGEnhancer");
  });
});
