import type { User } from "@/api/users";

/**
 * Returns true if the user is a full member and has paid for the specified year (defaults to current year).
 * Used to gate tournament registration for the current authenticated user.
 */
export function isActiveFullMember(
  u: User | undefined,
  year: number = new Date().getFullYear()
): u is User & { membershipType: "full" } {
  return !!u && u.membershipType === "full" && (u.lastPaidYear ?? 0) >= year;
}

/**
 * Simple full membership check (does not consider lastPaidYear). Useful for teammate selection filters.
 */
export function isFullMember(
  u: User | undefined
): u is User & { membershipType: "full" } {
  return !!u && u.membershipType === "full";
}

/**
 * True once a member has ever paid dues; it doesn't lapse without renewal.
 * Some older records store the year as a string. Mirrors `hasEverPaid()` in
 * `firestore.rules`.
 */
export function hasEverPaid(
  u: { lastPaidYear?: unknown } | null | undefined
): boolean {
  const year = u?.lastPaidYear;
  return typeof year === "string"
    ? /^[0-9]{4}$/.test(year)
    : typeof year === "number" && year > 0;
}
