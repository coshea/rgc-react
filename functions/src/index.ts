import * as admin from "firebase-admin";
import { onRequest } from "firebase-functions/v2/https";

import {
  parseCheckPaymentRequest,
  parseDonationVerifyRequest,
  parseVerifyRequest,
} from "./validate";
import { verifyAndRecordMembershipPayment } from "./verifyAndRecordMembershipPayment";
import { recordCheckMembershipPayment } from "./firestoreMembership";
import { verifyAndRecordDonationPayment } from "./verifyAndRecordDonationPayment";
import { logger } from "./logger";
import {
  PAYPAL_CLIENT_ID,
  PAYPAL_CLIENT_ID_NAME,
  PAYPAL_CLIENT_SECRET,
  PAYPAL_CLIENT_SECRET_NAME,
  PAYPAL_ENVIRONMENT,
  PAYPAL_ENVIRONMENT_NAME,
  PAYPAL_MERCHANT_ID,
  PAYPAL_MERCHANT_ID_NAME,
} from "./paypalConfig";
import { RESEND_API_KEY } from "./resendConfig";
import {
  sendMembershipConfirmationEmail,
  sendDonationConfirmationEmail,
} from "./sendPaymentConfirmationEmails";
import {
  AuthError,
  runWithCors,
  getFirestoreWriteTime,
  getUidFromRequest,
  mockPayPalFetchFromEnv,
  required,
  resolveConfiguredValue,
} from "./httpUtils";
import { withSentry } from "./sentry";

admin.initializeApp();

export { dispatch_push_notification } from "./sendPushNotification";
export { send_contact_message } from "./sendContactMessage";
export { request_sign_in_code, verify_sign_in_code } from "./signInCode";
export { send_notification } from "./sendNotificationCallable";
export {
  notify_team_registration,
  notify_team_registration_canceled,
  notify_team_registration_updated,
} from "./notifyTeamRegistration";
export { notify_bracket_matchup } from "./notifyBracketMatchup";
export { notify_tournament_canceled } from "./notifyTournamentCanceled";
export {
  notify_registration_opening,
  send_registration_opening_preview_email,
} from "./notifyRegistrationOpening";
export { resend_webhook } from "./resendWebhook";
export { email_unsubscribe } from "./emailUnsubscribe";
export {
  generate_season_wrapped,
  get_season_wrapped_share_image,
  publish_season_wrapped,
  send_season_wrapped_announcements,
  send_season_wrapped_test,
} from "./seasonWrapped";
export { createUserDocument } from "./createUserDocument";
export { deleteUserAvatars } from "./deleteUserAvatars";
export { generate_blog_writeup } from "./generateBlogWriteup";
export { resize_user_avatar } from "./resizeUserAvatar";

export const verify_and_record_membership_payment = onRequest(
  { secrets: [PAYPAL_CLIENT_SECRET, RESEND_API_KEY] },
  withSentry("verify_and_record_membership_payment", async (req, res) => {
    await runWithCors(req, res, async () => {
      if (req.method === "OPTIONS") {
        res.status(204).send("");
        return;
      }

      if (req.method !== "POST") {
        res.status(405).json({ ok: false, error: "Method not allowed" });
        return;
      }

      let uid: string | null = null;
      let request: ReturnType<typeof parseVerifyRequest> | null = null;

      try {
        uid = await getUidFromRequest(
          req as unknown as { headers: Record<string, unknown> },
        );

        request = parseVerifyRequest(req.body);

        const clientId = required(
          PAYPAL_CLIENT_ID_NAME,
          resolveConfiguredValue(
            PAYPAL_CLIENT_ID_NAME,
            PAYPAL_CLIENT_ID.value(),
          ),
        );
        const clientSecret = required(
          PAYPAL_CLIENT_SECRET_NAME,
          resolveConfiguredValue(
            PAYPAL_CLIENT_SECRET_NAME,
            PAYPAL_CLIENT_SECRET.value(),
          ),
        );
        const envRaw = required(
          PAYPAL_ENVIRONMENT_NAME,
          resolveConfiguredValue(
            PAYPAL_ENVIRONMENT_NAME,
            PAYPAL_ENVIRONMENT.value(),
          ),
        ).toUpperCase();
        const env = envRaw === "PRODUCTION" ? "PRODUCTION" : "SANDBOX";

        const fetchImpl = mockPayPalFetchFromEnv() ?? undefined;

        const serverNow = getFirestoreWriteTime();

        const resp = await verifyAndRecordMembershipPayment({
          uid,
          request,
          deps: {
            db: admin.firestore(),
            now: serverNow,
            paypal: {
              env,
              clientId,
              clientSecret,
              merchantId: resolveConfiguredValue(
                PAYPAL_MERCHANT_ID_NAME,
                PAYPAL_MERCHANT_ID.value(),
              )?.trim(),
              ...(fetchImpl ? { fetchImpl } : {}),
            },
          },
        });

        if (resp.ok && !resp.reused) {
          try {
            const userRecord = await admin.auth().getUser(uid);
            const email = userRecord.email;
            if (email) {
              const apiKey = RESEND_API_KEY.value();
              const name = userRecord.displayName || email;
              await sendMembershipConfirmationEmail(apiKey, email, {
                name,
                membershipType: request.membershipType,
                paymentMethod: "paypal",
                amount: resp.amount,
                currency: resp.currency,
                year: request.year,
              });
              logger.info(
                "verify_and_record_membership_payment: confirmation email sent",
                { uid, membershipType: request.membershipType },
              );
            }
          } catch (emailErr) {
            logger.warn(
              "verify_and_record_membership_payment: failed to send confirmation email",
              {
                error:
                  emailErr instanceof Error
                    ? emailErr.message
                    : "Unknown error",
                uid,
              },
            );
          }
        }

        res.status(200).json(resp);
      } catch (e) {
        const message = e instanceof Error ? e.message : "Unknown error";
        logger.error("verify_and_record_membership_payment failed", {
          error: message,
          stack: e instanceof Error ? e.stack : undefined,
          uid,
          orderId: request?.orderId ?? null,
          year: request?.year ?? null,
          membershipType: request?.membershipType ?? null,
          purpose: request?.purpose ?? null,
          origin: req.headers.origin ?? null,
          host: req.headers.host ?? null,
        });
        if (e instanceof AuthError) {
          res.status(e.status).json({ ok: false, error: e.message });
          return;
        }
        res.status(500).json({ ok: false, error: message });
      }
    });
  }),
);

export const request_check_membership_payment = onRequest(
  { secrets: [RESEND_API_KEY] },
  withSentry("request_check_membership_payment", async (req, res) => {
    await runWithCors(req, res, async () => {
      if (req.method === "OPTIONS") {
        res.status(204).send("");
        return;
      }

      if (req.method !== "POST") {
        res.status(405).json({ ok: false, error: "Method not allowed" });
        return;
      }

      let uid: string | null = null;
      let request: ReturnType<typeof parseCheckPaymentRequest> | null = null;

      try {
        uid = await getUidFromRequest(
          req as unknown as { headers: Record<string, unknown> },
        );

        request = parseCheckPaymentRequest(req.body);

        const serverNow = getFirestoreWriteTime();

        const { groupId, reused } = await recordCheckMembershipPayment({
          db: admin.firestore(),
          now: serverNow,
          payment: {
            uid,
            year: request.year,
            membershipType: request.membershipType,
            donationAmount: request.donationAmount,
            requestId: request.requestId,
          },
        });

        if (!reused) {
          try {
            const userRecord = await admin.auth().getUser(uid);
            const email = userRecord.email;
            if (email) {
              const apiKey = RESEND_API_KEY.value();
              const name = userRecord.displayName || email;
              await sendMembershipConfirmationEmail(apiKey, email, {
                name,
                membershipType: request.membershipType,
                paymentMethod: "check",
                year: request.year,
              });
              logger.info(
                "request_check_membership_payment: confirmation email sent",
                { uid, membershipType: request.membershipType },
              );
            }
          } catch (emailErr) {
            logger.warn(
              "request_check_membership_payment: failed to send confirmation email",
              {
                error:
                  emailErr instanceof Error
                    ? emailErr.message
                    : "Unknown error",
                uid,
              },
            );
          }
        }

        res.status(200).json({ ok: true, groupId, reused });
      } catch (e) {
        const message = e instanceof Error ? e.message : "Unknown error";
        logger.error("request_check_membership_payment failed", {
          error: message,
          stack: e instanceof Error ? e.stack : undefined,
          uid,
          year: request?.year ?? null,
          membershipType: request?.membershipType ?? null,
          donationAmount: request?.donationAmount ?? null,
          requestId: request?.requestId ?? null,
          origin: req.headers.origin ?? null,
          host: req.headers.host ?? null,
        });
        if (e instanceof AuthError) {
          res.status(e.status).json({ ok: false, error: e.message });
          return;
        }
        res.status(500).json({ ok: false, error: message });
      }
    });
  }),
);

export const verify_and_record_donation_payment = onRequest(
  { secrets: [PAYPAL_CLIENT_SECRET, RESEND_API_KEY] },
  withSentry("verify_and_record_donation_payment", async (req, res) => {
    await runWithCors(req, res, async () => {
      if (req.method === "OPTIONS") {
        res.status(204).send("");
        return;
      }

      if (req.method !== "POST") {
        res.status(405).json({ ok: false, error: "Method not allowed" });
        return;
      }

      let uid: string | null = null;
      let request: ReturnType<typeof parseDonationVerifyRequest> | null = null;

      try {
        uid = await getUidFromRequest(
          req as unknown as { headers: Record<string, unknown> },
        );

        request = parseDonationVerifyRequest(req.body);

        const clientId = required(
          PAYPAL_CLIENT_ID_NAME,
          resolveConfiguredValue(
            PAYPAL_CLIENT_ID_NAME,
            PAYPAL_CLIENT_ID.value(),
          ),
        );
        const clientSecret = required(
          PAYPAL_CLIENT_SECRET_NAME,
          resolveConfiguredValue(
            PAYPAL_CLIENT_SECRET_NAME,
            PAYPAL_CLIENT_SECRET.value(),
          ),
        );
        const envRaw = required(
          PAYPAL_ENVIRONMENT_NAME,
          resolveConfiguredValue(
            PAYPAL_ENVIRONMENT_NAME,
            PAYPAL_ENVIRONMENT.value(),
          ),
        ).toUpperCase();
        const env = envRaw === "PRODUCTION" ? "PRODUCTION" : "SANDBOX";

        const fetchImpl = mockPayPalFetchFromEnv() ?? undefined;

        const serverNow = getFirestoreWriteTime();

        const resp = await verifyAndRecordDonationPayment({
          uid,
          request,
          deps: {
            db: admin.firestore(),
            now: serverNow,
            paypal: {
              env,
              clientId,
              clientSecret,
              merchantId: resolveConfiguredValue(
                PAYPAL_MERCHANT_ID_NAME,
                PAYPAL_MERCHANT_ID.value(),
              )?.trim(),
              ...(fetchImpl ? { fetchImpl } : {}),
            },
          },
        });

        if (resp.ok && !resp.reused) {
          try {
            const userRecord = await admin.auth().getUser(uid);
            const email = userRecord.email;
            if (email) {
              const apiKey = RESEND_API_KEY.value();
              const name = userRecord.displayName || email;
              await sendDonationConfirmationEmail(apiKey, email, {
                name,
                paymentMethod: "paypal",
                amount: resp.amount,
                currency: resp.currency,
              });
              logger.info(
                "verify_and_record_donation_payment: confirmation email sent",
                { uid },
              );
            }
          } catch (emailErr) {
            logger.warn(
              "verify_and_record_donation_payment: failed to send confirmation email",
              {
                error:
                  emailErr instanceof Error
                    ? emailErr.message
                    : "Unknown error",
                uid,
              },
            );
          }
        }

        res.status(200).json(resp);
      } catch (e) {
        const message = e instanceof Error ? e.message : "Unknown error";
        logger.error("verify_and_record_donation_payment failed", {
          error: message,
          stack: e instanceof Error ? e.stack : undefined,
          uid,
          orderId: request?.orderId ?? null,
          year: request?.year ?? null,
          origin: req.headers.origin ?? null,
          host: req.headers.host ?? null,
        });
        if (e instanceof AuthError) {
          res.status(e.status).json({ ok: false, error: e.message });
          return;
        }
        res.status(500).json({ ok: false, error: message });
      }
    });
  }),
);

export { reconcile_paypal_membership_orders } from "./reconcilePayPalMembershipOrders";
