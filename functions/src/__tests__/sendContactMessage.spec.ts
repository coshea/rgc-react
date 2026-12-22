import { describe, expect, it } from "vitest";

import {
  buildContactEmail,
  CONTACT_MESSAGES_PER_HOUR,
  nextRateWindow,
  parseContactMessage,
  send_contact_message,
} from "../sendContactMessage";

const valid = { name: "Pat Doe", email: "pat@example.com", message: "Hello" };

describe("send_contact_message", () => {
  it("rejects calls without an App Check token", async () => {
    const res = await new Promise<{ status: number; body: unknown }>(
      (resolve) => {
        let status = 200;
        const res = {
          status(code: number) {
            status = code;
            return res;
          },
          send(body: unknown) {
            resolve({ status, body });
            return res;
          },
          setHeader: () => undefined,
          getHeader: () => undefined,
          on: () => undefined,
        };
        const headers: Record<string, string> = {
          "content-type": "application/json",
        };
        const req = {
          method: "POST",
          headers,
          header: (name: string) => headers[name.toLowerCase()],
          body: { data: valid },
          on: () => undefined,
        };
        void send_contact_message(req as never, res as never);
      },
    );
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ error: { status: "UNAUTHENTICATED" } });
  });
});

describe("parseContactMessage", () => {
  it("trims fields and keeps the name on one line", () => {
    expect(
      parseContactMessage({ ...valid, name: " Pat\r\nBcc: x ", message: " Hi " }),
    ).toEqual({ name: "Pat Bcc: x", email: "pat@example.com", message: "Hi" });
  });

  it.each([
    ["missing data", null],
    ["blank message", { ...valid, message: "  " }],
    ["non-string name", { ...valid, name: 5 }],
    ["bad email", { ...valid, email: "pat" }],
    ["two addresses", { ...valid, email: "a@b.com,c@d.com" }],
    ["long message", { ...valid, message: "x".repeat(5001) }],
  ])("rejects %s", (_label, data) => {
    expect(() => parseContactMessage(data)).toThrow(/Invalid/);
  });
});

describe("buildContactEmail", () => {
  it("sends plain text to the club with the visitor as reply-to", () => {
    const email = buildContactEmail({ ...valid, message: "<b>Hi</b>" });
    expect(email.to).toEqual(["RidgefieldCTGolfClub@gmail.com"]);
    expect(email.reply_to).toBe("pat@example.com");
    expect(email.text).toContain("<b>Hi</b>");
    expect(email).not.toHaveProperty("html");
  });
});

describe("nextRateWindow", () => {
  const now = 10_000_000;

  it("starts a window, counts up, then blocks at the cap", () => {
    expect(nextRateWindow(undefined, now)).toEqual({ windowStart: now, count: 1 });
    expect(nextRateWindow({ windowStart: now, count: 1 }, now + 5)).toEqual({
      windowStart: now,
      count: 2,
    });
    expect(
      nextRateWindow({ windowStart: now, count: CONTACT_MESSAGES_PER_HOUR }, now),
    ).toBeNull();
  });

  it("resets after an hour", () => {
    const later = now + 60 * 60 * 1000;
    expect(
      nextRateWindow({ windowStart: now, count: CONTACT_MESSAGES_PER_HOUR }, later),
    ).toEqual({ windowStart: later, count: 1 });
  });
});
