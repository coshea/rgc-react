import { expect, expectNoSidewaysScroll, test } from "../fixtures.ts";
import { tournaments } from "../seed.ts";

const pages: [path: string, text: string | RegExp][] = [
  ["/", /Ridgefield Golf Club/i],
  [`/tournaments/${tournaments.open.id}`, tournaments.open.title],
  ["/announcements", "Welcome to the demo club"],
  ["/membership", /membership/i],
  ["/policies", /policies/i],
  ["/contact", /contact/i],
];

for (const [path, text] of pages) {
  test(`a visitor can open ${path}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("main").getByText(text).first()).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
}

test("a visitor sees the season's tournaments", async ({ page }) => {
  await page.goto("/tournaments");
  // Phone and desktop have their own list; the other one is hidden.
  await expect(
    page
      .getByText(/^Demo /)
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  await expectNoSidewaysScroll(page);
});
