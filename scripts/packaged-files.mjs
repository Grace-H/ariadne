// Compares the files electron-builder packs into the app with an allowlist.
//
//   node scripts/packaged-files.mjs <folder>
//
// <folder> is the packed app: `apps/desktop/dist/<platform>-unpacked/resources/app`.
// The windows build runs it on every installer (.github/workflows/windows-build.yml).
//
// electron-builder packs `out/**/*` and `package.json` (electron-builder.yml),
// so the risk is not a missing file (the smoke tests catch that) but an extra
// one: a test, a source map of our own code, a `.env`, a key or a copied
// folder that the bundle never loads would go out in every installer and
// update. The allowlist is by folder, not by file, so a new font or icon needs
// no edit here, while a new top-level file or a new native package does.
//
// The platform's native parts differ (better-sqlite3 ships a prebuild per
// platform), so inside an allowed package folder any file passes except
// what `FORBIDDEN` names.

import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Bundled files at the app's root. */
const ROOT_FILES = ['package.json'];

/** The packages the host loads at run time from `out/host/node_modules` (build.mjs). */
export const HOST_PACKAGES = [
  'better-sqlite3',
  'node-pty',
  'onnxruntime-common',
  'onnxruntime-node',
  // The sqlite-vec build for the platform: `sqlite-vec-windows-x64`, ...
  /^sqlite-vec-[a-z0-9-]+$/,
];

/** Files the app needs; their absence means the bundle step broke. */
export const REQUIRED = [
  'package.json',
  'out/main.js',
  'out/preload.cjs',
  'out/artifact-preload.cjs',
  'out/web-tab-preload.cjs',
  'out/renderer.js',
  'out/index.html',
  'out/styles.css',
  'out/rollback-watchdog.mjs',
  'out/host/main.mjs',
];

/**
 * Never in a package, wherever it sits: tests, TypeScript sources, secrets
 * and editor leftovers. (Our own bundles ship no source maps: a `.map` beside
 * them is not on the allowlist. Third-party packages keep theirs.)
 */
const FORBIDDEN = [
  [/\.(test|spec)\.[cm]?[jt]sx?(\.map)?$/i, 'a test file'],
  [/(^|\/)(?!.*\.d\.[cm]?ts$).+\.[cm]?tsx?$/i, 'TypeScript source'],
  [/(^|\/)\.env(\.|$)/i, 'an environment file'],
  [/\.(pem|key|p12|pfx|crt)$/i, 'a key or certificate'],
  [
    /(^|\/)(\.git|\.github|\.vscode|\.idea)(\/|$)/,
    'a repository or editor folder',
  ],
  [/(^|\/)(\.DS_Store|Thumbs\.db)$/i, 'a system file'],
  [/(~|\.orig|\.rej|\.bak|\.log)$/, 'a leftover file'],
];

/** Files directly under `out/`: the bundles, pages, sheets and icons. */
const OUT_FILE = /^out\/[^/]+\.(js|mjs|cjs|css|html|json|png|ico|txt)$/;
/** The host's bundle and its workers; `drizzle/` holds the migrations. */
const HOST_FILE = /^out\/host\/[^/]+\.mjs$/;
const FOLDERS = [
  /^out\/fonts\/[^/]+\.(woff2?|txt|css)$|^out\/fonts\/katex\/[^/]+\.(woff2?|ttf)$/,
  /^out\/host\/drizzle\/(meta\/)?[^/]+\.(sql|json)$/,
];

/**
 * @param {string} path forward-slash path relative to the app folder
 * @returns {string | undefined} why the file may not be packed
 */
export function problemWith(path) {
  for (const [pattern, what] of FORBIDDEN) {
    if (pattern.test(path)) return `${what} (${path})`;
  }
  if (ROOT_FILES.includes(path) || OUT_FILE.test(path) || HOST_FILE.test(path))
    return undefined;
  if (FOLDERS.some((folder) => folder.test(path))) return undefined;
  const inModules = /^out\/host\/node_modules\/([^/]+)\/./.exec(path);
  if (inModules) {
    const name = inModules[1] ?? '';
    const known = HOST_PACKAGES.some((entry) =>
      typeof entry === 'string' ? entry === name : entry.test(name),
    );
    return known ? undefined : `a package the host does not list (${path})`;
  }
  return `a file outside the allowlist (${path})`;
}

/**
 * Everything wrong with a package's file list: files outside the allowlist,
 * and required files that are missing.
 * @param {string[]} files forward-slash paths relative to the app folder
 * @returns {string[]}
 */
export function checkManifest(files) {
  const problems = [];
  for (const file of files) {
    const problem = problemWith(file);
    if (problem) problems.push(problem);
  }
  const have = new Set(files);
  for (const file of REQUIRED) {
    if (!have.has(file)) problems.push(`missing: ${file}`);
  }
  return problems;
}

/**
 * Every file under `root`, as forward-slash paths relative to it.
 * @param {string} root
 * @returns {string[]}
 */
export function listFiles(root) {
  return readdirSync(root, { withFileTypes: true, recursive: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) =>
      relative(root, join(entry.parentPath, entry.name)).split(sep).join('/'),
    )
    .sort();
}

function main() {
  const root = process.argv[2];
  if (!root) {
    console.error(
      'Usage: node scripts/packaged-files.mjs <resources/app folder>',
    );
    process.exit(2);
  }
  const files = listFiles(root);
  const problems = checkManifest(files);
  if (problems.length > 0) {
    console.error(`The package at ${root} breaks its allowlist:`);
    for (const problem of problems) console.error(`  ${problem}`);
    console.error(
      'Stop the file being packed (apps/desktop/electron-builder.yml, build.mjs), or if it belongs, allow it in scripts/packaged-files.mjs.',
    );
    process.exit(1);
  }
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  console.log(
    `${files.length} packed files of ${manifest.name} match the allowlist.`,
  );
}

// Run as a script, never when a test imports it. A symlinked path still counts.
const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(realpathSync(entry)).href)
  main();
