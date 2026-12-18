import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";

// Every store language has its own full set of pictures, and only the current
// version sits in the release and package folders (older ones live in archive/).
const ROOT = resolve(__dirname, "..");
const LOCALES = readdirSync(join(ROOT, "extension", "_locales"));
const SHOTS = ["01-verdict", "02-popup", "03-watching", "04-currency", "05-compare", "06-library", "07-library-stats", "08-exchange-rates", "09-privacy", "10-whats-new"];
const PROMOS = ["promo-small-440x280", "promo-marquee-1400x560"];
const { version } = JSON.parse(readFileSync(join(ROOT, "extension", "manifest.json"), "utf8"));

describe("store pictures", () => {
  it.each(LOCALES)("%s has its full set: ten screenshots, the tile and the banner", (loc) => {
    const dir = join(ROOT, "store", "screenshots", loc);
    const have = existsSync(dir) ? readdirSync(dir) : [];
    expect([...SHOTS, ...PROMOS].filter((n) => !have.includes(`${n}.png`))).toEqual([]);
  });

  it("keeps only the current release banner", () => {
    const banners = readdirSync(join(ROOT, "store", "release-images")).filter((n) => n.endsWith(".png"));
    expect(banners).toEqual([`v${version}.png`]);
  });

  it("has no package of another version in dist/", () => {
    const dist = join(ROOT, "dist");
    if (!existsSync(dist)) return;
    const old = readdirSync(dist).filter((n) => /^gog-enhancer-v\d/.test(n) && !n.startsWith(`gog-enhancer-v${version}-`));
    expect(old).toEqual([]);
  });

  it("keeps the archive out of git", () => {
    expect(readFileSync(join(ROOT, ".gitignore"), "utf8")).toMatch(/^archive\/$/m);
  });
});
