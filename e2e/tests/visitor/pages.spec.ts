import { expect, expectNoSidewaysScroll, test } from "../../fixtures.ts";
import { fullName, people } from "../../people.ts";
import { tournaments } from "../../seed.ts";

const pages: [path: string, text: string | RegExp][] = [
  ["/", "Latest News"],
  ["/about", /Ridgefield/],
  ["/tournaments", /^Demo /],
  [`/tournaments/${tournaments.open.id}`, tournaments.open.title],
  [`/tournaments/${tournaments.finished.id}`, tournaments.finished.title],
  ["/money-list", "Money List"],
  ["/past-champions", fullName(people.board)],
  ["/announcements", "Welcome to the demo club"],
  ["/announcements/welcome", "Made-up news for testing."],
  ["/membership", "Membership & Annual Dues"],
  ["/policies", /policies/i],
  ["/contact", "Contact Us"],
  ["/terms", /terms/i],
  ["/privacy", /privacy/i],
  ["/cookies", /cookie/i],
  ["/signup", "Create an account"],
  ["/no-such-page", /not found|404/i],
];

for (const [path, text] of pages) {
  test(`a visitor can open ${path}`, async ({ page }) => {
    await page.goto(path);
    await expect(
      page.getByRole("main").getByText(text).filter({ visible: true }).first(),
    ).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
}

test("a visitor is asked to sign in before registering", async ({ page }) => {
  await page.goto(`/tournaments/${tournaments.open.id}`);
  await expect(page.getByText("Sign in required to register.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Register", exact: true }),
  ).toBeDisabled();
  await page.goto(`/tournaments/${tournaments.open.id}/register`);
  await expect(page).toHaveURL(/\/login/);
});

test("a visitor can't open member or admin pages", async ({ page }) => {
  for (const path of [
    "/board",
    "/find-a-game",
    `/profile/${people.member.uid}`,
    "/settings/notifications",
  ]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/login/);
  }
  for (const path of [
    "/admin/dashboard",
    "/admin/notifications",
    "/tournaments/new",
    `/tournaments/${tournaments.open.id}/edit`,
    "/announcements/new",
  ]) {
    await page.goto(path);
    await expect(page, path).toHaveURL("/");
  }
});

test("a visitor sees no members in the directory", async ({ page }) => {
  await page.goto("/membership/member-directory");
  await page.waitForLoadState("networkidle");
  await expect(page.getByText(people.teammate.lastName)).toHaveCount(0);
  await expect(page.getByText(people.teammate.email)).toHaveCount(0);
});

test("a visitor sees no admin buttons", async ({ page }) => {
  for (const path of [
    `/tournaments/${tournaments.open.id}`,
    "/tournaments",
    "/announcements",
  ]) {
    await page.goto(path);
    await expect(
      page.getByText(/demo/i).filter({ visible: true }).first(),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /admin|new tournament|new post/i }),
    ).toHaveCount(0);
  }
});
