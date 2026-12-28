import * as admin from "firebase-admin";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  MAX_TRIES_PER_CODE,
  request_sign_in_code,
  verify_sign_in_code,
} from "../signInCode";

// signInCode.spec.ts covers the rules with stand-ins. This checks what only the
// real services can show: what happens to the account, and calls that overlap.

const PROJECT = "demo-rgc";
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST;
// Without these the Admin SDK would talk to a real project.
if (!AUTH_HOST || !FIRESTORE_HOST) {
  throw new Error("Run this with: npm run test:functions:emulator");
}
admin.initializeApp({ projectId: PROJECT });

const EMAIL = "pat@example.com";
const PASSWORD = "first-password";

// Everything but the email itself is real.
const realFetch = globalThis.fetch;
const subjects: string[] = [];
vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
  if (new URL(url).hostname !== "api.resend.com") return realFetch(url, init);
  const body = JSON.parse(String(init?.body)) as { subject: string };
  subjects.push(body.subject);
  return new Response("{}");
});

const requestCode = () =>
  request_sign_in_code.run({ data: { email: EMAIL } } as never);
const verify = (code: string) =>
  verify_sign_in_code.run({ data: { email: EMAIL, code } } as never);
const lastCode = () => subjects.at(-1)?.slice(0, 6) ?? "";
const wrong = (code: string) => (code === "000000" ? "000001" : "000000");

type SignInResult = { idToken?: string; error?: { message: string } };

/** Signs in the way the site's Firebase SDK does. */
async function signIn(method: string, body: object): Promise<SignInResult> {
  const response = await realFetch(
    `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:${method}?key=demo`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...body, returnSecureToken: true }),
    },
  );
  return (await response.json()) as SignInResult;
}
const signInWithPassword = () =>
  signIn("signInWithPassword", { email: EMAIL, password: PASSWORD });

/** Uses the function's token and returns who the app is signed in as. */
async function signInWithToken(token: string) {
  const { idToken } = await signIn("signInWithCustomToken", { token });
  return admin.auth().verifyIdToken(idToken ?? "");
}

const createAccount = (emailVerified: boolean) =>
  admin.auth().createUser({ email: EMAIL, password: PASSWORD, emailVerified });

/** How many calls succeeded, and why the others were refused. */
async function outcomes(calls: Promise<unknown>[]) {
  const results = await Promise.allSettled(calls);
  return {
    succeeded: results.filter((r) => r.status === "fulfilled").length,
    reasons: results.flatMap((r) =>
      r.status === "rejected"
        ? [(r.reason as { details?: { reason?: string } }).details?.reason]
        : [],
    ),
  };
}

async function clear(host: string, path: string) {
  const response = await realFetch(`http://${host}/emulator/v1/${path}`, {
    method: "DELETE",
    headers: { authorization: "Bearer owner" },
  });
  if (!response.ok) throw new Error(`Could not clear ${path}`);
}

beforeEach(async () => {
  subjects.length = 0;
  await clear(AUTH_HOST, `projects/${PROJECT}/accounts`);
  await clear(
    FIRESTORE_HOST,
    `projects/${PROJECT}/databases/(default)/documents`,
  );
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await admin.app().delete();
});

describe("the account", () => {
  it("is the member's own, and keeps its password", async () => {
    const { uid } = await createAccount(true);
    await requestCode();
    const { token } = await verify(lastCode());

    expect(await signInWithToken(token)).toMatchObject({
      uid,
      email: EMAIL,
      email_verified: true,
    });
    expect((await signInWithPassword()).idToken).toBeTruthy();
  });

  it("keeps its email but not a password set before the email was verified", async () => {
    const { uid } = await createAccount(false);
    await requestCode();
    const { token } = await verify(lastCode());

    expect(await signInWithToken(token)).toMatchObject({
      uid,
      email: EMAIL,
      email_verified: true,
    });
    expect(await admin.auth().getUserByEmail(EMAIL)).toMatchObject({ uid });
    expect((await signInWithPassword()).error?.message).toBe(
      "INVALID_PASSWORD",
    );
  });
});

describe("calls at the same moment", () => {
  beforeEach(() => createAccount(true));

  it("use a code only once", async () => {
    await requestCode();
    const code = lastCode();
    expect(await outcomes([1, 2, 3].map(() => verify(code)))).toEqual({
      succeeded: 1,
      reasons: ["expired-code", "expired-code"],
    });
  });

  it("can't get more wrong tries than allowed", async () => {
    await requestCode();
    const code = lastCode();
    const guesses = Array.from({ length: MAX_TRIES_PER_CODE + 2 }, () =>
      verify(wrong(code)),
    );
    const { reasons } = await outcomes(guesses);
    expect(reasons.filter((r) => r === "wrong-code")).toHaveLength(
      MAX_TRIES_PER_CODE - 1,
    );
    expect(await outcomes([verify(code)])).toEqual({
      succeeded: 0,
      reasons: ["expired-code"],
    });
  });

  it("send only one email", async () => {
    expect(await outcomes([requestCode(), requestCode()])).toEqual({
      succeeded: 1,
      reasons: ["too-soon"],
    });
    expect(subjects).toHaveLength(1);
  });
});
