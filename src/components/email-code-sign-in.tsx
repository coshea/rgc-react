import { useEffect, useState } from "react";
import * as Sentry from "@sentry/react";
import {
  Button,
  Form,
  Input,
  InputOTP,
  Label,
  Link,
  TextField,
} from "@heroui/react";

import { requestSignInCode, signInCodeErrorReason } from "@/api/signInCode";
import { siteConfig } from "@/config/site";
import { useAuth } from "@/providers/AuthProvider";
import {
  SIGN_IN_CODE_LENGTH,
  SIGN_IN_CODE_RESEND_SECONDS,
  SIGN_IN_CODE_TTL_MINUTES,
} from "@@/types";

// localStorage, not sessionStorage: iOS can close the home screen app while the
// member is in their mail app, and they must come back to the code entry.
export const PENDING_CODE_KEY = "rgc:signInCode";

type PendingCode = { email: string; sentAt: number };

function readPendingCode(): PendingCode | null {
  try {
    const saved: unknown = JSON.parse(
      window.localStorage.getItem(PENDING_CODE_KEY) ?? "null",
    );
    if (
      typeof saved === "object" &&
      saved !== null &&
      "email" in saved &&
      "sentAt" in saved &&
      typeof saved.email === "string" &&
      typeof saved.sentAt === "number" &&
      Date.now() - saved.sentAt < SIGN_IN_CODE_TTL_MINUTES * 60 * 1000
    ) {
      return { email: saved.email, sentAt: saved.sentAt };
    }
  } catch {
    // Storage blocked or unreadable; start from the email step.
  }
  return null;
}

function savePendingCode(pending: PendingCode | null) {
  try {
    if (pending) {
      window.localStorage.setItem(PENDING_CODE_KEY, JSON.stringify(pending));
    } else {
      window.localStorage.removeItem(PENDING_CODE_KEY);
    }
  } catch {
    // Storage blocked; the code entry still works while the page stays open.
  }
}

/** A message for the member. Reports failures that aren't expected refusals. */
function describeError(error: unknown): string {
  switch (signInCodeErrorReason(error)) {
    case "too-soon":
      return "A code was just sent. Wait a minute before asking for another.";
    case "too-many-codes":
      return "Too many codes requested. Try again in an hour, or sign in another way.";
    case "wrong-code":
      return "That code isn't right. Check the latest email and try again.";
    case "expired-code":
      return "That code is no longer valid. Send a new one.";
    default:
      if (navigator.onLine === false) {
        return "You're offline. Reconnect and try again.";
      }
      Sentry.captureException(error);
      return "Something went wrong. Please try again.";
  }
}

function useSecondsUntil(time: number): number {
  const [now, setNow] = useState(() => Date.now());
  // `now` can lag behind by up to a tick, so never show more than the full wait.
  const seconds = Math.min(
    SIGN_IN_CODE_RESEND_SECONDS,
    Math.max(0, Math.ceil((time - now) / 1000)),
  );
  const waiting = seconds > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [waiting, time]);
  return seconds;
}

/**
 * Signs in with a 6-digit code sent by email. Used in the home screen app,
 * where an emailed link can't work: it opens in the browser, which keeps its
 * own separate sign-in. The login page moves on once the member is signed in.
 */
export function EmailCodeSignIn() {
  const { signInWithCode } = useAuth();
  const [pending, setPending] = useState(readPendingCode);
  const [email, setEmail] = useState(pending?.email ?? "");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const resendIn = useSecondsUntil(
    pending ? pending.sentAt + SIGN_IN_CODE_RESEND_SECONDS * 1000 : 0,
  );

  const updatePending = (next: PendingCode | null) => {
    setPending(next);
    savePendingCode(next);
  };

  const sendCode = async () => {
    const address = email.trim();
    if (busy || !address) return;
    setBusy(true);
    setError(null);
    setCode("");
    try {
      await requestSignInCode(address);
      updatePending({ email: address, sentAt: Date.now() });
    } catch (err: unknown) {
      setError(describeError(err));
      // They already have a code, so let them enter it.
      if (!pending && signInCodeErrorReason(err) === "too-soon") {
        updatePending({ email: address, sentAt: Date.now() });
      }
    } finally {
      setBusy(false);
    }
  };

  const checkCode = async (value: string) => {
    if (busy || !pending || value.length !== SIGN_IN_CODE_LENGTH) return;
    setBusy(true);
    setError(null);
    try {
      await signInWithCode(pending.email, value);
      savePendingCode(null);
    } catch (err: unknown) {
      setCode("");
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  const errorMessage = error && (
    <p role="alert" className="text-sm text-danger">
      {error}
    </p>
  );

  if (!pending) {
    return (
      <Form
        className="flex flex-col gap-3"
        validationBehavior="native"
        onSubmit={(event) => {
          event.preventDefault();
          void sendCode();
        }}
      >
        <TextField
          isRequired
          name="email"
          type="email"
          value={email}
          onChange={setEmail}
        >
          <Label>Email Address</Label>
          <Input autoComplete="email" placeholder="Enter your email" />
        </TextField>
        {errorMessage}
        <Button className="min-h-11 w-full" type="submit" isDisabled={busy}>
          {busy ? "Sending..." : "Email Me a Code"}
        </Button>
      </Form>
    );
  }

  return (
    <Form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void checkCode(code);
      }}
    >
      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium text-foreground">
          Enter your {SIGN_IN_CODE_LENGTH}-digit code
        </p>
        <p className="text-sm text-muted">
          If <span className="break-all text-foreground">{pending.email}</span>{" "}
          has an account, we&apos;ve emailed it a code that works for{" "}
          {SIGN_IN_CODE_TTL_MINUTES} minutes. No email? Check your spam folder,
          or <Link href={siteConfig.pages.signup.link}>create an account</Link>.
        </p>
      </div>
      <InputOTP
        aria-label={`${SIGN_IN_CODE_LENGTH}-digit code`}
        autoComplete="one-time-code"
        inputMode="numeric"
        pattern="^[0-9]*$"
        maxLength={SIGN_IN_CODE_LENGTH}
        variant="secondary"
        value={code}
        onChange={setCode}
        onComplete={(value: string) => void checkCode(value)}
        // Codes are often copied with spaces around them.
        pasteTransformer={(text: string) => text.replace(/\D/g, "")}
        isDisabled={busy}
        isInvalid={!!error}
      >
        <InputOTP.Group>
          {Array.from({ length: SIGN_IN_CODE_LENGTH }, (_, index) => (
            <InputOTP.Slot key={index} index={index} />
          ))}
        </InputOTP.Group>
      </InputOTP>
      {errorMessage}
      <Button
        className="min-h-11 w-full"
        type="submit"
        isDisabled={busy || code.length !== SIGN_IN_CODE_LENGTH}
      >
        {busy ? "Please wait..." : "Sign In"}
      </Button>
      <div className="flex flex-wrap justify-between gap-x-2">
        <Button
          variant="ghost"
          className="min-h-11 text-muted"
          isDisabled={busy || resendIn > 0}
          onPress={() => void sendCode()}
        >
          {resendIn > 0 ? `New code in ${resendIn}s` : "Send a new code"}
        </Button>
        <Button
          variant="ghost"
          className="min-h-11 text-muted"
          isDisabled={busy}
          onPress={() => {
            updatePending(null);
            setCode("");
            setError(null);
          }}
        >
          Change email
        </Button>
      </div>
    </Form>
  );
}
