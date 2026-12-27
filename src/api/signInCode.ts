import * as Sentry from "@sentry/react";
import { httpsCallable } from "firebase/functions";

import { functions } from "@/config/firebase";
import type {
  SignInCodeErrorReason,
  SignInCodeRequest,
  SignInCodeResponse,
  VerifySignInCodeRequest,
  VerifySignInCodeResponse,
} from "@@/types";

/** Emails a sign-in code. Resolves even when the email has no account. */
export async function requestSignInCode(email: string): Promise<void> {
  await Sentry.startSpan(
    { name: "request_sign_in_code", op: "http.client" },
    () =>
      httpsCallable<SignInCodeRequest, SignInCodeResponse>(
        functions,
        "request_sign_in_code",
      )({ email }),
  );
}

/** Exchanges the emailed code for a Firebase sign-in token. */
export async function verifySignInCode(
  email: string,
  code: string,
): Promise<string> {
  const { data } = await Sentry.startSpan(
    { name: "verify_sign_in_code", op: "http.client" },
    () =>
      httpsCallable<VerifySignInCodeRequest, VerifySignInCodeResponse>(
        functions,
        "verify_sign_in_code",
      )({ email, code }),
  );
  return data.token;
}

const REASONS: Record<SignInCodeErrorReason, true> = {
  "too-soon": true,
  "too-many-codes": true,
  "wrong-code": true,
  "expired-code": true,
};

/** Why the function refused, or null for any other failure. */
export function signInCodeErrorReason(
  error: unknown,
): SignInCodeErrorReason | null {
  const reason = (error as { details?: { reason?: unknown } } | null)?.details
    ?.reason;
  return typeof reason === "string" && reason in REASONS
    ? (reason as SignInCodeErrorReason)
    : null;
}
