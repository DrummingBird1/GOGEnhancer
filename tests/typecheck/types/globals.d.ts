// Ambient type declarations for the globals each extension/lib/*.js module
// attaches to `window` (content scripts, popup/options/tags pages) and
// `self` (service worker). Used by `npm run typecheck` (tsc --noEmit) to
// typecheck lib/ against real call sites.
//
// Lives in tests/typecheck/ (not inside extension/) so scripts/build.ps1's wholesale
// `lib` folder copy never sweeps this dev-only file into the shipped zip —
// same reasoning as tests/, tsconfig.json, and package.json staying out.
//
// Kept intentionally loose (mostly `any`/`Record<string, any>`) rather than
// exhaustively modeling every shape — the goal is catching typos and
// misused APIs across module boundaries, not full type safety.

// Ideally this would import the real `Settings` typedef from defaults.js
// (see its own JSDoc — it's the actual single source of truth), but that
// typedef lives inside an IIFE closure and defaults.js deliberately isn't a
// real ES module (it's loaded via a plain <script> tag / manifest.json
// content_scripts entry, same as every other lib file) — TS can't resolve a
// cross-file type import through that boundary without restructuring the
// load model, which isn't worth doing just for this. Kept loose here.
interface GogPlusSettings {
  [key: string]: any;
}

interface GogPlusStorageApi {
  get(
    keysOrDefaults?: string | string[] | Record<string, any>
  ): Promise<Partial<GogPlusSettings> & Record<string, any>>;
  set(items: Record<string, any>): Promise<void>;
  remove(keys: string | string[]): Promise<any>;
  onChange(
    callback: (change: { key: string; area: string; oldValue: any; newValue: any }) => void
  ): () => void;
}

interface GogPlusStorageKeysApi {
  SYNC_KEYS: Set<string>;
  LOCAL_KEYS: Set<string>;
}

interface GogPlusMigrationsApi {
  run(): Promise<void>;
}

interface GogPlusDomSafetyApi {
  escapeHtml(s: unknown): string;
}

interface GogPlusCurrencyFormatApi {
  symbolFor(cur: string): string;
  formatPrice(value: number, cur: string): string;
}

interface GogPlusGenrePattern {
  genre: string;
  re: RegExp;
}

interface GogPlusGenresApi {
  GENRE_PATTERNS: GogPlusGenrePattern[];
  GENRE_LABEL_TO_BUCKET: Record<string, string>;
  matchGenrePattern(slug: string | null | undefined): string | null;
  mapGenreLabel(labelText: string | null | undefined): string | null;
}

interface GogPlusChangelogApi {
  CHANGELOG: Record<string, string[]>;
  TITLES: Record<string, string>;
  KINDS: Record<string, string>;
  compareVersions(a: string, b: string): -1 | 0 | 1;
  versionsSince(
    lastSeen: string,
    current: string,
    changelog?: Record<string, string[]>
  ): string[];
}

interface GogPlusI18nApi {
  addLanguage(code: string, name: string, dict: Record<string, string>): void;
  apply(lang: string): void;
  t(key: string, lang?: string): string;
}

/** lib/i18n-pages.js — translates the dashboard / options pages by their English text. */
interface GogPlusPageI18nApi {
  ORDER: string[];
  add(rows: string[][]): void;
  translate(text: string, lang: string): string | null;
  tx(english: string, lang?: string): string;
  covers(text: string, lang?: string): boolean;
  apply(root?: Node, lang?: string): void;
  strings(root: Node): string[];
  rows(): string[][];
  pluralIndex(n: number, lang: string): number;
  translateTree(root: Node, lang: string): void;
  addPack(lang: string, pairs: string[][]): void;
  languages(): string[];
}

interface GogPlusGameStatusEntry {
  id: string;
  label: string;
  icon: string;
  color: string;
}

interface GogPlusGameStatusApi {
  STATUSES: GogPlusGameStatusEntry[];
  statusById(id: string | null | undefined): GogPlusGameStatusEntry | null;
}

// ---------------------------------------------------------------------
// content/ and tags/ — same "catch typos across module boundaries, not
// full type safety" philosophy as above. Every content/features/*.js and
// tags/features/*.js module shares state and helpers purely through
// window.GOGPlusX (see content/state.js's own doc comment on why), so
// without these declarations tsc can't see those properties exist at
// all. Loose `any`-shaped interfaces are enough to catch a typo'd
// property name or wrong argument count — the two failure modes this
// repo has actually hit — without modeling every render function's
// full signature.

interface GogPlusContentStateApi {
  settings: GogPlusSettings;
  pageCurrency: { code: string; symbol: string };
  observers: any[];
  failures: Record<string, { count: number; message: string; at: number }>;
  perf: { passes: number; lastMs: number; maxMs: number; features: Record<string, { lastMs: number; maxMs: number }> };
}

interface GogPlusContentUtilsApi {
  debounce(fn: (...args: any[]) => void, ms: number): (...args: any[]) => void;
  log(...args: any[]): void;
  slugFromHref(href: string | null | undefined): string | null;
  slugFromLocation(): string | null;
  gameTitleFromPage(): string | null;
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
interface GogPlusLooseApi {
  [key: string]: any;
}

declare global {
  interface Window {
    GOGPlusContentState?: GogPlusContentStateApi;
    GOGPlusContentUtils?: GogPlusContentUtilsApi;
    GOGPlusContentInternals?: GogPlusLooseApi;
    GOGPlusCurrency?: GogPlusLooseApi;
    GOGPlusPriceHistory?: GogPlusLooseApi;
    GOGPlusToasts?: GogPlusLooseApi;
    GOGPlusTooltips?: GogPlusLooseApi;
    GOG_PLUS_TRANSLATIONS?: GogPlusLooseApi;
    GOG_PLUS_DEBUG?: boolean;
    GOGPlusCurrencyFeature?: GogPlusLooseApi;
    GOGPlusCardBadges?: GogPlusLooseApi;
    GOGPlusMiscFeatures?: GogPlusLooseApi;
    GOGPlusWishlistFeature?: GogPlusLooseApi;
    GOGPlusGamePage?: GogPlusLooseApi;
    GOGPlusCommandPalette?: GogPlusLooseApi;
    GOGPlusPriceCompare?: GogPlusLooseApi;
    GOGPlusPurchases?: GogPlusLooseApi;
    GOGPlusGogDom?: GogPlusLooseApi;
    GOGPlusNativeTheme?: GogPlusLooseApi;
    GOGPlusKeyboardNav?: GogPlusLooseApi;
    GOGPlusSysReq?: GogPlusLooseApi;
    GOGPlusIcs?: GogPlusLooseApi;
    GOGPlusMarkdownExport?: GogPlusLooseApi;
    GOGPlusSyncCore?: GogPlusLooseApi;
    GOGPlusHistoryCore?: GogPlusLooseApi;
    GOGPlusVerdict?: GogPlusLooseApi;
    GOGPlusDomContract?: GogPlusLooseApi;
    GOGPlusWatchView?: GogPlusLooseApi;
    GOGPlusTagsWatching?: GogPlusLooseApi;
    GOGPlusTagsShortcuts?: GogPlusLooseApi;
    GOGPlusWatchTools?: GogPlusLooseApi;
    GOGPlusNotifyText?: GogPlusLooseApi;
    GOGPlusLibrarySearch?: GogPlusLooseApi;
    GOGPlusDeals?: GogPlusLooseApi;
    GOGPlusLangNames?: GogPlusLooseApi;
    GOGPlusLinks?: GogPlusLooseApi;
    GOGPlusWishlistTools?: GogPlusLooseApi;
    GOGPlusCatalogTools?: GogPlusLooseApi;
    GOGPlusLibraryTools?: GogPlusLooseApi;
    GOGPlusPack?: GogPlusLooseApi;
    GOGPlusZip?: GogPlusLooseApi;
    GOGPlusKnowledge?: GogPlusLooseApi;
    GOGPlusPanelChrome?: GogPlusLooseApi;
    GOGPlusGameExtras?: GogPlusLooseApi;
    GOGPlusCatalog?: GogPlusLooseApi;
    GOGPlusReviewTools?: GogPlusLooseApi;
    GOGPlusSiteSignals?: GogPlusLooseApi;
    GOGPlusBackupCrypto?: GogPlusLooseApi;
    GOGPlusExportFormats?: GogPlusLooseApi;
    GOGPlusFolderSyncCore?: GogPlusLooseApi;
    GOGPlusNotifyPolicy?: GogPlusLooseApi;
    GOGPlusSettingsProfiles?: GogPlusLooseApi;
    GOGPlusShareCard?: GogPlusLooseApi;
    GOGPlusTagsLibraryHub?: GogPlusLooseApi;
    GOGPlusTagsBoot?: GogPlusLooseApi;
    GOGPlusNoteHistory?: GogPlusLooseApi;
    GOGPlusNet?: GogPlusLooseApi;
    GOGPlusStreak?: GogPlusLooseApi;
    GOGPlusTagsA11y?: GogPlusLooseApi;
    GOGPlusChallenges?: GogPlusLooseApi;
    GOGPlusFolderSync?: GogPlusLooseApi;
    GOGPlusSettingsV4?: GogPlusLooseApi;
    GOGPlusToolsSection?: GogPlusLooseApi;
    GOGPlusPrivacySection?: GogPlusLooseApi;
    GOGPlusTour?: GogPlusLooseApi;
    /** File System Access API (Chromium only). */
    showDirectoryPicker?: (options?: { mode?: "read" | "readwrite"; id?: string }) => Promise<any>;
    GOGPlusFailureLog?: GogPlusLooseApi;
    GOGPlusPrivacyView?: GogPlusLooseApi;
    GOGPlusDigestHtml?: GogPlusLooseApi;
    GOGPlusGogApi?: GogPlusLooseApi;
    GOGPlusEndless?: GogPlusLooseApi;
    GOGPlusAnnounce?: GogPlusLooseApi;

    GOGPlusTagsState?: GogPlusLooseApi;
    GOGPlusTagsConstants?: GogPlusLooseApi;
    GOGPlusTagsInternals?: GogPlusLooseApi;
    GOGPlusTagsManagement?: GogPlusLooseApi;
    GOGPlusTagsGamesList?: GogPlusLooseApi;
    GOGPlusTagsStats?: GogPlusLooseApi;
    GOGPlusTagsExportImport?: GogPlusLooseApi;
    GOGPlusTagsRecommendations?: GogPlusLooseApi;
    GOGPlusTagsFilterBuilder?: GogPlusLooseApi;
    GOGPlusTagsAchievements?: GogPlusLooseApi;
    GOGPlusAttachments?: GogPlusLooseApi;
    GOGPlusAchievements?: GogPlusLooseApi;
  }
}

declare global {
  interface Window {
    GOG_PLUS_DEFAULTS?: GogPlusSettings;
    GOG_PLUS_CURRENCIES?: any;
    GOG_PLUS_SETTINGS_VERSION?: number;
    GOGPlusStorage?: GogPlusStorageApi;
    GOGPlusStorageKeys?: GogPlusStorageKeysApi;
    GOGPlusMigrations?: GogPlusMigrationsApi;
    GOGPlusDomSafety?: GogPlusDomSafetyApi;
    GOGPlusValidate?: any;
    GOGPlusCurrencyFormat?: GogPlusCurrencyFormatApi;
    GOGPlusGenres?: GogPlusGenresApi;
    GOGPlusChangelog?: GogPlusChangelogApi;
    GOGPlusI18n?: GogPlusI18nApi;
    GOGPlusPageI18n?: GogPlusPageI18nApi;
    GOGPlusUiI18n?: { init(): void; tx(text: string): string; _flush(): void };
    GOGPlusGameStatus?: GogPlusGameStatusApi;
  }
  // eslint-disable-next-line no-var
  var GOG_PLUS_DEFAULTS: GogPlusSettings | undefined;
  var GOG_PLUS_CURRENCIES: any;
  // eslint-disable-next-line no-var
  var GOG_PLUS_SETTINGS_VERSION: number | undefined;
  // eslint-disable-next-line no-var
  var GOGPlusStorage: GogPlusStorageApi | undefined;
  // eslint-disable-next-line no-var
  var GOGPlusStorageKeys: GogPlusStorageKeysApi | undefined;
  // eslint-disable-next-line no-var
  var GOGPlusMigrations: GogPlusMigrationsApi | undefined;
}

export {};
