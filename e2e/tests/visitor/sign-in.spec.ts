import type { Page } from "@playwright/test";

import { expect, test } from "../../fixtures.ts";
import { fullName, people, type Person } from "../../people.ts";
import { latestSignInLink } from "../../seed.ts";

async function expectSignedInAs(page: Page, person: Person) {
  await expect(
    page
      .getByRole("button", { name: "Profile menu" })
      .getByLabel(fullName(person)),
  ).toBeVisible();
}

test("signs in with a password", async ({ page, signIn }) => {
  await signIn(people.member);
  await expectSignedInAs(page, people.member);
});

test("signs in with an emailed link", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email Address").fill(people.member.email);
  await page.getByRole("button", { name: /link/i }).first().click();
  await expect(page.getByText(people.member.email).first()).toBeVisible();

  await expect
    .poll(() => latestSignInLink(people.member.email).catch(() => ""))
    .not.toBe("");
  await page.goto(await latestSignInLink(people.member.email));
  await expect(page).toHaveURL("/");
  await expectSignedInAs(page, people.member);
});

test("refuses a wrong password", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: /password instead/i }).click();
  await page.getByLabel("Email Address").fill(people.member.email);
  await page.getByRole("textbox", { name: "Password" }).fill("not-the-one");
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await expect(page.getByText(/incorrect|invalid/i).first()).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});
