# Chrome Web Store — Listing Copy

This file contains every piece of text you'll be asked to paste into the
Chrome Web Store Developer Dashboard when submitting **GOG Enhancer**.
Copy each block as-is.

---

## Single-purpose statement

> GOG Enhancer's single purpose is to enhance the user experience on the GOG.com storefront — by adding currency conversion, price history and deal analysis, personal tagging and library tools, notifications about that store's prices, Hebrew translation, and small visual improvements to that one site.

(One sentence. Chrome Web Store reviewers care about this matching what the
extension actually does. Don't add features outside of this scope without
updating this statement first.)

---

## Category

**Shopping** (primary). Secondary if the form allows: *Productivity*.

---

## Short description (under 132 chars)

The short description is the manifest's `description`, which comes from `extension/_locales/<lang>/messages.json` (`extDescription`), so each store language gets its own automatically. `tests/store-listings.test.js` keeps every one within 132 characters.

---

## Detailed description

Every store language has one plain-text file in [`listings/`](./listings/), named by its `_locales` code: `en.txt`, `he.txt`, `de.txt`, `es.txt`, `fr.txt`, `pl.txt`, `pt_BR.txt`, `ru.txt`, `zh_CN.txt`. Paste a file as it is: it has no Markdown, so the Chrome Web Store, Edge Add-ons and addons.mozilla.org all show it the same way. The English text is the dashboard default ("all languages"); each other file goes under its own language. `tests/store-listings.test.js` fails when a language has no file, a link is missing, Markdown appears, or a text is over Edge's 10,000-character limit.

Each description ends with the same links: the extension's page on the Solvaris site, the Solvaris site, the privacy policy, support (GitHub issues), the source code, and Ko-fi, Buy Me a Coffee and Patreon.

### Store form fields

| Field | Chrome Web Store | Edge Add-ons | addons.mozilla.org |
|---|---|---|---|
| Website / homepage | Homepage URL: https://drummingbird1.github.io/GOGEnhancer/ (the extension's own site; where a form takes a URL per language, Hebrew: https://drummingbird1.github.io/GOGEnhancer/he/) | Website: same | Homepage: same |
| Support | Support URL: https://github.com/DrummingBird1/GOGEnhancer/issues | Support contact: same | Support site: same |
| Privacy policy | Privacy policy URL: https://drummingbird1.github.io/GOGEnhancer/privacy.html | Privacy policy URL: same | Privacy policy: paste the text of `docs/PRIVACY.md`, or link the same URL in the description |
| Publisher | Solvaris | Solvaris | Solvaris |

---

## Permission justifications

The Chrome Web Store form asks for a justification per permission. Use these
exact answers:

### `storage`
> Used to save user preferences (which features are enabled, target currency, VAT rate) in chrome.storage.sync, and personal data (tags, notes, price history) in chrome.storage.local. Nothing is transmitted off-device.

### `alarms`
> Used to schedule periodic background refreshes: exchange rates every 12 hours from frankfurter.dev, the public GOG mods catalog every 24 hours, the wishlist sale-count badge every 6 hours, a once-daily local check for refund windows and price alerts, a weekly digest, the release of held-back notifications, and the optional folder auto-sync (notifications only if the user opted in).

### `notifications`
> Used exclusively for optional, opt-in alerts the user controls from Advanced Options: a system notification when a manually-marked refund window has 1–2 days remaining, and a system notification when the count of wishlist items on sale jumps. All notifications use the local chrome.notifications API — nothing is transmitted off-device. The toggle is OFF by default; nothing fires until the user enables it.

### Host permission: `https://www.gog.com/*`
> Required to run the content script that adds currency conversion, badges, tags UI, and Hebrew translations on GOG.com pages, and to fetch the public /en/mods catalog page in the background. This extension is single-purpose for GOG.com and does not interact with other domains in the user's browser.

### No host permission for exchange rates (`api.frankfurter.dev`)
> Exchange rates are fetched from the Frankfurter public API, which allows cross-origin reads, so the extension declares no host permission for it (version 4.5.1 removed the old one). No user data is sent — only a public GET request for rates.

### No permission for folder sync or the address-bar keyword
> The optional folder sync uses the browser's own folder picker (File System Access API): the user grants one folder at a time, from a click, and the extension only touches the sync file (and, if the user enables dated backups, backup files) in it. The background auto-sync only runs while the browser still remembers that grant and cannot prompt. The address-bar keyword ("gog") is declared in the manifest and needs no permission. Neither makes a network request.

### No permission for GOG's own APIs (`api.gog.com`, `catalog.gog.com`)
> Two optional features ask GOG's own public APIs — the same endpoints gog.com's pages call — for data about the page the user is already viewing: which games a pack contains (api.gog.com, only the numeric product id is sent) and the next page of a catalog list (catalog.gog.com, only when the user turns on endless scrolling, which is off by default). They are requested from the gog.com page under its own cross-origin rules, with no cookies and no referrer, so they need no host permission. Every request is listed for the user under Advanced Options → Privacy & transparency.

### Optional host permission: `https://*/*` (`optional_host_permissions`)
> Never granted at install and never used unless the user turns on the optional "send notifications to my own webhook" setting and types an https address. At that moment the extension requests access to that single origin through the browser's own permission prompt, and only the notification's title and text are POSTed to it (no cookies, no referrer, no library data). The address is stored locally and excluded from every export and sync. If the user never sets a webhook, no network request is ever made under this permission. A broad optional pattern is required because the address is chosen by the user and cannot be known in advance.

### No host permission for the price comparison (`www.cheapshark.com`)
> The optional cross-store price comparison asks CheapShark's public deals API, which allows cross-origin reads, so the extension declares no host permission for it (version 4.5.1 removed the old one, and the unused `activeTab` permission). Only the game's title is sent, as a public GET request; no user data, cookies or account information. Toggle off in Advanced Options.

---

## Privacy practices certification

The form will ask several yes/no questions. Correct answers for this
extension:

- "Does this item collect or use any of the following user data?" — Answer:
  - **Personally identifiable information:** No
  - **Health information:** No
  - **Financial and payment information:** No
  - **Authentication information:** No
  - **Personal communications:** No
  - **Location:** No
  - **Web history:** No
  - **User activity:** No
  - **Website content:** No (we read public game-page text on the user's behalf, but we don't collect or transmit it)

  - Note for the "Website content" / "User activity" answers: the extension reads which games gog.com displays as owned and facts shown on pages the user opens, and keeps them **only on the device**. The one path by which text derived from that could leave the device is the optional user-entered webhook (notification title and text only, to an address the user chose and approved in a browser prompt). That is a user-directed transfer, not collection by the developer — if the dashboard form asks about it, describe it as such and link the privacy policy (section 3.7).

- "I do not sell or transfer user data to third parties..." — **Yes, I certify**
- "I do not use or transfer user data for purposes that are unrelated..." — **Yes, I certify**
- "I do not use or transfer user data to determine creditworthiness..." — **Yes, I certify**

---

## Screenshots — what to capture

Required: at least **one** screenshot at 1280×800 or 640×400. Recommended: 4–5.

Ten screenshots per language are in `store-assets/screenshots/en/` and `store-assets/screenshots/he/`
(`01-verdict` … `10-whats-new`, 1280×800, in the order to upload them); upload the set that matches each listing language.
They are generated by `node tests/e2e/store-screenshots.mjs` from real gog.com pages with **demo data** in the
extension's own panels — no personal account, wishlist or library appears in them.
Re-run it after a UI change and re-upload the files in the dashboard. They show the look a new install
starts with. The Chrome Web Store takes five at most: `01-verdict`, `02-popup`, `03-watching`, `04-currency`
and `09-privacy` are the suggested ones.

### Promo tile (optional but strongly recommended)

- **Every store language has its own full set** in `store-assets/screenshots/<locale>/` (`en`, `he`, `de`, `es`, `fr`, `pl`, `pt_BR`, `ru`, `zh_CN`, the folders of `extension/_locales`): the ten screenshots from `node tests/e2e/store-screenshots.mjs`, and **`promo-small-440x280.png`** and **`promo-marquee-1400x560.png`** drawn by `store-assets/brand/promo.py`. Each listing uploads its own language's pictures, never another's. The store logo is `store-assets/logo-128x128.png`. Re-run `uv run --with pillow python store-assets/brand/promo.py` after any design change, and re-shoot a changed screen in every language.
- **Older versions** (packages, release banners, pictures) move to `archive/<version>/` in the project root, which git ignores; `dist/` (the upload packages, one folder per browser) and `store-assets/` keep only the current version.

---

## Pre-submission checklist

Before clicking "Submit for review", verify:

- [ ] Privacy policy is live at https://drummingbird1.github.io/GOGEnhancer/privacy.html (GitHub Pages). Paste that URL into the Privacy section of the dashboard.
- [ ] All permission justifications above are pasted into the form (including `notifications` and, from v4.0.0, the **optional** host permission `https://*/*` — expect a longer review and be ready to explain that it is only ever requested at runtime for a user-typed webhook address).
- [ ] At least one 1280×800 screenshot is uploaded. Reshoot popup + advanced-settings if your earlier captures predate v2.1's refund-timer toggle and theme picker.
- [ ] The Single-purpose statement above is pasted in the Distribution tab.
- [ ] Each language's description in `listings/` matches what you actually shipped (don't promise features not in the build), and its "New in" block names this version.
- [ ] The Homepage, Support and Privacy policy fields hold the URLs in the Store form fields table above.
- [ ] You have tested the extension in real Chrome on at least: GOG homepage, game page, wishlist, options page, tag dashboard, onboarding wizard.
- [ ] You have visited /account/wishlist at least once after install so the badge has data to show.
- [ ] This is an update to a live listing: 4.5.1 **removes** two permissions (`activeTab`, the CheapShark host), so users see no new prompt; any later change that adds a permission or host re-prompts every user.

Reviews for permission expansions typically take 5–10 business days instead of the usual 1–2; an update that only removes permissions is usually quick.
