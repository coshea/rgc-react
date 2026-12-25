import { expect, expectNoSidewaysScroll, test } from "../../fixtures.ts";
import { fullName, people } from "../../people.ts";
import { readCollection, readDocument, tournaments } from "../../seed.ts";

const { admin, teammate, unpaid } = people;

const sections: [tab: string, text: string | RegExp][] = [
  ["overview", "Total Members"],
  ["members", fullName(teammate)],
  ["payments", fullName(teammate)],
  ["membership", "Full Membership Price"],
  // The section lists this year only.
  ["tournaments", tournaments.finished.title],
  ["wrapped", /season wrapped/i],
  ["notifications", "Compose & Send"],
  ["popup", "New popup"],
];

test("every dashboard section opens", async ({ page, signIn }) => {
  await signIn(admin);
  for (const [tab, text] of sections) {
    await test.step(tab, async () => {
      await page.goto(`/admin/dashboard?tab=${tab}`);
      await expect(
        page
          .getByRole("region")
          .getByText(text)
          .filter({ visible: true })
          .first(),
      ).toBeVisible();
      await expectNoSidewaysScroll(page);
    });
  }
});

test("an admin records a check payment", async ({ page, signIn }) => {
  await signIn(admin);
  await page.goto("/admin/dashboard?tab=payments");
  // The search starts working once the members have loaded.
  await expect(
    page.getByText(fullName(teammate)).filter({ visible: true }).first(),
  ).toBeVisible();
  const search = page.getByRole("combobox", { name: "Search member" });
  await search.click();
  await search.fill(unpaid.firstName);
  await expect(
    page.getByRole("option", { name: new RegExp(fullName(unpaid)) }),
  ).toBeVisible();
  await search.press("ArrowDown");
  await search.press("Enter");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Submit 1 payment by check" }).click();
  await expect(page.getByText("Payments recorded").first()).toBeVisible();

  const payments = await readCollection("memberPayments");
  expect(payments.filter((p) => p.userId === unpaid.uid)).toMatchObject([
    { status: "confirmed", method: "check", amount: 100 },
  ]);
  // This is what opens the member directory to them.
  expect(await readDocument(`users/${unpaid.uid}`)).toMatchObject({
    membershipType: "full",
    lastPaidYear: new Date().getFullYear(),
  });
});

test("an admin changes the membership price", async ({ page, signIn }) => {
  await signIn(admin);
  await page.goto("/admin/dashboard?tab=membership");
  await page.getByLabel("Full Membership Price").fill("120");
  await page.getByRole("button", { name: /^Save/ }).click();
  await expect
    .poll(async () => {
      const settings = await readDocument("config/membershipSettings");
      return settings?.fullMembershipPrice;
    })
    .toBe(120);
});

test("an admin publishes a home popup", async ({ page, signIn, isMobile }) => {
  await signIn(admin);
  await page.goto("/admin/dashboard?tab=popup");
  await page.getByRole("button", { name: "New popup" }).first().click();
  const picker = page.getByRole("dialog", { name: "Start from a template" });
  await picker.getByRole("option", { name: /^Welcome/ }).click();
  // On phones a tap uses the template; larger screens preview it first.
  if (!isMobile) {
    await picker.getByRole("button", { name: "Use template" }).click();
  }
  await expect(picker).toBeHidden();
  await page.getByRole("textbox", { name: "Title" }).fill("Hello demo golfer");
  await page.getByRole("button", { name: "Publish" }).click();
  await expect
    .poll(() => readCollection("homePopups"))
    .toMatchObject([
      { title: "Hello demo golfer", status: "published", audience: "visitors" },
    ]);
});
