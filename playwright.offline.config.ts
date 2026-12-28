import { defineConfig, devices } from "@playwright/test";

// Service worker tests against a production-style build, because the dev server
// turns the worker off. Run: npm run test:offline
//
// Emulator mode can't be switched on in a production build, so this build has
// the real project's settings. The browser is therefore cut off from every host
// but localhost, and the tests only cover signed-out pages.
const PORT = 5175;
const OUT_DIR = "node_modules/.cache/offline-test-build";

export default defineConfig({
  testDir: "e2e/offline",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never" }]]
    : [["list"]],
  use: {
    ...devices["Pixel 7"],
    viewport: { width: 375, height: 812 },
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    serviceWorkers: "allow",
    launchOptions: {
      args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost"],
    },
  },
  webServer: {
    command: `npx vite build --mode emulator --outDir ${OUT_DIR} --emptyOutDir && npx vite preview --outDir ${OUT_DIR} --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    timeout: 180_000,
    // Never upload this build's source maps.
    env: { SENTRY_AUTH_TOKEN: "" },
    reuseExistingServer: false,
  },
});
