import type { Page } from "@playwright/test";

import { expect, expectNoSidewaysScroll, test } from "../../fixtures.ts";
import { fullName, people } from "../../people.ts";
import { readCollection, readDocument } from "../../seed.ts";

const { admin, teammate } = people;
const DIRECTORY = "/membership/member-directory";

/** Phones open a member's actions from a menu, larger screens from the card. */
async function chooseAction(page: Page, isMobile: boolean, action: RegExp) {
  const name = fullName(teammate);
  if (isMobile) {
    await page
      .getByRole("button", { name: `More actions for ${name}` })
      .click();
  } else {
    await page
      .getByRole("navigation", { name: "Members" })
      .getByRole("link", { name })
      .click();
  }
  await page.getByRole("button", { name: action }).click();
}

test("an admin adds a member", async ({ page, signIn, isMobile }) => {
  await signIn(admin);
  await page.goto(DIRECTORY);
  if (isMobile) {
    await page.getByRole("button", { name: "Member tools" }).click();
    await page.getByRole("menuitem", { name: "Add member" }).click();
  } else {
    await page.getByRole("button", { name: "Add member" }).click();
  }
  const dialog = page.getByRole("dialog", { name: "Add member" });
  await dialog.getByLabel("First name").fill("Casey");
  await dialog.getByLabel("Last name").fill("Putter");
  await dialog.getByLabel("Email").fill("casey.new@example.com");
  await expectNoSidewaysScroll(page);
  await dialog.getByRole("button", { name: "Add member" }).click();
  await expect(dialog).toBeHidden();

  const users = await readCollection("users");
  expect(
    users.filter((u) => u.email === "casey.new@example.com"),
  ).toMatchObject([{ firstName: "Casey", lastName: "Putter" }]);
});

test("an admin edits a member", async ({ page, signIn, isMobile }) => {
  await signIn(admin);
  await page.goto(DIRECTORY);
  await chooseAction(page, isMobile, /^Edit member/);
  const dialog = page.getByRole("dialog", { name: "Edit member" });
  await expect(dialog.getByLabel("First name")).toHaveValue(teammate.firstName);
  await dialog.getByLabel("First name").fill("Robbie");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden();
  expect(await readDocument(`users/${teammate.uid}`)).toMatchObject({
    firstName: "Robbie",
    lastName: teammate.lastName,
  });
});

test("an admin deletes a member", async ({ page, signIn, isMobile }) => {
  await signIn(admin);
  await page.goto(DIRECTORY);
  await chooseAction(page, isMobile, /^Delete member/);
  await expect(
    page.getByRole("heading", { name: "Delete Member" }),
  ).toBeVisible();
  // Nothing happens until it's confirmed.
  expect(await readDocument(`users/${teammate.uid}`)).toBeDefined();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect
    .poll(() => readDocument(`users/${teammate.uid}`))
    .toBeUndefined();
});
