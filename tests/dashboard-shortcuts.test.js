import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

await import("../extension/tags/state.js");

// The dashboard's keyboard shortcuts, on the page's own markup.
const $ = (id) => document.getElementById(id);
const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(readFileSync(resolve(__dirname, "../extension/tags/tags.html"), "utf8"))[1].replace(/<script[\s\S]*?<\/script>/gi, "");
const press = (key, target = document.body, extra = {}) => {
  const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...extra });
  target.dispatchEvent(e);
  return e;
};

beforeEach(async () => {
  vi.resetModules();
  document.body.innerHTML = body;
  await import("../extension/tags/features/shortcuts.js");
  window.GOGPlusTagsShortcuts.bind();
});

describe("dashboard shortcuts", () => {
  it("moves between views, searches and toggles the density", () => {
    const tabs = [vi.fn(), vi.fn(), vi.fn()];
    $("tabLibrary").addEventListener("click", tabs[0]);
    $("tabWatching").addEventListener("click", tabs[1]);
    $("densityToggle").addEventListener("click", tabs[2]);
    expect(press("2").defaultPrevented).toBe(true);
    press("1");
    press("c");
    expect(tabs.map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
    press("/");
    expect(document.activeElement).toBe($("search"));
    $("watchingView").hidden = false;
    press("/");
    expect(document.activeElement).toBe($("watchSearch"));
  });

  it("never takes a key typed into a box, or one with a modifier", () => {
    const f = vi.fn();
    $("densityToggle").addEventListener("click", f);
    expect(press("c", $("search")).defaultPrevented).toBe(false);
    expect(press("c", document.body, { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });

  it("works on any keyboard layout, and leaves a menu or popover its own keys", () => {
    const f = vi.fn();
    $("densityToggle").addEventListener("click", f);
    press("ב", document.body, { code: "KeyC" }); // Hebrew layout
    press("C", document.body, { code: "KeyC" }); // Caps Lock
    expect(f).toHaveBeenCalledTimes(2);
    const pop = document.createElement("div");
    pop.setAttribute("role", "dialog");
    const swatch = document.createElement("button");
    pop.appendChild(swatch);
    document.body.appendChild(pop);
    expect(press("c", swatch, { code: "KeyC" }).defaultPrevented).toBe(false);
    expect(press("2", swatch).defaultPrevented).toBe(false);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("lists the shortcuts in a dialog that closes again", () => {
    press("?");
    expect($("shortcutsDialog").open).toBe(true);
    expect($("shortcutsDialog").textContent).toContain("Show the games you watch");
    $("shortcutsClose").click();
    expect($("shortcutsDialog").open).toBe(false);
  });
});
