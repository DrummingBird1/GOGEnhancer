/**
 * GOG+ tag dashboard: keyboard shortcuts, and a dialog that lists them ("?").
 * A key typed into a box, a list or an editable field is never taken.
 */
// @ts-check

(() => {
  "use strict";

  const { $ } = window.GOGPlusTagsConstants;

  /** @param {EventTarget | null} t */
  const typing = (t) => {
    const e = /** @type {any} */ (t);
    return !!e && (e.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName || ""));
  };

  /** The search box of the view on screen. */
  const searchBox = () => ($("watchingView")?.hidden === false ? $("watchSearch") : $("search"));

  /** @type {Record<string, () => void>} */
  const KEYS = {
    "/": () => searchBox()?.focus(),
    "1": () => $("tabLibrary")?.click(),
    "2": () => $("tabWatching")?.click(),
    c: () => $("densityToggle")?.click(),
    "?": () => open(),
  };
  /** The same keys by their place on the keyboard, so a Hebrew or Russian layout (or Caps Lock) works too. */
  const CODES = { Slash: "/", Digit1: "1", Digit2: "2", KeyC: "c" };

  /** @param {KeyboardEvent} e @returns {string} */
  const keyOf = (e) => {
    if (e.key === "?" || (e.shiftKey && e.code === "Slash")) return "?";
    if (e.shiftKey) return "";
    return KEYS[e.key] ? e.key : CODES[/** @type {keyof typeof CODES} */ (e.code)] || "";
  };

  /** A menu, popover or dialog of the page has the focus: its keys are its own. @param {EventTarget | null} t */
  const inPopup = (t) => {
    const e = /** @type {any} */ (t);
    return !!e?.closest?.('[role="dialog"], [role="menu"], [role="listbox"], dialog');
  };

  function open() {
    const d = /** @type {HTMLDialogElement | null} */ ($("shortcutsDialog"));
    if (!d || d.open) return;
    if (typeof d.showModal === "function") d.showModal();
    else d.setAttribute("open", "");
    $("shortcutsClose")?.focus();
  }

  function close() {
    const d = /** @type {HTMLDialogElement | null} */ ($("shortcutsDialog"));
    if (!d) return;
    if (typeof d.close === "function") d.close();
    else d.removeAttribute("open");
    $("shortcutsOpen")?.focus();
  }

  /** @param {KeyboardEvent} e */
  function onKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || typing(e.target) || inPopup(e.target)) return;
    if ($("shortcutsDialog")?.open) return;
    const fn = KEYS[keyOf(e)];
    if (!fn) return;
    e.preventDefault();
    fn();
  }

  function bind() {
    document.addEventListener("keydown", onKey);
    $("shortcutsOpen")?.addEventListener("click", open);
    $("shortcutsClose")?.addEventListener("click", close);
  }

  window.GOGPlusTagsShortcuts = { bind, onKey };
})();
