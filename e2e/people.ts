// The made-up people in the emulator data. Never use real members here.
export const PASSWORD = "emulator-only-password";

// The local year, as the site uses. The UTC year is already next year on the
// evening of New Year's Eve in the US.
export const thisYear = new Date().getFullYear();

export type Person = {
  uid: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string;
  /** Fields only admins and Cloud Functions may write. */
  profile?: Record<string, unknown>;
  isAdmin?: boolean;
};

export const people = {
  /** Paid full member. */
  member: {
    uid: "member-pat",
    email: "pat.member@example.com",
    firstName: "Pat",
    lastName: "Fairway",
    phone: "2035550101",
    profile: { membershipType: "full", lastPaidYear: thisYear },
  },
  /** Another paid full member, used as a teammate. */
  teammate: {
    uid: "member-robin",
    email: "robin.teammate@example.com",
    firstName: "Robin",
    lastName: "Bunker",
    phone: "2035550102",
    profile: { membershipType: "full", lastPaidYear: thisYear },
  },
  /** Paid once, years ago: keeps member access without renewing. */
  lapsed: {
    uid: "member-lee",
    email: "lee.lapsed@example.com",
    firstName: "Lee",
    lastName: "Divot",
    phone: "2035550103",
    // Some older records store the year as text.
    profile: { membershipType: "full", lastPaidYear: "2019" },
  },
  /** Has an account but never paid dues. */
  unpaid: {
    uid: "account-sam",
    email: "sam.unpaid@example.com",
    firstName: "Sam",
    lastName: "Mulligan",
    phone: "2035550104",
  },
  board: {
    uid: "board-jo",
    email: "jo.board@example.com",
    firstName: "Jo",
    lastName: "Caddie",
    phone: "2035550105",
    profile: {
      membershipType: "full",
      lastPaidYear: thisYear,
      boardMember: true,
      role: "Treasurer",
    },
  },
  admin: {
    uid: "admin-alex",
    email: "alex.admin@example.com",
    firstName: "Alex",
    lastName: "Greenkeeper",
    phone: "2035550106",
    profile: { membershipType: "full", lastPaidYear: thisYear },
    isAdmin: true,
  },
  /** Only has the old profile flag, which must not grant anything. */
  oldFlag: {
    uid: "account-kim",
    email: "kim.oldflag@example.com",
    firstName: "Kim",
    lastName: "Rough",
    phone: "2035550107",
    profile: { admin: true, isAdmin: true },
  },
} satisfies Record<string, Person>;

export const fullName = (p: Person) => `${p.firstName} ${p.lastName}`;
