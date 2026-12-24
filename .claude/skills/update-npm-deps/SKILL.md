---
name: update-npm-deps
description: Update npm packages in this repo (app and functions/) without breaking CI. Use whenever asked to update, upgrade or bump npm packages or dependencies, including HeroUI, react-aria, Tiptap or any single package, or when CI fails with `Failed to resolve import "@heroui-pro/react/..."` after a dependency change.
---

# Updating npm packages

Dependency updates here break CI in two recurring ways. Follow these steps so neither happens.

1. **HeroUI Pro silently missing in CI.** `@heroui-pro/react` ships no component code on npm. Its postinstall uses the transitive `heroui-pro` helper to download the code with `HEROUI_AUTH_TOKEN`. A bare `npm update` bumps `heroui-pro` too (its range is `^1.0.0-alpha.1`), and a new helper version has made CI's `npm ci` finish *successfully* without the Pro code. Locally everything still passes, because the Pro code is cached on your machine. In CI, every `@heroui-pro/react/*` import then fails to resolve, across dozens of test files.
2. **ERESOLVE on packages that lock their peers to exact versions.** npm resolves from the existing lockfile, so moving a package whose peers must match exactly fails, even when every new version is compatible with the others.

## Procedure

1. **Branch from `main`** (never commit to `main`). Run `npm outdated` at the root and in `functions/`.
2. **Update direct dependencies by name only.** Never run a bare `npm update` or `npm update` with no package list, because it also bumps transitive packages such as `heroui-pro`. Use `npm install <pkg>@^<wanted>` (saves the range) or `npm update <pkg> <pkg> ...`.
3. **Leave new major versions out.** List them for the user as follow-up PRs, one per package family. Treat `0.x` minor bumps (e.g. `satori`) as majors.
4. **Peer-locked families: move the peers first, then the dependent, saving between steps.**
   - HeroUI: check `npm view @heroui/react@<new> peerDependencies`. Install `react-aria`, `react-aria-components` (and `@internationalized/date` if needed) at the required versions first, then `@heroui/react` and `@heroui/styles` in a second `npm install`.
   - Tiptap packages require exact matching versions of each other (`@tiptap/core`, `pm`, `react`, `starter-kit`, `extension-*`, plus the transitive `extension-bubble-menu` and `extension-floating-menu`). Install them all together in one command. If it still fails, leave Tiptap where it is and tell the user.
   - If ERESOLVE names a package that the old version pulled in and the new one no longer needs, `npm uninstall` the old package first, then install the new one.
   - Never use `--force` or `--legacy-peer-deps` in a saved install.
5. **Check the HeroUI Pro installer didn't move:**
   ```bash
   git diff main -- package-lock.json | grep -A2 '"node_modules/heroui-pro"'
   ```
   If the output shows a version change, undo it: `git checkout main -- package.json package-lock.json`, `npm ci`, then redo steps 2–4 by name. Bump `heroui-pro` only in a PR of its own, and confirm in CI that the Pro code was downloaded.
   Don't add a `tar` override: `heroui-pro` 1.0.3 pins the `tar` 8 version it was written for. An override that moved an older installer to `tar` 8 broke its download in CI (`The "streams" argument must be specified`) while local installs passed from `~/.heroui/cache`.
6. **Approve install scripts:** run `npm install-scripts ls` in both packages. `allowScripts` entries are per version, so a bumped `@heroui-pro/react` needs a new `@heroui-pro/react@<version>: true` entry. If that entry is missing, the Pro code never downloads either.
7. **Verify locally:** `npm run build-full`, then `cd functions && npm test && npm run build`.
8. **Verify in CI after pushing:** `gh pr checks <n> --watch`. Local runs can't catch failure 1. Both hosting workflows run `scripts/check-heroui-pro.mjs` right after `npm ci`; if it fails with "HeroUI Pro is not installed" (or tests fail with `Failed to resolve import "@heroui-pro/react/..."`), go back to step 5.

## Reporting

Tell the user what moved (grouped app/functions), what was deliberately left out and why (majors, Tiptap if blocked, `heroui-pro`), and the check results.
