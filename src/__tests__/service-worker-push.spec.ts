import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

/** Runs the service worker file and sends it a push message. */
async function receivePush(payload: object) {
  const listeners = new Map<string, (event: object) => void>();
  const showNotification = vi.fn().mockResolvedValue(undefined);
  const worker = {
    addEventListener: (type: string, listener: (event: object) => void) =>
      listeners.set(type, listener),
    navigator: { userAgent: "Android Chrome/140" },
    clients: { matchAll: async () => [] },
    registration: { showNotification },
  };
  const source = readFileSync(
    resolve("public/firebase-messaging-sw.js"),
    "utf8",
  );
  new Function("self", source)(worker);

  let done: Promise<unknown> = Promise.resolve();
  listeners.get("push")?.({
    data: { json: () => payload },
    waitUntil: (work: Promise<unknown>) => (done = work),
  });
  await done;
  return showNotification;
}

describe("push notifications", () => {
  it.each([
    [
      "current",
      { web_push: 8030, notification: { title: "Bracket posted", body: "Hi" } },
    ],
    ["older", { data: { title: "Bracket posted", body: "Hi" } }],
  ])("show the club's icons (%s format)", async (_label, payload) => {
    const showNotification = await receivePush(payload);
    expect(showNotification).toHaveBeenCalledExactlyOnceWith(
      "Bracket posted",
      expect.objectContaining({
        body: "Hi",
        icon: "/rgc_fav.png",
        badge: "/notification-badge.png",
      }),
    );
    // A missing file would be answered with the home page, not an error.
    const { icon, badge } = showNotification.mock.calls[0][1];
    for (const path of [icon, badge]) {
      expect(existsSync(resolve(`public${path}`))).toBe(true);
    }
  });
});
