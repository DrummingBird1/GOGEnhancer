import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const { firefoxManifest, INCLUDE, GECKO_ID } = await import("../scripts/build-firefox.mjs");

const EXT = resolve(__dirname, "../extension");
const chrome = JSON.parse(readFileSync(resolve(EXT, "manifest.json"), "utf8"));

describe("the Firefox build", () => {
  const ff = firefoxManifest(chrome);

  it("swaps the service worker for a background page that loads the same module", () => {
    expect(chrome.background.service_worker).toBe("background/background.js");
    expect(ff.background).toEqual({ scripts: ["background/background.js"], type: "module" });
    expect(existsSync(resolve(EXT, ff.background.scripts[0]))).toBe(true);
  });

  it("carries an add-on id and says the developer receives no data", () => {
    expect(ff.browser_specific_settings.gecko.id).toBe(GECKO_ID);
    expect(ff.browser_specific_settings.gecko.data_collection_permissions).toEqual({ required: ["none"] });
    expect(parseFloat(ff.browser_specific_settings.gecko.strict_min_version)).toBeGreaterThanOrEqual(140);
  });

  it("the packaging command archives only packages of another version", async () => {
    const { isOldPackage } = await import("../scripts/package.mjs");
    expect(isOldPackage("gog-enhancer-v4.5.2-chrome.zip", "5.0.0")).toBe(true);
    expect(isOldPackage("gog-enhancer-v5.0.0-edge.zip", "5.0.0")).toBe(false);
    expect(isOldPackage("gog-enhancer-webstore.zip", "5.0.0")).toBe(false);
    expect(isOldPackage("notes-v4.5.2-chrome.zip", "5.0.0")).toBe(false);
  });

  it("leaves dist/ with one folder per browser and the checksums, shelving everything else", async () => {
    const { mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { shelveStrays, packageName } = await import("../scripts/package.mjs");
    const root = mkdtempSync(join(tmpdir(), "gog-pkg-"));
    try {
      const dist = join(root, "dist");
      for (const s of ["chrome", "edge", "firefox"]) {
        mkdirSync(join(dist, s), { recursive: true });
        writeFileSync(join(dist, s, packageName("5.0.0", s)), s);
        writeFileSync(join(dist, s, "SHA256SUMS.txt"), s);
      }
      writeFileSync(join(dist, "firefox", "notes.txt"), "x");
      mkdirSync(join(dist, "unpacked"));
      // the old flat layout, and the build steps' own zips
      for (const n of ["SHA256SUMS.txt", "gog-enhancer-webstore.zip", "gog-enhancer-v5.0.0-chrome.zip"]) writeFileSync(join(dist, n), n);
      expect(shelveStrays(root, "5.0.0", "t1").sort()).toEqual(["SHA256SUMS.txt", "firefox/notes.txt", "gog-enhancer-v5.0.0-chrome.zip", "gog-enhancer-webstore.zip", "unpacked"]);
      expect(readdirSync(dist).sort()).toEqual(["chrome", "edge", "firefox"]);
      // each browser folder keeps its package and the checksum beside it
      for (const s of ["chrome", "edge", "firefox"]) expect(readdirSync(join(dist, s)).sort()).toEqual(["SHA256SUMS.txt", `gog-enhancer-v5.0.0-${s}.zip`]);
      expect(existsSync(join(root, "archive", "5.0.0", "dist-strays", "t1", "SHA256SUMS.txt"))).toBe(true);
      const shelf = join(root, "archive", "5.0.0", "dist-strays", "t1");
      expect(existsSync(join(shelf, "firefox", "notes.txt"))).toBe(true);
      expect(existsSync(join(shelf, "unpacked"))).toBe(true);
      // never over a shelved file
      writeFileSync(join(dist, "gog-enhancer-webstore.zip"), "again");
      expect(() => shelveStrays(root, "5.0.0", "t1")).toThrow(/already exists/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("archives older packages under archive/<version>/, from dist/ or a browser folder, never overwriting, and copes with no dist/", async () => {
    const { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { archiveOldPackages } = await import("../scripts/package.mjs");
    const root = mkdtempSync(join(tmpdir(), "gog-pkg-"));
    try {
      expect(archiveOldPackages(root, "5.0.0")).toEqual([]); // a fresh clone: no dist/ yet
      mkdirSync(join(root, "dist", "edge"));
      writeFileSync(join(root, "dist", "gog-enhancer-v4.5.2-chrome.zip"), "old");
      writeFileSync(join(root, "dist", "edge", "gog-enhancer-v4.5.2-edge.zip"), "old");
      writeFileSync(join(root, "dist", "gog-enhancer-v5.0.0-chrome.zip"), "new");
      expect(archiveOldPackages(root, "5.0.0").sort()).toEqual(["4.5.2/gog-enhancer-v4.5.2-chrome.zip", "4.5.2/gog-enhancer-v4.5.2-edge.zip"]);
      expect(existsSync(join(root, "archive", "4.5.2", "gog-enhancer-v4.5.2-chrome.zip"))).toBe(true);
      expect(existsSync(join(root, "archive", "4.5.2", "gog-enhancer-v4.5.2-edge.zip"))).toBe(true);
      expect(existsSync(join(root, "dist", "gog-enhancer-v5.0.0-chrome.zip"))).toBe(true);
      writeFileSync(join(root, "dist", "gog-enhancer-v4.5.2-chrome.zip"), "again");
      expect(() => archiveOldPackages(root, "5.0.0")).toThrow(/already exists/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("changes nothing else — the same permissions, hosts, scripts and pages", () => {
    const { background: _b, browser_specific_settings: _s, ...rest } = ff; // the minimum Chrome version means nothing there
    const { background: _c, minimum_chrome_version: _m, ...chromeRest } = chrome;
    expect(rest).toEqual(chromeRest);
    // and the source manifest was not touched
    expect(chrome.browser_specific_settings).toBeUndefined();
  });

  it("does not mutate its input", () => {
    const copy = JSON.parse(JSON.stringify(chrome));
    firefoxManifest(chrome);
    expect(chrome).toEqual(copy);
  });

  it("ships the same files as scripts/build.ps1", () => {
    const ps = readFileSync(resolve(__dirname, "../scripts/build.ps1"), "utf8");
    const listed = [...ps.matchAll(/^\s+"([^"]+)",?\s*$/gm)].map((m) => m[1]);
    expect([...INCLUDE].sort()).toEqual(listed.sort());
  });
});
