import * as Sentry from "@sentry/react";
import { httpsCallable } from "firebase/functions";

import { functions } from "@/config/firebase";
import type { ContactMessageRequest, ContactMessageResponse } from "@@/types";

/**
 * Emails a contact form message to the club. The function only accepts calls
 * with a valid App Check token (see src/config/appCheck.ts).
 */
export async function sendContactMessage(
  message: ContactMessageRequest,
): Promise<void> {
  await Sentry.startSpan(
    { name: "send_contact_message", op: "http.client" },
    () =>
      httpsCallable<ContactMessageRequest, ContactMessageResponse>(
        functions,
        "send_contact_message",
      )(message),
  );
}
