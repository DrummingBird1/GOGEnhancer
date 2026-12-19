// Builds the three store packages for the version in manifest.json:
//
//   npm run package      dist/chrome/gog-enhancer-v<version>-chrome.zip, dist/edge/…-edge.zip,
//                        dist/firefox/…-firefox.zip, each with its SHA256SUMS.txt beside it —
//                        and nothing else
//
// dist/ holds only what is uploaded, one folder per browser. The build steps write their own
// outputs to build/ (git-ignored), and this copies them in. Edge gets the same file as Chrome.
// Packages of an earlier version move to archive/<version>/ in the project root, and anything
// else found in dist/ moves to archive/<version>/dist-strays/<time>/; nothing is deleted or
// overwritten. Run `npm run verify:full` first: this only packs.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The upload targets, and which build step's zip each one gets. */
export const STORES = /** @type {const} */ ([["chrome", "webstore"], ["edge", "webstore"], ["firefox", "firefox"]]);
const BROWSERS = STORES.map(([store]) => store);

/** @param {string} version @param {string} store the file name of that store's package */
export const packageName = (version, store) => `gog-enhancer-v${version}-${store}.zip`;

/** The checksum file in each browser folder (`sha256sum -c` reads it from inside that folder). */
export const SUMS = "SHA256SUMS.txt";

/** @param {string} name @param {string} version true for a package of another version */
export const isOldPackage = (name, version) => /^gog-enhancer-v\d+\.\d+\.\d+-(chrome|edge|firefox)\.zip$/.test(name) && !name.startsWith(`gog-enhancer-v${version}-`);

/** @param {string} bin @param {string[]} args */
function run(bin, args) {
  const r = spawnSync(bin, args, { cwd: ROOT, stdio: "inherit" });
  if (r.status !== 0) throw new Error(`${bin} ${args.join(" ")} failed (exit ${r.status})`);
}

/**
 * Moves packages of another version, from dist/ itself or a browser folder in it, to
 * <root>/archive/<version>/ (git-ignored), never over an archived file. Creates dist/
 * when a fresh clone has none.
 * @param {string} root @param {string} version @returns {string[]} what moved
 */
export function archiveOldPackages(root, version) {
  const dist = join(root, "dist");
  mkdirSync(dist, { recursive: true });
  const moved = [];
  for (const dir of [dist, ...BROWSERS.map((b) => join(dist, b))]) {
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir).filter((n) => isOldPackage(n, version))) {
      const old = /** @type {RegExpExecArray} */ (/^gog-enhancer-v(\d+\.\d+\.\d+)-/.exec(name))[1];
      const archive = join(root, "archive", old);
      mkdirSync(archive, { recursive: true });
      if (existsSync(join(archive, name))) throw new Error(`archive/${old}/${name} already exists: move one of the two by hand`);
      renameSync(join(dir, name), join(archive, name));
      console.log(`Archived ${name} -> archive/${old}/`);
      moved.push(`${old}/${name}`);
    }
  }
  return moved;
}

/**
 * Leaves dist/ with only what is uploaded: dist/<browser>/gog-enhancer-v<version>-<browser>.zip
 * for chrome, edge and firefox, each with its SHA256SUMS.txt. Anything else (an intermediate zip,
 * an unpacked folder, a package from the old flat layout, the old dist/SHA256SUMS.txt) moves to
 * archive/<version>/dist-strays/<time>/ under the same relative path, so nobody uploads it
 * by mistake. Nothing is deleted or overwritten.
 * @param {string} root @param {string} version @param {string} [stamp] @returns {string[]} what moved
 */
export function shelveStrays(root, version, stamp = new Date().toISOString().replace(/[:.]/g, "-")) {
  const dist = join(root, "dist");
  const moved = [];
  /** @param {string} rel */
  const shelve = (rel) => moved.push(shelveFile(root, version, stamp, rel));
  for (const name of existsSync(dist) ? readdirSync(dist) : []) {
    const isBrowserDir = BROWSERS.includes(name) && statSync(join(dist, name)).isDirectory();
    if (!isBrowserDir) {
      shelve(name);
      continue;
    }
    for (const inner of readdirSync(join(dist, name))) if (inner !== packageName(version, name) && inner !== SUMS) shelve(`${name}/${inner}`);
  }
  if (moved.length) console.log(`Moved what doesn't belong in dist/ (${moved.join(", ")}) to archive/${version}/dist-strays/${stamp}/`);
  return moved;
}

/**
 * Moves dist/<rel> to archive/<version>/dist-strays/<stamp>/<rel>, never over a file.
 * @param {string} root @param {string} version @param {string} stamp @param {string} rel @returns {string} rel
 */
export function shelveFile(root, version, stamp, rel) {
  const to = join(root, "archive", version, "dist-strays", stamp, rel);
  if (existsSync(to)) throw new Error(`${to} already exists`);
  mkdirSync(dirname(to), { recursive: true });
  renameSync(join(root, "dist", rel), to);
  return rel;
}

function main() {
  const { version } = JSON.parse(readFileSync(join(ROOT, "extension", "manifest.json"), "utf8"));
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  archiveOldPackages(ROOT, version);
  run("pwsh", ["-NoProfile", "-File", "scripts/build.ps1"]);
  run(process.execPath, ["scripts/build-firefox.mjs"]);
  for (const [store, built] of STORES) {
    const rel = `${store}/${packageName(version, store)}`;
    const to = join(ROOT, "dist", store, packageName(version, store));
    mkdirSync(dirname(to), { recursive: true });
    const from = join(ROOT, "build", `gog-enhancer-${built}.zip`);
    // A same-version package that differs from this build is kept, not overwritten.
    if (existsSync(to) && !readFileSync(to).equals(readFileSync(from))) shelveFile(ROOT, version, stamp, rel);
    copyFileSync(from, to);
    const sum = createHash("sha256").update(readFileSync(to)).digest("hex");
    console.log(`${sum}  ${rel}  (${Math.round(statSync(to).size / 1024)} KB)`);
    // The checksum sits beside its package; a differing one is kept, not overwritten.
    const sumsPath = join(ROOT, "dist", store, SUMS);
    const text = `${sum}  ${packageName(version, store)}\n`;
    if (existsSync(sumsPath) && readFileSync(sumsPath, "utf8") !== text) shelveFile(ROOT, version, stamp, `${store}/${SUMS}`);
    writeFileSync(sumsPath, text);
  }
  shelveStrays(ROOT, version, stamp);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
