// @ts-check
/**
 * GOG+ onboarding wizard logic.
 *
 * Steps:
 *   1 — pick a currency (and, if asked for, a tax estimate)
 *   2 — notifications, off unless ticked
 *   3 — done
 *
 * Closing the page halfway is safe: the built-in defaults convert nothing, add
 * no tax and send no notification.
 */

/** The wizard's controls are looked up by id / selector and used as inputs, buttons, … — typed loosely. */
/** @type {(id: string) => any} */
const $ = (id) => document.getElementById(id);
/** @type {(selector: string) => NodeListOf<HTMLElement>} */
const $$ = (selector) => document.querySelectorAll(selector);

/** Tax only: the currency is the one picked in the cards. */
const PRESETS = {
  il: { vatPercent: 18, vatLabel: "כולל מע״מ" },
  eu: { vatPercent: 20, vatLabel: "incl. VAT" },
  uk: { vatPercent: 20, vatLabel: "incl. VAT" },
  pl: { vatPercent: 23, vatLabel: "z VAT" },
  us: { vatPercent: 0, vatLabel: "" },
  none: { vatPercent: 0, vatLabel: "" },
};

const state = {
  currentStep: 1,
  selectedCurrency: null,
  selectedPreset: null,
};

function showStep(n) {
  $$(".step").forEach((el) => {
    el.classList.toggle("active", parseInt(el.dataset.step, 10) === n);
  });
  $$(".step-dot").forEach((dot) => {
    const i = parseInt(dot.dataset.step, 10);
    dot.classList.toggle("active", i === n);
    dot.classList.toggle("done", i < n);
  });
  state.currentStep = n;
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* ---- step 1: currency ---- */

$$(".currency-card").forEach((btn) => {
  btn.addEventListener("click", () => {
    $$(".currency-card").forEach((b) =>
      b.classList.remove("selected")
    );
    btn.classList.add("selected");
    state.selectedCurrency = btn.dataset.cur;
    $("next1").disabled = false;
  });
});

// Every other currency the extension converts, named in the page's language by the browser.
(async () => {
  const sel = $("moreCurrency");
  const C = window.GOG_PLUS_CURRENCIES;
  const { uiLanguage } = await window.GOGPlusStorage.get({ uiLanguage: "en" });
  const withCard = new Set(["USD", "ILS", "EUR", "GBP", "PLN", "RUB"]);
  for (const c of C.TABLE) {
    if (withCard.has(c.code)) continue;
    const opt = document.createElement("option");
    opt.value = c.code;
    opt.textContent = C.label(c.code, uiLanguage);
    sel.appendChild(opt);
  }
  sel.addEventListener("change", () => {
    if (!sel.value) return;
    $$(".currency-card").forEach((b) => b.classList.remove("selected"));
    state.selectedCurrency = sel.value;
    $("next1").disabled = false;
  });
  $$(".currency-card").forEach((b) => b.addEventListener("click", () => { sel.value = ""; }));
})();

$$(".region-card").forEach((btn) => {
  btn.addEventListener("click", () => {
    $$(".region-card").forEach((b) => b.classList.toggle("selected", b === btn));
    state.selectedPreset = btn.dataset.preset;
  });
});

$("next1").addEventListener("click", async () => {
  // No region picked means no tax, also for someone running the wizard again.
  const tax = PRESETS[state.selectedPreset] || PRESETS.none;
  await window.GOGPlusStorage.set({
    targetCurrency: state.selectedCurrency,
    currencyConverter: state.selectedCurrency !== "none",
    ...tax,
    taxEstimator: tax.vatPercent > 0,
    regionPreset: "custom",
  });
  showStep(2);
});

/* ---- step 2: notifications ---- */

// Wishlist drops are notifications too: ticking them turns notifications on.
$("f-wishlistDrops").addEventListener("change", () => {
  if ($("f-wishlistDrops").checked) $("f-notify").checked = true;
});
$("f-notify").addEventListener("change", () => {
  if (!$("f-notify").checked) $("f-wishlistDrops").checked = false;
});

$("finish").addEventListener("click", async () => {
  await window.GOGPlusStorage.set({
    desktopNotifications: $("f-notify").checked,
    wishlistPriceAlerts: $("f-wishlistDrops").checked,
    enabled: true,
    onboardingComplete: true,
  });
  showStep(3);
});

$("openSettings").addEventListener("click", () => chrome.runtime.openOptionsPage());

/* ---- back buttons ---- */

$$('[data-action="back"]').forEach((btn) => {
  btn.addEventListener("click", () => {
    if (state.currentStep > 1) showStep(state.currentStep - 1);
  });
});

// Init
window.GOGPlusStorage.get({ uiLanguage: "en" }).then((s) => {
  window.GOGPlusI18n.apply(s.uiLanguage);
});
$("onboardingVersion").textContent = `v${chrome.runtime.getManifest().version}`;
showStep(1);

$("closeBtn").addEventListener("click", () => {
  window.close();
});
