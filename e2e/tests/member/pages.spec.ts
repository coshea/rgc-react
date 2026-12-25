import { expect, expectNoSidewaysScroll, test } from "../../fixtures.ts";
import { fullName, people } from "../../people.ts";
import { readCollection, readDocument, tournaments } from "../../seed.ts";

const { member, teammate, lapsed, unpaid, board, oldFlag } = people;
const DIRECTORY = "/membership/member-directory";

const pages: [path: string, text: string | RegExp][] = [
  ["/", "Latest News"],
  ["/tournaments", /^Demo /],
  ["/money-list", fullName(teammate)],
  [`/profile/${teammate.uid}`, fullName(teammate)],
  ["/profile/edit", /profile/i],
  ["/board", fullName(board)],
  ["/find-a-game", fullName(teammate)],
  ["/settings/notifications", "Tournament Registration"],
  ["/membership", "Membership & Annual Dues"],
];

for (const [path, text] of pages) {
  test(`a member can open ${path}`, async ({ page, signIn }) => {
    await signIn(member);
    await page.goto(path);
    await expect(
      page.getByRole("main").getByText(text).filter({ visible: true }).first(),
    ).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
}

for (const [label, person] of [
  ["a paid member", member],
  ["a member who paid years ago", lapsed],
] as const) {
  test(`${label} can look someone up in the directory`, async ({
    page,
    signIn,
    isMobile,
  }) => {
    await signIn(person);
    await page.goto(DIRECTORY);
    await page.getByRole("searchbox").fill("bunker");
    const list = page.getByRole("navigation", { name: "Members" });
    await expect(list.getByRole("link").first()).toContainText(
      fullName(teammate),
    );
    await expect(list.getByText(fullName(board))).toHaveCount(0);
    // Phones have call and email buttons in the list; larger screens open a
    // contact card beside it.
    if (isMobile) {
      await expect(
        page.getByRole("link", { name: `Email ${fullName(teammate)}` }),
      ).toHaveAttribute("href", `mailto:${teammate.email}`);
    } else {
      await list.getByRole("link").first().click();
      await expect(page.getByText(teammate.email).first()).toBeVisible();
    }
    await expect(
      page.getByRole("button", { name: /edit member|delete member/i }),
    ).toHaveCount(0);
    await expectNoSidewaysScroll(page);
  });
}

test("someone who never paid sees a notice, not members", async ({
  page,
  signIn,
}) => {
  await signIn(unpaid);
  await page.goto(DIRECTORY);
  await expect(page.getByText("For paid members")).toBeVisible();
  await expect(page.getByText(teammate.lastName)).toHaveCount(0);
});

test("a member changes a notification setting", async ({ page, signIn }) => {
  await signIn(member);
  await page.goto("/settings/notifications");
  const setting = page.getByRole("switch", { name: "Email: Announcements" });
  await expect(setting).toBeChecked();
  await setting.press("Space");
  await expect(setting).not.toBeChecked();
  await page.getByRole("button", { name: "Save Changes" }).click();
  await expect
    .poll(async () => {
      const profile = await readDocument(`users/${member.uid}`);
      return profile?.notificationPreferences;
    })
    .toMatchObject({ emailGeneralAnnouncements: false });
});

test("a member posts a game, then deletes it", async ({ page, signIn }) => {
  const mine = async () =>
    (await readCollection("findAGame")).filter((p) => p.ownerId === member.uid);

  await signIn(member);
  await page.goto("/find-a-game");
  await page.getByRole("button", { name: "New Post" }).click();
  const dialog = page.getByRole("dialog");
  // Year first: a date that is briefly in the past snaps back to today.
  await dialog.getByRole("spinbutton", { name: /^year/ }).click();
  await page.keyboard.type(`${new Date().getFullYear() + 1}`);
  await dialog.getByRole("spinbutton", { name: /^month/ }).click();
  await page.keyboard.type("0615");
  await expectNoSidewaysScroll(page);
  await dialog.getByRole("button", { name: "Post", exact: true }).click();
  await expect.poll(mine).toHaveLength(1);
  expect((await mine())[0].date).toBe(`${new Date().getFullYear() + 1}-06-15`);

  // Only their own post has a delete button.
  await page.getByRole("button", { name: "Delete post" }).click();
  await expect.poll(mine).toHaveLength(0);
});

test("a member can't delete someone else's Find a Game post", async ({
  page,
  signIn,
}) => {
  await signIn(member);
  await page.goto("/find-a-game");
  await expect(page.getByText(fullName(teammate)).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /delete/i })).toHaveCount(0);
  expect(await readCollection("findAGame")).toHaveLength(1);
});

for (const [label, person] of [
  ["a member", member],
  ["someone with only the old admin flag", oldFlag],
] as const) {
  test(`${label} can't use admin pages or buttons`, async ({
    page,
    signIn,
  }) => {
    await signIn(person);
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
    await page.goto(`/tournaments/${tournaments.open.id}`);
    await expect(
      page.getByRole("button", { name: "Register", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /admin/i })).toHaveCount(0);
  });
}

test("a board member can open the admin dashboard", async ({
  page,
  signIn,
}) => {
  await signIn(board);
  await page.goto("/admin/dashboard?tab=payments");
  await expect(
    page.getByText(fullName(teammate)).filter({ visible: true }).first(),
  ).toBeVisible();
  await page.goto("/tournaments/new");
  await expect(page).toHaveURL("/");
});
