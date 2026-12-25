import { defineConfig, devices } from "@playwright/test";

// Browser tests against the Firebase emulators. Run: npm run test:e2e
const PORT = 5174;

export default defineConfig({
  testDir: "e2e/tests",
  // Every test resets the one shared set of emulators, so they take turns.
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never" }]]
    : [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // The service worker would serve files from an earlier test.
    serviceWorkers: "block",
  },
  projects: [
    {
      name: "phone",
      use: {
        ...devices["Pixel 7"],
        // The narrowest width the site supports (see AGENTS.md).
        viewport: { width: 375, height: 812 },
      },
    },
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: `npx vite --mode emulator --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    timeout: 60_000,
    // Lets `npx playwright test` reuse a running `npm run dev:demo`.
    reuseExistingServer: !process.env.CI,
  },
});
