import type { Page } from "@playwright/test";

import { expect, expectNoSidewaysScroll, test } from "../../fixtures.ts";
import { people } from "../../people.ts";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1";

/** Stands in for Chrome offering to install, which it doesn't do in tests. */
async function offerInstall(page: Page) {
  await page.evaluate(() => {
    const event = Object.assign(new Event("beforeinstallprompt"), {
      prompt: async () => {
        document.documentElement.dataset.installPrompted = "yes";
      },
      userChoice: Promise.resolve({ outcome: "dismissed", platform: "web" }),
    });
    window.dispatchEvent(event);
  });
}

const openMenu = (page: Page) =>
  page.getByRole("button", { name: "Profile menu" }).click();
const menuItem = (page: Page) =>
  page.getByRole("menuitem", { name: "Get the App" });

test.describe("Android and desktop", () => {
  test("the profile menu opens the browser's install dialog", async ({
    page,
    signIn,
  }) => {
    await signIn(people.member);
    await openMenu(page);
    await expect(page.getByRole("menuitem", { name: "Log Out" })).toBeVisible();
    await expect(menuItem(page)).toHaveCount(0);
    await page.keyboard.press("Escape");

    await offerInstall(page);
    await openMenu(page);
    await menuItem(page).click();
    await expect(page.locator("html[data-install-prompted=yes]")).toBeAttached();
  });

  test("Notification Settings has an Install button", async ({
    page,
    signIn,
  }) => {
    await signIn(people.member);
    await page.goto("/settings/notifications");
    await expect(
      page.getByRole("switch", { name: "Push: Announcements" }),
    ).toBeAttached();
    const install = page.getByRole("button", { name: "Install", exact: true });
    await expect(install).toHaveCount(0);

    await offerInstall(page);
    await expect(install).toBeVisible();
    await expectNoSidewaysScroll(page);
    await install.click();
    await expect(page.locator("html[data-install-prompted=yes]")).toBeAttached();
    await expect(install).toHaveCount(0);
  });
});

test.describe("iPhone", () => {
  test.use({ userAgent: IPHONE });

  test("the profile menu shows the Home Screen steps", async ({
    page,
    signIn,
  }) => {
    await signIn(people.member);
    await page.goto("/tournaments");
    await openMenu(page);
    await menuItem(page).click();

    const steps = page.getByRole("dialog", { name: "Get the RGC app" });
    await expect(steps).toBeVisible();
    await expect(steps.getByText("Tap Add to Home Screen.")).toBeVisible();
    await expectNoSidewaysScroll(page);
    await steps.getByRole("button", { name: "Got it" }).click();
    await expect(steps).toHaveCount(0);

    // Closing it leaves the page usable, and it opens again.
    await openMenu(page);
    await expect(menuItem(page)).toBeVisible();
  });
});
