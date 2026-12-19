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
    const dir = join(ROOT, "store-assets", "screenshots", loc);
    const have = existsSync(dir) ? readdirSync(dir) : [];
    expect([...SHOTS, ...PROMOS].filter((n) => !have.includes(`${n}.png`))).toEqual([]);
  });

  it("keeps only the current release banner", () => {
    const banners = readdirSync(join(ROOT, "store-assets", "release-images")).filter((n) => n.endsWith(".png"));
    expect(banners).toEqual([`v${version}.png`]);
  });

  // dist/ is local only (git-ignored), so these check a packed checkout and pass on a fresh one.
  it("keeps dist/ to the upload packages: one folder per browser, each with its checksum", () => {
    const dist = join(ROOT, "dist");
    if (!existsSync(dist)) return;
    expect(readdirSync(dist).filter((n) => !["chrome", "edge", "firefox"].includes(n))).toEqual([]);
    for (const b of ["chrome", "edge", "firefox"]) {
      if (!existsSync(join(dist, b))) continue;
      expect(readdirSync(join(dist, b)).filter((n) => n !== "SHA256SUMS.txt"), `dist/${b}`).toEqual([`gog-enhancer-v${version}-${b}.zip`]);
    }
  });

  it("keeps the archive out of git", () => {
    expect(readFileSync(join(ROOT, ".gitignore"), "utf8")).toMatch(/^archive\/$/m);
  });
});
