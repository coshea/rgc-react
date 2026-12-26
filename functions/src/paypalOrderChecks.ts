import { logger } from "./logger";
import type { PayPalOrderSummary } from "./paypal";
import { MEMBERSHIP_TYPES } from "./types";
import type { MembershipPurpose, MembershipType } from "./types";

/** Currency the site charges in; membership prices are in this currency. */
export const PAYPAL_CURRENCY = "USD";

export type MembershipOrderReference = {
  uid: string;
  year: number;
  membershipType: MembershipType;
  purpose: MembershipPurpose;
};

/**
 * Reads the `uid:year:membershipType:purpose` custom_id the site puts on
 * membership orders (createPayPalOrder in membership-payments-flow.tsx).
 */
export function parseMembershipCustomId(
  value: string,
): MembershipOrderReference | null {
  const parts = value.split(":").map((part) => part.trim());
  if (parts.length < 4) return null;
  const [uid, yearRaw, membershipType, purpose] = parts;
  if (!uid) return null;
  const year = Number(yearRaw);
  if (!yearRaw || !Number.isInteger(year)) return null;

  if (
    membershipType !== MEMBERSHIP_TYPES.FULL &&
    membershipType !== MEMBERSHIP_TYPES.HANDICAP
  ) {
    return null;
  }
  if (purpose !== "renew" && purpose !== "new" && purpose !== "handicap") {
    return null;
  }

  return { uid, year, membershipType, purpose };
}

/** The order must be the one asked for, in the club's currency, paid to the club. */
function assertPaidToClub(
  order: PayPalOrderSummary,
  orderId: string,
  merchantId: string | undefined,
): void {
  // Recorded orders are keyed by the requested ID, so it must be PayPal's own.
  if (order.id !== orderId) {
    throw new Error("PayPal returned a different order");
  }
  if (order.currency !== PAYPAL_CURRENCY) {
    throw new Error("PayPal order is in the wrong currency");
  }
  if (!merchantId) {
    logger.warn("PAYPAL_MERCHANT_ID is not set; PayPal payee not checked", {
      orderId: order.id,
      payeeMerchantId: order.payeeMerchantId ?? null,
    });
    return;
  }
  if (order.payeeMerchantId !== merchantId) {
    throw new Error("PayPal order was not paid to the club");
  }
}

/**
 * Rejects a membership order that isn't this member's, for this year and
 * membership type. Run it before capturing, so a bad order is never charged.
 */
export function assertMembershipOrder(params: {
  order: PayPalOrderSummary;
  orderId: string;
  uid: string;
  year: number;
  membershipType: MembershipType;
  merchantId?: string;
}): void {
  const { order, orderId, uid, year, membershipType, merchantId } = params;
  assertPaidToClub(order, orderId, merchantId);

  const reference = order.customId
    ? parseMembershipCustomId(order.customId)
    : null;
  if (
    !reference ||
    reference.uid !== uid ||
    reference.year !== year ||
    reference.membershipType !== membershipType
  ) {
    throw new Error("PayPal order does not match this membership payment");
  }

  // The browser writes the year into the order, so bound it here too. One year
  // either side allows for early renewals and payments around New Year.
  if (Math.abs(year - new Date().getUTCFullYear()) > 1) {
    throw new Error("PayPal order is for an invalid membership year");
  }
}

/** Rejects a donation order that is really a membership payment. */
export function assertDonationOrder(params: {
  order: PayPalOrderSummary;
  orderId: string;
  merchantId?: string;
}): void {
  const { order, orderId, merchantId } = params;
  assertPaidToClub(order, orderId, merchantId);
  if (order.customId && parseMembershipCustomId(order.customId)) {
    throw new Error("PayPal order is a membership payment, not a donation");
  }
}
