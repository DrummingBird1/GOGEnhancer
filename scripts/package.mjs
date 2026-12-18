// Builds the three store packages for the version in manifest.json:
//
//   npm run package      dist/gog-enhancer-v<version>-{chrome,edge,firefox}.zip and dist/SHA256SUMS.txt
//                        (and nothing else: the intermediate builds move to archive/<version>/)
//
// Edge gets the same files as Chrome. Packages of an earlier version are moved to
// archive/<version>/ in the project root, never overwritten. Run `npm run verify:full` first: this only packs.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");

/** @param {string} name @param {string} version true for a package of another version */
export const isOldPackage = (name, version) => /^gog-enhancer-v\d+\.\d+\.\d+-(chrome|edge|firefox)\.zip$/.test(name) && !name.startsWith(`gog-enhancer-v${version}-`);

/** @param {string} bin @param {string[]} args */
function run(bin, args) {
  const r = spawnSync(bin, args, { cwd: ROOT, stdio: "inherit" });
  if (r.status !== 0) throw new Error(`${bin} ${args.join(" ")} failed (exit ${r.status})`);
}

/**
 * Moves packages of another version from <root>/dist to <root>/archive/<version>/
 * (git-ignored), never over an archived file. Creates dist/ when a fresh clone has none.
 * @param {string} root @param {string} version @returns {string[]} what moved
 */
export function archiveOldPackages(root, version) {
  const dist = join(root, "dist");
  mkdirSync(dist, { recursive: true });
  const moved = [];
  for (const name of readdirSync(dist).filter((n) => isOldPackage(n, version))) {
    const old = /** @type {RegExpExecArray} */ (/^gog-enhancer-v(\d+\.\d+\.\d+)-/.exec(name))[1];
    const archive = join(root, "archive", old);
    mkdirSync(archive, { recursive: true });
    if (existsSync(join(archive, name))) throw new Error(`archive/${old}/${name} already exists: move one of the two by hand`);
    renameSync(join(dist, name), join(archive, name));
    console.log(`Archived ${name} -> archive/${old}/`);
    moved.push(`${old}/${name}`);
  }
  return moved;
}

function main() {
  const { version } = JSON.parse(readFileSync(join(ROOT, "extension", "manifest.json"), "utf8"));
  archiveOldPackages(ROOT, version);
  run("pwsh", ["-NoProfile", "-File", "build.ps1"]);
  run(process.execPath, ["scripts/build-firefox.mjs"]);
  const sums = [["chrome", "webstore"], ["edge", "webstore"], ["firefox", "firefox"]].map(([store, built]) => {
    const name = `gog-enhancer-v${version}-${store}.zip`;
    copyFileSync(join(DIST, `gog-enhancer-${built}.zip`), join(DIST, name));
    const sum = createHash("sha256").update(readFileSync(join(DIST, name))).digest("hex");
    console.log(`${sum}  ${name}  (${Math.round(statSync(join(DIST, name)).size / 1024)} KB)`);
    return `${sum}  ${name}`;
  });
  writeFileSync(join(DIST, "SHA256SUMS.txt"), sums.join("\n") + "\n");
  shelveIntermediates(ROOT, version);
}

/**
 * Leaves dist/ with only what is uploaded: the three versioned zips and SHA256SUMS.txt.
 * The build steps' own outputs (gog-enhancer-webstore.zip, gog-enhancer-firefox.zip,
 * the unpacked firefox/ folder) move to archive/<version>/build-intermediates/<time>/,
 * so nobody uploads one of them by mistake. Nothing is deleted or overwritten.
 * @param {string} root @param {string} version @param {string} [stamp] @returns {string[]} what moved
 */
export function shelveIntermediates(root, version, stamp = new Date().toISOString().replace(/[:.]/g, "-")) {
  const dist = join(root, "dist");
  const keep = new Set(["SHA256SUMS.txt", ...["chrome", "edge", "firefox"].map((s) => `gog-enhancer-v${version}-${s}.zip`)]);
  const shelf = join(root, "archive", version, "build-intermediates", stamp);
  const moved = [];
  for (const name of existsSync(dist) ? readdirSync(dist) : []) {
    if (keep.has(name) || !/^(gog-enhancer-(webstore|firefox)\.zip|firefox|gog-enhancer-webstore)$/.test(name)) continue;
    mkdirSync(shelf, { recursive: true });
    if (existsSync(join(shelf, name))) throw new Error(`${shelf}/${name} already exists`);
    renameSync(join(dist, name), join(shelf, name));
    moved.push(name);
  }
  if (moved.length) console.log(`Moved the build steps' own outputs (${moved.join(", ")}) to archive/${version}/build-intermediates/${stamp}/`);
  return moved;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
