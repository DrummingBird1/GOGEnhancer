import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// The page opened in a new tab after every update (background.js).
const html = readFileSync(resolve(__dirname, "../extension/tour/whatsnew.html"), "utf8");
const body = html.match(/<body[^>]*>([\s\S]*)<\/body>/)[1].replace(/<script[\s\S]*?<\/script>/g, "");

await import("../extension/lib/changelog.js");

async function open(search, version = "4.5.1") {
  vi.resetModules();
  document.body.innerHTML = body;
  window.history.replaceState({}, "", `/tour/whatsnew.html${search}`);
  window.close = vi.fn();
  chrome.runtime.getManifest = () => ({ version });
  await import("../extension/tour/whatsnew.js");
  document.dispatchEvent(new Event("DOMContentLoaded"));
  await vi.waitFor(() => expect(document.querySelectorAll("#wnBody li").length).toBeGreaterThan(0));
}

describe("the what's-new tab", () => {
  beforeEach(() => {
    delete window.GOGPlusStorage;
    window.GOGPlusStorage = { get: async () => ({ uiLanguage: "en" }) };
  });

  it("lists the changes of the new version for someone coming from 4.0.0", async () => {
    await open("?from=4.0.0");
    expect(document.getElementById("wnIntro").textContent).toContain("4.0.0");
    expect(document.getElementById("wnIntro").textContent).toContain("4.5.1");
    const items = [...document.querySelectorAll("#wnBody li")].map((l) => l.textContent);
    expect(items.some((t) => t.includes("24 currencies"))).toBe(true);
    expect(items.some((t) => t.includes("Frankfurter"))).toBe(true);
  });

  it("puts the newest version first", async () => {
    await open("?from=4.0.0", "5.0.0");
    const heads = [...document.querySelectorAll("#wnBody h2")].map((h) => h.textContent);
    expect(heads.length).toBeGreaterThan(1);
    expect(heads[0]).toBe("v5.0.0");
  });

  it("still shows the current version when it does not know the previous one", async () => {
    await open("");
    expect(document.getElementById("wnPill").textContent).toBe("GOG Enhancer 4.5.1");
    expect(document.querySelectorAll("#wnBody li").length).toBeGreaterThan(3);
  });

  it("names the version and groups its lines into new, changed and fixed", async () => {
    await open("?from=4.5.2", "5.0.0");
    expect(document.getElementById("wnName").textContent).toBe("5.0.0 “Watchtower”");
    const kinds = [...document.querySelectorAll("#wnBody .wn-kind")].map((h) => h.textContent);
    expect(kinds).toEqual(["New", "Changed", "Fixed"]);
    // One version: no heading level is skipped under the page's h1.
    expect([...document.querySelectorAll("#wnBody .wn-kind")].every((h) => h.tagName === "H2")).toBe(true);
    const api = window.GOGPlusChangelog;
    expect(api.KINDS["5.0.0"]).toHaveLength(api.CHANGELOG["5.0.0"].length);
    expect(document.querySelectorAll("#wnBody li")).toHaveLength(api.CHANGELOG["5.0.0"].length);
    expect(document.getElementById("wnTour").hidden).toBe(true);
  });

  it("offers the version 4 tour when asked to", async () => {
    await open("?from=3.0.0&tour=1", "5.0.0");
    expect(document.getElementById("wnTour").hidden).toBe(false);
  });

  it("links to the Solvaris site and the three donation pages", async () => {
    await open("?from=4.5.2", "5.0.0");
    const hrefs = [...document.querySelectorAll("#wnSupport a")].map((a) => a.href);
    for (const want of ["https://ko-fi.com/idanlights", "https://buymeacoffee.com/solvaris", "https://www.patreon.com/c/Solvaris", "https://solvaris-website.pages.dev/projects/gog-enhancer/"]) {
      expect(hrefs).toContain(want);
    }
  });

  it("closes on Got it and links to the full changelog without any script injection", async () => {
    await open("?from=4.0.0");
    document.getElementById("wnClose").click();
    expect(window.close).toHaveBeenCalled();
    for (const a of document.querySelectorAll("a")) expect(a.rel).toContain("noopener");
  });
});
