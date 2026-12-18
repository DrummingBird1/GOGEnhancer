# Store descriptions by language

One plain-text file per store language, named by its `extension/_locales` code. Paste a file as it is into the Chrome Web Store, Edge Add-ons or addons.mozilla.org listing for that language: it has no Markdown, only lines, `•` bullets and emoji headings. The English file is the dashboard default.

- [English](en.txt)
- [עברית](he.txt)
- [Русский](ru.txt)
- [Polski](pl.txt)
- [Deutsch](de.txt)
- [Français](fr.txt)
- [Español](es.txt)
- [中文（简体）](zh_CN.txt)
- [Português (Brasil)](pt_BR.txt)

The translations were not reviewed by a native speaker: read them before publishing. The short description comes from each language's `extDescription` in `messages.json`. Which URL goes in each store form field, and the permission justifications, are in `../STORE_LISTING.md`. `tests/store-listings.test.js` checks that every language has a file with every link and no Markdown.
