import type { Page } from "@playwright/test";

import { expect, expectNoSidewaysScroll, test } from "../../fixtures.ts";
import { fullName, people } from "../../people.ts";
import { readCollection, readDocument, tournaments } from "../../seed.ts";

const { admin } = people;
const openPath = `tournaments/${tournaments.open.id}`;

/** The admin buttons are behind a toggle. */
async function clickAdminButton(page: Page, name: RegExp) {
  await page.getByRole("button", { name: "Toggle admin actions" }).click();
  await page.getByRole("button", { name }).click();
}

test("an admin creates a tournament", async ({ page, signIn }) => {
  await signIn(admin);
  await page.goto("/tournaments/new");

  // Missing details are pointed out, not saved.
  await page.getByRole("button", { name: "Create Tournament" }).click();
  await expect(page).toHaveURL("/tournaments/new");

  await page
    .getByRole("textbox", { name: "Tournament Title" })
    .fill("Demo Spring Opener");
  await page
    .getByRole("spinbutton", { name: "month, Tournament Date" })
    .click();
  await page.keyboard.type("05152031");
  await page
    .getByRole("textbox", { name: "Description", exact: true })
    .fill("First event of the season.");
  await expect(page.getByRole("textbox", { name: "URL Slug" })).toHaveValue(
    "2031-demo-spring-opener",
  );
  await expect(page.getByText(/available/i).first()).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Create Tournament" }).click();

  await expect(page).toHaveURL("/tournaments/2031-demo-spring-opener/edit");
  expect(
    await readDocument("tournaments/2031-demo-spring-opener"),
  ).toMatchObject({
    title: "Demo Spring Opener",
    // Tournament dates are date-only: midnight UTC, never local time.
    date: "2031-05-15T00:00:00Z",
  });
});

test("an admin edits a tournament", async ({ page, signIn }) => {
  await signIn(admin);
  await page.goto(`/${openPath}`);
  await clickAdminButton(page, /^Edit tournament/);
  const before = await readDocument(openPath);

  const title = page.getByRole("textbox", { name: "Tournament Title" });
  await expect(title).toHaveValue(tournaments.open.title);
  await title.fill("Demo Renamed Scramble");
  await page.getByRole("button", { name: "Save Changes" }).click();
  await expect
    .poll(async () => (await readDocument(openPath))?.title)
    .toBe("Demo Renamed Scramble");
  // Saving must not shift the date-only date.
  expect((await readDocument(openPath))?.date).toBe(before?.date);
});

test("an admin deletes a tournament", async ({ page, signIn }) => {
  await signIn(admin);
  await page.goto(`/${openPath}`);
  await clickAdminButton(page, /^Delete tournament/);
  expect(await readDocument(openPath)).toBeDefined();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect.poll(() => readDocument(openPath)).toBeUndefined();
});

test("an admin publishes an announcement", async ({ page, signIn }) => {
  await signIn(admin);
  await page.goto("/announcements/new");
  await page.getByRole("textbox", { name: /^Title/ }).fill("Course is open");
  await page
    .getByRole("textbox", { name: /Write your content/ })
    .fill("See you on the first tee.");
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page).toHaveURL("/announcements");
  await expect(page.getByText("Course is open").first()).toBeVisible();

  const posts = await readCollection("blogPosts");
  expect(posts.filter((p) => p.title === "Course is open")).toMatchObject([
    { status: "published", authorId: admin.uid },
  ]);
});

test("an admin edits a policy", async ({ page, signIn }) => {
  await signIn(admin);
  await page.goto("/admin/policies/local-rules/edit");
  await page.getByRole("textbox", { name: "Title" }).fill("Demo Local Rules");
  await page.getByRole("textbox").last().fill("Play it as it lies.");
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Save Policy" }).click();
  await expect(page.getByText("Success").first()).toBeVisible();
  await page.goto("/policies/local-rules");
  await expect(page.getByText("Play it as it lies.")).toBeVisible();
});

test("an admin registers a team for other members", async ({
  page,
  signIn,
}) => {
  await signIn(admin);
  await page.goto(`/${openPath}/edit`);
  await page.getByRole("button", { name: "Add Registration" }).click();
  const leader = page.getByRole("combobox", { name: /leader/i });
  const second = page.getByRole("combobox", { name: /teammate 2/i });
  await expect(leader).toBeVisible();
  if (!(await second.isVisible())) {
    await page.getByRole("button", { name: "Add Teammate" }).click();
  }
  for (const [box, person] of [
    [leader, people.member],
    [second, people.teammate],
  ] as const) {
    await box.click();
    await box.fill(person.firstName);
    await expect(
      page.getByRole("option", { name: fullName(person) }),
    ).toBeVisible();
    await box.press("ArrowDown");
    await box.press("Enter");
    await expect(box).toHaveValue(fullName(person));
  }
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect
    .poll(() => readCollection(`${openPath}/registrations`))
    .toMatchObject([
      { team: [{ id: people.member.uid }, { id: people.teammate.uid }] },
    ]);
});
