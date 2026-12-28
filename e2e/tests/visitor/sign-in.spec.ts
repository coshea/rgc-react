import type { Page } from "@playwright/test";

import { expect, expectNoSidewaysScroll, test } from "../../fixtures.ts";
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

/** What the Auth emulator accepts as a token from the Admin SDK. */
function customToken(uid: string): string {
  const part = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const account = "test@demo-rgc.iam.gserviceaccount.com";
  return `${part({ alg: "none", typ: "JWT" })}.${part({
    uid,
    iss: account,
    sub: account,
    aud: "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit",
    iat: now,
    exp: now + 3600,
  })}.`;
}

test("signs in to the home screen app with an emailed code", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "standalone", { value: true });
  });
  // Cloud Functions don't run in these tests; signInCode.spec.ts covers them.
  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
  };
  await page.route("**/us-central1/request_sign_in_code", (route) =>
    route.fulfill({ headers: cors, json: { result: { ok: true } } }),
  );
  await page.route("**/us-central1/verify_sign_in_code", (route) => {
    if (route.request().method() === "OPTIONS") {
      return route.fulfill({ status: 204, headers: cors });
    }
    const { data } = route.request().postDataJSON() as {
      data: { email: string; code: string };
    };
    expect(data.email).toBe(people.member.email);
    return data.code === "123456"
      ? route.fulfill({
          headers: cors,
          json: { result: { token: customToken(people.member.uid) } },
        })
      : route.fulfill({
          status: 400,
          headers: cors,
          json: {
            error: {
              status: "FAILED_PRECONDITION",
              message: "no",
              details: { reason: "wrong-code" },
            },
          },
        });
  });

  await page.goto("/login");
  await page.getByLabel("Email Address").fill(people.member.email);
  await page.getByRole("button", { name: "Email Me a Code" }).click();
  await expect(page.getByText(people.member.email)).toBeVisible();
  await expectNoSidewaysScroll(page);

  // The member goes to their mail app, and iOS closes this one meanwhile.
  await page.reload();
  const code = page.getByRole("textbox", { name: "6-digit code" });
  await code.pressSequentially("999999");
  await expect(page.getByRole("alert")).toContainText("isn't right");

  await code.pressSequentially("123456");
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
