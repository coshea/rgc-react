import { expect, expectNoSidewaysScroll, test } from "../fixtures.ts";
import { fullName, people } from "../people.ts";
import { listDocuments, tournaments } from "../seed.ts";

const { member, teammate } = people;
const openPage = `/tournaments/${tournaments.open.id}`;
const registrations = () =>
  listDocuments(`tournaments/${tournaments.open.id}/registrations`);

test("a member registers a team, then cancels", async ({ page, signIn }) => {
  await signIn(member);
  await page.goto(openPage);
  await page.getByRole("button", { name: "Register", exact: true }).click();

  await expect(
    page.getByRole("combobox", { name: "Team Leader / You" }),
  ).toHaveValue(fullName(member));
  await expectNoSidewaysScroll(page);
  // The second slot is sometimes there already, depending on load order.
  const secondPlayer = page.getByRole("combobox", { name: "Teammate 2" });
  if (!(await secondPlayer.isVisible())) {
    await page.getByRole("button", { name: "Add Teammate" }).click();
  }
  await secondPlayer.fill("Robin");
  await expect(
    page.getByRole("option", { name: fullName(teammate) }),
  ).toBeVisible();
  // By keyboard: the list is still sliding into place, so a click can miss.
  await secondPlayer.press("ArrowDown");
  await secondPlayer.press("Enter");
  await expect(secondPlayer).toHaveValue(fullName(teammate));
  await page.getByRole("button", { name: "Register", exact: true }).click();

  await expect(page).toHaveURL(openPage);
  await expect(page.getByText("You're registered for this")).toBeVisible();
  expect(await registrations()).toHaveLength(1);

  await page.getByRole("button", { name: /edit your registration/i }).click();
  await page.getByRole("button", { name: "Cancel registration" }).click();
  await page.getByRole("button", { name: "Yes, cancel" }).click();
  await expect(page).toHaveURL(openPage);
  await expect(
    page.getByRole("button", { name: "Register", exact: true }),
  ).toBeVisible();
  expect(await registrations()).toHaveLength(0);
});

test("someone who never paid can't pick teammates", async ({
  page,
  signIn,
}) => {
  await signIn(people.unpaid);
  await page.goto(`${openPage}/register`);
  await expect(page.getByText("You can't choose teammates yet")).toBeVisible();
});

test("a closed tournament has no Register button", async ({ page, signIn }) => {
  await signIn(member);
  await page.goto(`/tournaments/${tournaments.closed.id}`);
  await expect(
    page.getByRole("heading", { name: tournaments.closed.title }).first(),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Register", exact: true }),
  ).toHaveCount(0);
});

test("a visitor who tries to register is sent to sign in", async ({ page }) => {
  await page.goto(`${openPage}/register`);
  await expect(page).toHaveURL(/\/login/);
});
