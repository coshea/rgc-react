import { expect, expectNoSidewaysScroll, test } from "../fixtures.ts";
import { fullName, people } from "../people.ts";

const DIRECTORY = "/membership/member-directory";

for (const [label, person] of [
  ["a paid member", people.member],
  ["a member who paid years ago", people.lapsed],
] as const) {
  test(`${label} can see the directory`, async ({ page, signIn }) => {
    await signIn(person);
    await page.goto(DIRECTORY);
    const list = page.getByRole("navigation", { name: "Members" });
    await expect(list.getByText(/Bunker/)).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
}

test("someone who never paid sees a notice, not members", async ({
  page,
  signIn,
}) => {
  await signIn(people.unpaid);
  await page.goto(DIRECTORY);
  await expect(page.getByText("For paid members")).toBeVisible();
  await expect(page.getByText(/Bunker/)).toHaveCount(0);
});

test("admins can open the admin dashboard", async ({ page, signIn }) => {
  await signIn(people.admin);
  await page.goto("/admin/dashboard?tab=members");
  await expect(
    page.getByRole("heading", { name: "Admin Dashboard" }),
  ).toBeVisible();
  await expect(page.getByText(fullName(people.teammate)).first()).toBeVisible();
  await expectNoSidewaysScroll(page);
});

for (const [label, person] of [
  ["a member", people.member],
  ["someone with only the old admin flag", people.oldFlag],
] as const) {
  test(`${label} can't open admin pages`, async ({ page, signIn }) => {
    await signIn(person);
    for (const path of ["/admin/dashboard", "/tournaments/new"]) {
      await page.goto(path);
      await expect(page).toHaveURL("/");
    }
  });
}
