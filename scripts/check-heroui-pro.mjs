#!/usr/bin/env node
// Fails fast when HeroUI Pro's code is missing from node_modules.
//
// @heroui-pro/react ships no components on npm: its postinstall downloads them
// with HEROUI_AUTH_TOKEN. If that download is skipped (a bumped `heroui-pro`
// installer, a missing token, a missing `allowScripts` entry), `npm ci` still
// succeeds and the failure only shows up later as dozens of
// `Failed to resolve import "@heroui-pro/react/..."` test errors. This check
// resolves every Pro subpath the app imports right after install instead.
// See .claude/skills/update-npm-deps/SKILL.md.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = "src";
const IMPORT_RE = /["'](@heroui-pro\/react\/[\w-]+)["']/g;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(tsx?|css)$/.test(name)) out.push(path);
  }
  return out;
}

const specifiers = new Set();
for (const file of walk(SRC)) {
  for (const [, spec] of readFileSync(file, "utf8").matchAll(IMPORT_RE)) {
    specifiers.add(spec);
  }
}

const missing = [];
for (const spec of [...specifiers].sort()) {
  // resolve() alone doesn't prove the file exists: before the postinstall runs,
  // the package has no `exports` map and any subpath "resolves" to a bare path.
  try {
    if (!existsSync(fileURLToPath(import.meta.resolve(spec)))) missing.push(spec);
  } catch {
    missing.push(spec);
  }
}

if (missing.length > 0) {
  console.error(
    [
      `HeroUI Pro is not installed: ${missing.length} of ${specifiers.size} imported subpaths don't resolve:`,
      ...missing.map((s) => `  - ${s}`),
      "",
      "The @heroui-pro/react postinstall didn't download the components. Check that:",
      "  - HEROUI_AUTH_TOKEN is set for the install step",
      "  - package.json allowScripts has an entry for the installed @heroui-pro/react version",
      "  - node_modules/heroui-pro in package-lock.json matches main (a bumped installer has skipped the download before)",
    ].join("\n"),
  );
  process.exit(1);
}

console.log(`HeroUI Pro installed: all ${specifiers.size} imported subpaths resolve.`);
