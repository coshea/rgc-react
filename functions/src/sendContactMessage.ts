import * as admin from "firebase-admin";
import {
  HttpsError,
  onCall,
  type CallableRequest,
} from "firebase-functions/v2/https";

import { logger } from "./logger";
import { RESEND_EMAILS_URL } from "./resendBatch";
import { RESEND_API_KEY } from "./resendConfig";
import { withSentry } from "./sentry";
import {
  CONTACT_MESSAGE_LIMITS,
  type ContactMessageRequest,
  type ContactMessageResponse,
} from "./types";

const FROM_EMAIL =
  "Ridgefield Golf Club Website <noreply@ridgefieldgolfclub.org>";
const CONTACT_EMAIL = "RidgefieldCTGolfClub@gmail.com";

// An App Check token can be reused until it expires, so a cap on the whole form
// keeps one visitor from flooding the club's inbox and the Resend quota.
export const CONTACT_MESSAGES_PER_HOUR = 30;
const HOUR_MS = 60 * 60 * 1000;

function readField(
  data: Record<string, unknown>,
  field: keyof ContactMessageRequest,
): string {
  const raw = data[field];
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value || value.length > CONTACT_MESSAGE_LIMITS[field]) {
    throw new HttpsError("invalid-argument", `Invalid ${field}.`);
  }
  return value;
}

export function parseContactMessage(data: unknown): ContactMessageRequest {
  const record = (
    typeof data === "object" && data !== null ? data : {}
  ) as Record<string, unknown>;
  const email = readField(record, "email");
  if (!/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/u.test(email)) {
    throw new HttpsError("invalid-argument", "Invalid email.");
  }
  return {
    // Goes in the subject line, so it must stay on one line.
    name: readField(record, "name").replace(/\s+/gu, " "),
    email,
    message: readField(record, "message"),
  };
}

export function buildContactEmail({
  name,
  email,
  message,
}: ContactMessageRequest) {
  return {
    from: FROM_EMAIL,
    to: [CONTACT_EMAIL],
    reply_to: email,
    subject: `Contact Form Message from ${name}`,
    // Plain text: nothing a visitor types is rendered as HTML.
    text: `From: ${name} <${email}>\n\n${message}`,
  };
}

/** Next state of the hourly window, or null when the cap is reached. */
export function nextRateWindow(
  current: { windowStart?: unknown; count?: unknown } | undefined,
  now: number,
  limit: number = CONTACT_MESSAGES_PER_HOUR,
): { windowStart: number; count: number } | null {
  const start = current?.windowStart;
  const count = current?.count;
  if (
    typeof start !== "number" ||
    typeof count !== "number" ||
    now - start >= HOUR_MS
  ) {
    return { windowStart: now, count: 1 };
  }
  if (count >= limit) return null;
  return { windowStart: start, count: count + 1 };
}

async function takeRateLimitSlot(): Promise<boolean> {
  const db = admin.firestore();
  const ref = db.doc("rateLimits/contactForm");
  return db.runTransaction(async (tx) => {
    const next = nextRateWindow((await tx.get(ref)).data(), Date.now());
    if (!next) return false;
    tx.set(ref, next);
    return true;
  });
}

/**
 * Emails a contact form message to the club. Open to visitors, so App Check
 * (reCAPTCHA) is always enforced: calls without a valid token are rejected
 * before the handler runs.
 */
export const send_contact_message = onCall(
  {
    secrets: [RESEND_API_KEY],
    enforceAppCheck: process.env.FUNCTIONS_EMULATOR !== "true",
    maxInstances: 2,
  },
  withSentry(
    "send_contact_message",
    async (request: CallableRequest): Promise<ContactMessageResponse> => {
      const message = parseContactMessage(request.data);

      if (!(await takeRateLimitSlot())) {
        logger.warn("send_contact_message: hourly limit reached");
        throw new HttpsError(
          "resource-exhausted",
          "Too many messages. Please try again later.",
        );
      }

      const response = await fetch(RESEND_EMAILS_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${RESEND_API_KEY.value()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(buildContactEmail(message)),
      });
      if (!response.ok) {
        // The body can repeat the visitor's address, so log only the status.
        logger.error("send_contact_message: Resend rejected the email", {
          status: response.status,
        });
        throw new HttpsError("unavailable", "Could not send the message.");
      }
      return { ok: true };
    },
  ),
);
