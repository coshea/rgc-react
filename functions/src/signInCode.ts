import {
  createHash,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";

import * as admin from "firebase-admin";
import {
  HttpsError,
  onCall,
  type CallableRequest,
} from "firebase-functions/v2/https";

import { logger } from "./logger";
import { RESEND_EMAILS_URL, postToResend } from "./resendBatch";
import { RESEND_API_KEY } from "./resendConfig";
import { nextRateWindow } from "./sendContactMessage";
import { withSentry } from "./sentry";
import {
  SIGN_IN_CODE_LENGTH,
  SIGN_IN_CODE_RESEND_SECONDS,
  SIGN_IN_CODE_TTL_MINUTES,
  type SignInCodeErrorReason,
  type SignInCodeRequest,
  type SignInCodeResponse,
  type VerifySignInCodeRequest,
  type VerifySignInCodeResponse,
} from "./types";

/**
 * Sign-in with a 6-digit code sent by email, for the home screen app: iPhones
 * open an emailed link in Safari, whose sign-in the app can't see.
 *
 * `signInCodes/{sha256(email)}` holds the current code (salted hash) and the
 * request counts. Only these functions read it; firestore.rules deny everyone.
 *
 * Neither function reveals whether an email has an account: an unknown email
 * goes through the same steps, but nothing is sent.
 */

const FROM_EMAIL = "Ridgefield Golf Club <noreply@ridgefieldgolfclub.org>";

export const MAX_TRIES_PER_CODE = 5;
export const CODES_PER_EMAIL_PER_HOUR = 5;
/** Across all emails, to protect the Resend quota. */
export const CODES_PER_HOUR = 200;

const TTL_MS = SIGN_IN_CODE_TTL_MINUTES * 60 * 1000;
const RESEND_MS = SIGN_IN_CODE_RESEND_SECONDS * 1000;

type StoredCode = {
  windowStart?: number;
  count?: number;
  lastSentAt?: number;
  salt?: string;
  codeHash?: string;
  expiresAt?: number;
  tries?: number;
};

const CODE_MESSAGES: Record<SignInCodeErrorReason, string> = {
  "too-soon": "A code was just sent. Please wait before asking for another.",
  "too-many-codes": "Too many codes requested. Please try again later.",
  "wrong-code": "That code isn't right.",
  "expired-code": "That code is no longer valid. Please ask for a new one.",
};

function codeError(reason: SignInCodeErrorReason): HttpsError {
  const limited = reason === "too-soon" || reason === "too-many-codes";
  return new HttpsError(
    limited ? "resource-exhausted" : "failed-precondition",
    CODE_MESSAGES[reason],
    { reason },
  );
}

export function parseEmail(data: unknown): string {
  const raw = (data as Partial<SignInCodeRequest> | null)?.email;
  const email = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (
    email.length > 254 ||
    !/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/u.test(email)
  ) {
    throw new HttpsError("invalid-argument", "Invalid email.");
  }
  return email;
}

export function parseCode(data: unknown): string {
  const raw = (data as Partial<VerifySignInCodeRequest> | null)?.code;
  const code = typeof raw === "string" ? raw : "";
  if (!new RegExp(`^[0-9]{${SIGN_IN_CODE_LENGTH}}$`, "u").test(code)) {
    throw new HttpsError("invalid-argument", "Invalid code.");
  }
  return code;
}

export function generateCode(): string {
  return String(randomInt(10 ** SIGN_IN_CODE_LENGTH)).padStart(
    SIGN_IN_CODE_LENGTH,
    "0",
  );
}

function hashCode(code: string, salt: string): string {
  return createHash("sha256").update(`${salt}:${code}`).digest("hex");
}

export function buildCodeEmail(email: string, code: string) {
  return {
    from: FROM_EMAIL,
    to: [email],
    subject: `${code} is your Ridgefield Golf Club sign-in code`,
    text: [
      `Your sign-in code is ${code}`,
      "",
      `Enter it in the Ridgefield Golf Club app. It works once and expires in ${SIGN_IN_CODE_TTL_MINUTES} minutes.`,
      "",
      "Never share this code. The club will not ask you for it.",
      "If you didn't try to sign in, you can ignore this email.",
    ].join("\n"),
  };
}

function codeRef(email: string) {
  const id = createHash("sha256").update(email).digest("hex");
  return admin.firestore().doc(`signInCodes/${id}`);
}

/** Saves a new code in place of any earlier one, or throws at a limit. */
async function saveNewCode(email: string, code: string): Promise<void> {
  const db = admin.firestore();
  const ref = codeRef(email);
  const totalRef = db.doc("rateLimits/signInCodes");

  const refused = await db.runTransaction(
    async (tx): Promise<SignInCodeErrorReason | null> => {
      const now = Date.now();
      const stored = (await tx.get(ref)).data() as StoredCode | undefined;
      const total = (await tx.get(totalRef)).data();

      if (stored?.lastSentAt && now - stored.lastSentAt < RESEND_MS) {
        return "too-soon";
      }
      const window = nextRateWindow(stored, now, CODES_PER_EMAIL_PER_HOUR);
      const totalWindow = nextRateWindow(total, now, CODES_PER_HOUR);
      if (!totalWindow) {
        logger.error(
          "request_sign_in_code: hourly limit for all emails reached",
        );
      }
      if (!window || !totalWindow) return "too-many-codes";

      const salt = randomBytes(16).toString("hex");
      const next: Required<StoredCode> = {
        ...window,
        lastSentAt: now,
        salt,
        codeHash: hashCode(code, salt),
        expiresAt: now + TTL_MS,
        tries: 0,
      };
      tx.set(ref, next);
      tx.set(totalRef, totalWindow);
      return null;
    },
  );
  if (refused) throw codeError(refused);
}

/** Uses up the code if it matches; counts a try and throws if it doesn't. */
async function useCode(email: string, code: string): Promise<void> {
  const ref = codeRef(email);
  // Returns the refusal instead of throwing it, which would undo the count.
  const refused = await admin
    .firestore()
    .runTransaction(async (tx): Promise<SignInCodeErrorReason | null> => {
      const stored = (await tx.get(ref)).data() as StoredCode | undefined;
      const tries = stored?.tries ?? 0;
      if (
        !stored?.codeHash ||
        !stored.salt ||
        !stored.expiresAt ||
        stored.expiresAt <= Date.now() ||
        tries >= MAX_TRIES_PER_CODE
      ) {
        return "expired-code";
      }
      const matches = timingSafeEqual(
        Buffer.from(hashCode(code, stored.salt), "hex"),
        Buffer.from(stored.codeHash, "hex"),
      );
      if (!matches) {
        tx.update(ref, { tries: tries + 1 });
        return tries + 1 >= MAX_TRIES_PER_CODE ? "expired-code" : "wrong-code";
      }
      // Keep the request counts, so signing in doesn't reset the limits.
      const { windowStart, count, lastSentAt } = stored;
      tx.set(ref, { windowStart, count, lastSentAt });
      return null;
    });
  if (refused) throw codeError(refused);
}

/** The account for this email, or null when there is none that can sign in. */
async function findAccount(
  email: string,
): Promise<admin.auth.UserRecord | null> {
  try {
    const user = await admin.auth().getUserByEmail(email);
    return user.disabled ? null : user;
  } catch (error) {
    if ((error as { code?: string }).code === "auth/user-not-found") {
      return null;
    }
    throw error;
  }
}

/**
 * Entering the code proves the person owns the email. If the account's email
 * was never verified, someone else may have created it with their own password,
 * so replace that password and end their sessions. (Unlinking the password
 * provider instead would also delete the email from the account.) The owner can
 * set their own with "Forgot password?".
 */
async function confirmEmailOwner(user: admin.auth.UserRecord): Promise<void> {
  if (user.emailVerified) return;
  const hasPassword = user.providerData.some(
    (provider) => provider.providerId === "password",
  );
  await admin.auth().updateUser(user.uid, {
    emailVerified: true,
    ...(hasPassword && { password: randomBytes(32).toString("base64url") }),
  });
  await admin.auth().revokeRefreshTokens(user.uid);
}

const callableOptions = {
  // Open to signed-out visitors, so App Check (reCAPTCHA) is always enforced.
  enforceAppCheck: process.env.FUNCTIONS_EMULATOR !== "true",
  maxInstances: 5,
};

/** Emails a sign-in code, if the email belongs to an account. */
export const request_sign_in_code = onCall(
  { ...callableOptions, secrets: [RESEND_API_KEY] },
  withSentry(
    "request_sign_in_code",
    async (request: CallableRequest): Promise<SignInCodeResponse> => {
      const email = parseEmail(request.data);
      const code = generateCode();
      await saveNewCode(email, code);

      const user = await findAccount(email);
      if (!user) {
        logger.info("request_sign_in_code: no account to send a code to");
        return { ok: true };
      }

      try {
        await postToResend(
          RESEND_EMAILS_URL,
          RESEND_API_KEY.value(),
          buildCodeEmail(email, code),
          `sign-in-code/${randomBytes(16).toString("hex")}`,
        );
      } catch (error) {
        // Nothing arrived, so let them ask again straight away.
        await codeRef(email).update({ lastSentAt: 0 });
        logger.error("request_sign_in_code: could not send the email", error, {
          uid: user.uid,
        });
        throw new HttpsError("unavailable", "Could not send the code.");
      }
      return { ok: true };
    },
  ),
);

/** Exchanges a correct code for a token the app signs in with. */
export const verify_sign_in_code = onCall(
  callableOptions,
  withSentry(
    "verify_sign_in_code",
    async (request: CallableRequest): Promise<VerifySignInCodeResponse> => {
      const email = parseEmail(request.data);
      const code = parseCode(request.data);
      await useCode(email, code);

      const user = await findAccount(email);
      if (!user) throw codeError("expired-code");
      await confirmEmailOwner(user);
      // Needs the Service Account Token Creator role (see AGENTS.md).
      const token = await admin.auth().createCustomToken(user.uid);
      logger.info("verify_sign_in_code: signed in", { uid: user.uid });
      return { token };
    },
  ),
);
