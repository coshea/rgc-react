import {
  expect,
  test,
  type BrowserContext,
  type Page,
} from "@playwright/test";

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    if (location.protocol.startsWith("http")) {
      localStorage.setItem("rgc.cookieConsent", "rejected");
    }
  });
});

/** Paths saved by the service worker, by kind. */
function savedPaths(page: Page, kind: "rgc-app-shell" | "rgc-static") {
  return page.evaluate(async (prefix) => {
    const names = (await caches.keys()).filter((n) => n.startsWith(prefix));
    const keys = await Promise.all(
      names.map(async (n) => (await caches.open(n)).keys()),
    );
    return keys.flat().map((request) => new URL(request.url).pathname);
  }, kind);
}

/** Opens the home page once and waits for its files to be saved. */
async function visitOnce(page: Page) {
  await page.goto("/");
  await expect
    .poll(
      async () => {
        const saved = await savedPaths(page, "rgc-static");
        return ["index", "tournaments", "tournament-detail", "profile"].filter(
          (name) =>
            !saved.some((p) => new RegExp(`/${name}-[\\w-]{8}\\.js$`).test(p)),
        );
      },
      { message: "files not saved yet", timeout: 30_000 },
    )
    .toEqual([]);
}

/** Offline, without the browser's own cache, which it may drop at any time. */
async function goOffline(context: BrowserContext, page: Page) {
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.clearBrowserCache");
  // While attached, this session keeps navigator.onLine at true.
  await cdp.detach();
  await context.setOffline(true);
}

test("pages open offline after a single visit", async ({ context, page }) => {
  await visitOnce(page);
  await goOffline(context, page);

  await page.goto("/");
  await expect(page.getByText("You're offline")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Past Champions" }),
  ).toBeVisible();

  await page.goto("/tournaments");
  await expect(
    page.getByRole("heading", { name: "Tournaments" }).first(),
  ).toBeVisible();

  await page.goto("/profile");
  await expect(
    page.getByRole("heading", { name: "Profile Information" }),
  ).toBeVisible();

  // Not saved ahead of time, so it says so instead of failing.
  await page.goto("/money-list");
  await expect(
    page.getByText("This page isn't saved on this device yet"),
  ).toBeVisible();
});

test("saves one copy of the page, however many are visited", async ({
  page,
}) => {
  await visitOnce(page);
  for (const path of ["/about", "/tournaments?source=pwa", "/preview.png"]) {
    await page.goto(path);
  }
  await page.goto("/contact");

  expect((await savedPaths(page, "rgc-app-shell")).sort()).toEqual([
    "/",
    "/apple-touch-icon.png",
    "/pwa-192.png",
    "/pwa-512.png",
    "/rgc_fav.png",
  ]);
});

test("keeps the last working copy when a new one can't be saved in full", async ({
  context,
  page,
}) => {
  await visitOnce(page);

  // A new deploy whose script can't be fetched: the server answers with HTML.
  await context.route(
    (url) => url.pathname === "/about",
    (route) =>
      route.fulfill({
        contentType: "text/html",
        body: '<p>New build</p><script type="module" src="/assets/index-missing1.js"></script>',
      }),
  );
  const missing = context.waitForEvent("response", (r) =>
    r.url().endsWith("/assets/index-missing1.js"),
  );
  await page.goto("/about");
  await expect(page.getByText("New build")).toBeVisible();
  await missing;
  expect(await savedPaths(page, "rgc-static")).not.toContain(
    "/assets/index-missing1.js",
  );

  await goOffline(context, page);
  await page.goto("/");
  await expect(page.getByText("You're offline")).toBeVisible();
});
