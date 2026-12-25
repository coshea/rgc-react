import { defineConfig } from "vitest/config";
import { resolve } from "path";

export default defineConfig({
  define: {
    __APP_BUILD_ID__: JSON.stringify("test-build"),
  },
  resolve: {
    alias: [
      { find: "@", replacement: resolve(__dirname, "src") },
      { find: "@@", replacement: resolve(__dirname, "functions/src") },
      // HeroUI Pro requires a license token to download dist files during
      // `npm install`. In CI without HEROUI_AUTH_TOKEN the real dist is never
      // written, so vite:import-analysis can't resolve the subpath and the
      // test suite fails. Alias to a local stub so the file always exists.
      // Tests that need specific behavior use vi.mock() with an explicit factory.
      {
        find: "@heroui-pro/react/stepper",
        replacement: resolve(__dirname, "src/__mocks__/heroui-pro-stepper.tsx"),
      },
    ],
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test-setup.ts"],
    deps: {
      // Force framer-motion and HeroUI through Vitest's module transformer so
      // that vi.mock("framer-motion") in test-setup.ts reliably intercepts it
      // on all platforms (including CI/Linux where ESM path resolution differs
      // from macOS and would bypass the mock registry).
      // @heroui packages must also be inlined: they import framer-motion
      // internally, and if @heroui loads as native ESM those sub-imports
      // bypass the mock registry, causing LazyMotion async work to fire
      // after jsdom teardown ("window is not defined").
      inline: [/framer-motion/, /@heroui/, /tailwind-variants/],
    },
    server: {
      deps: {
        // HeroUI Pro imports @number-flow/react, which jsdom can't render.
        // Inline Pro so the global mock in test-setup.ts reaches that import.
        inline: [/@heroui-pro/],
      },
    },
    // Explicitly exclude compiled output and node_modules so Vitest doesn't pick
    // up tests from dependencies or built artifacts (these were running in
    // the pre-commit hook and causing unrelated failures).
    exclude: [
      "node_modules/**",
      // Other checkouts of this repo made by Claude Code.
      ".claude/worktrees/**",
      // Need the Firebase emulators: npm run test:rules and npm run test:e2e.
      "e2e/**",
      "functions/src/**",
      "functions/lib/**",
      "functions/node_modules/**",
    ],
  },
});
