import { expect, expectNoSidewaysScroll, test } from "../../fixtures.ts";
import { people } from "../../people.ts";

test("a member changes their phone number", async ({
  page,
  signIn,
  isMobile,
}) => {
  await signIn(people.member);
  await page.goto("/profile/edit");
  const phone = page.getByRole("textbox", { name: /^Phone/ });
  // Phones show a list of settings that open one at a time; larger screens
  // show one form.
  const openPhoneSetting = async () => {
    if (isMobile) await page.getByRole("button", { name: /^Phone/ }).click();
  };

  await expectNoSidewaysScroll(page);
  await openPhoneSetting();
  await expect(phone).toHaveValue(/0101$/);
  await phone.fill("(203) 555-0188");
  await page.getByRole("button", { name: /^Save/ }).click();
  await expect(page.getByText(/saved|updated/i).first()).toBeVisible();

  await page.goto("/profile/edit");
  await openPhoneSetting();
  await expect(phone).toHaveValue(/0188$/);
});
