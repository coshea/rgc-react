import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { docs, auth, sent, resend } = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  auth: {
    getUserByEmail: vi.fn(),
    updateUser: vi.fn(),
    revokeRefreshTokens: vi.fn(),
    createCustomToken: vi.fn(),
  },
  sent: [] as { to: string[]; subject: string; text: string }[],
  resend: { fails: false },
}));

vi.mock("firebase-admin", () => {
  const ref = (path: string) => ({
    path,
    update: async (data: object) => {
      docs.set(path, { ...docs.get(path), ...data });
    },
  });
  type Ref = ReturnType<typeof ref>;
  const db = {
    doc: ref,
    runTransaction: async <T>(run: (tx: unknown) => Promise<T>): Promise<T> =>
      run({
        get: async (r: Ref) => ({ data: () => docs.get(r.path) }),
        set: (r: Ref, data: Record<string, unknown>) => docs.set(r.path, data),
        update: (r: Ref, data: object) =>
          docs.set(r.path, { ...docs.get(r.path), ...data }),
      }),
  };
  return { firestore: () => db, auth: () => auth };
});

vi.mock("../resendConfig", () => ({
  RESEND_API_KEY: { name: "RESEND_API_KEY", value: () => "test-key" },
}));

vi.mock("../resendBatch", () => ({
  RESEND_EMAILS_URL: "https://resend.invalid",
  postToResend: async (_url: string, _key: string, body: (typeof sent)[0]) => {
    if (resend.fails) throw new Error("Resend is down");
    sent.push(body);
  },
}));

import {
  CODES_PER_EMAIL_PER_HOUR,
  CODES_PER_HOUR,
  MAX_TRIES_PER_CODE,
  buildCodeEmail,
  generateCode,
  parseCode,
  parseEmail,
  request_sign_in_code,
  verify_sign_in_code,
} from "../signInCode";

const EMAIL = "pat@example.com";
const MINUTE = 60_000;
const member = {
  uid: "pat",
  disabled: false,
  emailVerified: true,
  providerData: [{ providerId: "password" }],
};

const requestCode = (email = EMAIL) =>
  request_sign_in_code.run({ data: { email } } as never);
const verify = (code: string, email = EMAIL) =>
  verify_sign_in_code.run({ data: { email, code } } as never);
const lastCode = () => sent.at(-1)?.text.match(/\d{6}/u)?.[0] ?? "";
const wrong = (code: string) => (code === "000000" ? "000001" : "000000");
const refusedWith = (reason: string) => ({ details: { reason } });

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-06-01T12:00:00Z") });
  docs.clear();
  sent.length = 0;
  resend.fails = false;
  vi.resetAllMocks();
  auth.getUserByEmail.mockImplementation(async (email: string) => {
    if (email === EMAIL) return member;
    throw Object.assign(new Error("none"), { code: "auth/user-not-found" });
  });
  auth.createCustomToken.mockImplementation(async (uid) => `token-${uid}`);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("signing in", () => {
  it("emails a code that signs in to the existing account", async () => {
    await requestCode(" Pat@Example.com ");
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toEqual([EMAIL]);
    await expect(verify(lastCode())).resolves.toEqual({ token: "token-pat" });
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("never stores the code or the email as they are", async () => {
    await requestCode();
    const stored = JSON.stringify([...docs]);
    expect(stored).not.toContain(lastCode());
    expect(stored).not.toContain(EMAIL);
  });

  it("accepts a code only once", async () => {
    await requestCode();
    const code = lastCode();
    await verify(code);
    await expect(verify(code)).rejects.toMatchObject(
      refusedWith("expired-code"),
    );
    expect(auth.createCustomToken).toHaveBeenCalledOnce();
  });

  it("refuses a code after 10 minutes", async () => {
    await requestCode();
    vi.advanceTimersByTime(10 * MINUTE);
    await expect(verify(lastCode())).rejects.toMatchObject(
      refusedWith("expired-code"),
    );
  });

  it("allows a mistake, then stops after five wrong tries", async () => {
    await requestCode();
    const code = lastCode();
    for (let i = 1; i < MAX_TRIES_PER_CODE; i++) {
      await expect(verify(wrong(code))).rejects.toMatchObject(
        refusedWith("wrong-code"),
      );
    }
    await expect(verify(wrong(code))).rejects.toMatchObject(
      refusedWith("expired-code"),
    );
    // Even the right one no longer works.
    await expect(verify(code)).rejects.toMatchObject(
      refusedWith("expired-code"),
    );
    expect(auth.createCustomToken).not.toHaveBeenCalled();
  });

  it("accepts the right code after a mistake", async () => {
    await requestCode();
    await verify(wrong(lastCode())).catch(() => undefined);
    await expect(verify(lastCode())).resolves.toEqual({ token: "token-pat" });
  });

  it("replaces the earlier code when a new one is sent", async () => {
    await requestCode();
    const first = lastCode();
    vi.advanceTimersByTime(MINUTE);
    await requestCode();
    // One in a million: the two codes are the same.
    if (lastCode() !== first) {
      await expect(verify(first)).rejects.toMatchObject(
        refusedWith("wrong-code"),
      );
    }
    await expect(verify(lastCode())).resolves.toEqual({ token: "token-pat" });
  });
});

describe("limits", () => {
  it("makes you wait a minute between codes", async () => {
    await requestCode();
    await expect(requestCode()).rejects.toMatchObject(refusedWith("too-soon"));
    vi.advanceTimersByTime(MINUTE);
    await expect(requestCode()).resolves.toEqual({ ok: true });
  });

  it("sends an email five codes an hour, even after signing in", async () => {
    for (let i = 0; i < CODES_PER_EMAIL_PER_HOUR; i++) {
      await requestCode();
      await verify(lastCode());
      vi.advanceTimersByTime(MINUTE);
    }
    await expect(requestCode()).rejects.toMatchObject(
      refusedWith("too-many-codes"),
    );
    vi.advanceTimersByTime(60 * MINUTE);
    await expect(requestCode()).resolves.toEqual({ ok: true });
  });

  it("caps codes across all emails", async () => {
    docs.set("rateLimits/signInCodes", {
      windowStart: Date.now(),
      count: CODES_PER_HOUR,
    });
    await expect(requestCode()).rejects.toMatchObject(
      refusedWith("too-many-codes"),
    );
    expect(sent).toHaveLength(0);
  });

  it("lets you ask again at once when the email couldn't be sent", async () => {
    resend.fails = true;
    await expect(requestCode()).rejects.toMatchObject({ code: "unavailable" });
    resend.fails = false;
    await expect(requestCode()).resolves.toEqual({ ok: true });
  });
});

describe("accounts", () => {
  it("answers the same for an email without an account, but sends nothing", async () => {
    const other = "nobody@example.com";
    await expect(requestCode(other)).resolves.toEqual({ ok: true });
    expect(sent).toHaveLength(0);
    await expect(requestCode(other)).rejects.toMatchObject(
      refusedWith("too-soon"),
    );
    await expect(verify("123456", other)).rejects.toMatchObject({
      code: "failed-precondition",
    });
    expect(auth.createCustomToken).not.toHaveBeenCalled();
  });

  it("sends nothing to a disabled account", async () => {
    auth.getUserByEmail.mockResolvedValue({ ...member, disabled: true });
    await expect(requestCode()).resolves.toEqual({ ok: true });
    expect(sent).toHaveLength(0);
  });

  it("replaces a password set by someone who never proved they own the email", async () => {
    auth.getUserByEmail.mockResolvedValue({ ...member, emailVerified: false });
    await requestCode();
    await verify(lastCode());
    expect(auth.updateUser).toHaveBeenCalledWith("pat", {
      emailVerified: true,
      password: expect.stringMatching(/^[\w-]{43}$/u),
    });
    expect(auth.revokeRefreshTokens).toHaveBeenCalledWith("pat");
  });
});

describe("input", () => {
  it.each([
    null,
    {},
    { email: 5 },
    { email: "pat" },
    { email: "a@b.co,c@d.co" },
  ])("rejects a bad email: %j", (data) => {
    expect(() => parseEmail(data)).toThrow(/Invalid email/);
  });

  it.each([null, {}, { code: 123456 }, { code: "12345" }, { code: "12345a" }])(
    "rejects a bad code: %j",
    (data) => {
      expect(() => parseCode(data)).toThrow(/Invalid code/);
    },
  );

  it("always makes six digits", () => {
    for (let i = 0; i < 200; i++) expect(generateCode()).toMatch(/^\d{6}$/);
  });

  it("puts the code in the subject, where it shows in notifications", () => {
    expect(buildCodeEmail(EMAIL, "012345").subject).toMatch(/^012345 /);
  });
});

describe("App Check", () => {
  it.each([
    ["request_sign_in_code", request_sign_in_code],
    ["verify_sign_in_code", verify_sign_in_code],
  ])("%s refuses calls without a token", async (_name, fn) => {
    const status = await new Promise<number>((resolve) => {
      let code = 200;
      const res = {
        status(value: number) {
          code = value;
          return res;
        },
        send() {
          resolve(code);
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
        body: { data: { email: EMAIL, code: "123456" } },
        on: () => undefined,
      };
      void fn(req as never, res as never);
    });
    expect(status).toBe(401);
  });
});
