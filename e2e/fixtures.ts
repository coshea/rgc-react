import { test as base, expect, type Page } from "@playwright/test";

import { PASSWORD, type Person } from "./people.ts";
import { seed } from "./seed.ts";

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);

/**
 * Third-party files the pages ask for but don't need. They are blocked like
 * everything else; a request to any other host fails the test.
 */
const EXPECTED_HOSTS = [
  "apis.google.com", // Google sign-in button
  "api.iconify.design",
  "api.simplesvg.com",
  "api.unisvg.com",
  "fonts.googleapis.com",
  "fonts.gstatic.com",
];

type Fixtures = {
  /** Resets the emulator data and keeps the browser off the internet. */
  sandbox: void;
  signIn: (person: Person) => Promise<void>;
};

export const test = base.extend<Fixtures>({
  sandbox: [
    async ({ context }, use) => {
      await seed();
      await context.addInitScript(() => {
        // Also runs on about:blank, where storage isn't available.
        if (location.protocol.startsWith("http")) {
          localStorage.setItem("rgc.cookieConsent", "rejected");
        }
      });

      const outside: string[] = [];
      await context.route(
        (url) => !LOCAL_HOSTS.has(url.hostname),
        async (route) => {
          const url = new URL(route.request().url());
          if (!EXPECTED_HOSTS.includes(url.hostname)) outside.push(url.href);
          await route.abort();
        },
      );
      const errors: string[] = [];
      context.on("weberror", (e) => errors.push(String(e.error())));

      await use();

      expect(outside, "requests that left the emulators").toEqual([]);
      expect(errors, "uncaught errors on the page").toEqual([]);
    },
    { auto: true },
  ],

  signIn: async ({ page }, use) => {
    await use(async (person) => {
      await page.goto("/login");
      await page.getByRole("button", { name: /password instead/i }).click();
      await page.getByLabel("Email Address").fill(person.email);
      await page.getByRole("textbox", { name: "Password" }).fill(PASSWORD);
      await page.getByRole("button", { name: "Sign In", exact: true }).click();
      await expect(page).toHaveURL("/");
    });
  },
});

/** The page body must never scroll sideways (AGENTS.md, mobile first). */
export async function expectNoSidewaysScroll(page: Page) {
  const extra = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(extra, "pixels the page scrolls sideways").toBeLessThanOrEqual(0);
}

export { expect };
