import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { people, type Person } from "../people.ts";
import { seed, tournaments } from "../seed.ts";
import { signedInAs, startRulesTest } from "./helpers.ts";

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await startRulesTest();
});
beforeEach(seed);
afterAll(() => env.cleanup());

const as = (person: Person) => signedInAs(env, person).firestore();
const visitor = () => env.unauthenticatedContext().firestore();

const { member, teammate, lapsed, unpaid, board, admin, oldFlag } = people;

describe("sign-in codes", () => {
  it.each([
    ["the person signing in", member],
    ["an admin", admin],
  ])("are closed to %s", async (_label, person) => {
    await assertFails(getDoc(doc(as(person), "signInCodes", "any")));
    await assertFails(getDocs(collection(as(person), "signInCodes")));
    await assertFails(setDoc(doc(as(person), "signInCodes", "any"), {}));
  });

  it("are closed to visitors", async () => {
    await assertFails(getDoc(doc(visitor(), "signInCodes", "any")));
    await assertFails(setDoc(doc(visitor(), "signInCodes", "any"), {}));
  });
});

describe("member profiles", () => {
  it.each([
    ["a paid member", member],
    ["a member who paid years ago", lapsed],
    ["a board member", board],
    ["an admin", admin],
  ])("%s can read other profiles", async (_label, person) => {
    await assertSucceeds(getDoc(doc(as(person), "users", teammate.uid)));
    await assertSucceeds(getDocs(collection(as(person), "users")));
  });

  it.each([
    ["someone who never paid", unpaid],
    ["someone with only the old admin flag", oldFlag],
  ])("%s can read only their own", async (_label, person) => {
    await assertSucceeds(getDoc(doc(as(person), "users", person.uid)));
    await assertFails(getDoc(doc(as(person), "users", teammate.uid)));
    await assertFails(getDocs(collection(as(person), "users")));
  });

  it("visitors can read none", async () => {
    await assertFails(getDoc(doc(visitor(), "users", member.uid)));
    await assertFails(getDocs(collection(visitor(), "users")));
  });

  it("members can change their own contact details but nobody else's", async () => {
    const phone = { phone: "2035550199" };
    await assertSucceeds(
      updateDoc(doc(as(member), "users", member.uid), phone),
    );
    await assertFails(updateDoc(doc(as(member), "users", teammate.uid), phone));
  });

  it.each([
    ["lastPaidYear", 2099],
    ["membershipType", "full"],
    ["admin", true],
    ["isAdmin", true],
    ["boardMember", true],
    ["migrationEligible", true],
    ["birthYear", 1980],
  ])("members can't set %s on themselves", async (field, value) => {
    await assertFails(
      updateDoc(doc(as(unpaid), "users", unpaid.uid), { [field]: value }),
    );
  });

  it("a new account must use its own email and no protected fields", async () => {
    const uid = "account-new";
    const db = env
      .authenticatedContext(uid, { email: "new@example.com" })
      .firestore();
    const own = doc(db, "users", uid);
    await assertFails(setDoc(own, { email: member.email }));
    await assertFails(
      setDoc(own, { email: "new@example.com", lastPaidYear: 2026 }),
    );
    await assertSucceeds(setDoc(own, { email: "new@example.com" }));
  });
});

describe("private details", () => {
  it("are for the member and admins only", async () => {
    await assertSucceeds(getDoc(doc(as(member), "memberPrivate", member.uid)));
    await assertSucceeds(getDoc(doc(as(admin), "memberPrivate", member.uid)));
    for (const db of [as(teammate), as(board), as(unpaid), visitor()]) {
      await assertFails(getDoc(doc(db, "memberPrivate", member.uid)));
    }
  });
});

describe("payments", () => {
  const payment = "memberPayments/payment-teammate";

  it("can be read by their owner, the board and admins", async () => {
    for (const person of [teammate, board, admin]) {
      await assertSucceeds(getDoc(doc(as(person), payment)));
    }
    for (const db of [as(member), as(unpaid), visitor()]) {
      await assertFails(getDoc(doc(db, payment)));
    }
  });

  it("can't be recorded by members", async () => {
    await assertFails(
      addDoc(collection(as(unpaid), "memberPayments"), {
        userId: unpaid.uid,
        year: 2026,
        status: "confirmed",
        purpose: "dues",
        membershipType: "full",
      }),
    );
  });
});

describe("admins", () => {
  it("nobody can make themselves an admin", async () => {
    for (const person of [member, board, oldFlag, admin]) {
      const db = as(person);
      await assertFails(
        setDoc(doc(db, "admin", person.uid), { isAdmin: true }),
      );
    }
  });

  it("only admins can change tournaments", async () => {
    const path = `tournaments/${tournaments.open.id}`;
    const change = { title: "Changed" };
    await assertSucceeds(updateDoc(doc(as(admin), path), change));
    for (const db of [as(member), as(board), as(oldFlag), visitor()]) {
      await assertFails(updateDoc(doc(db, path), change));
      await assertFails(deleteDoc(doc(db, path)));
    }
  });

  it("lose access as soon as their admin document is deleted", async () => {
    const path = `tournaments/${tournaments.open.id}`;
    await env.withSecurityRulesDisabled((context) =>
      deleteDoc(doc(context.firestore(), "admin", admin.uid)),
    );
    await assertFails(updateDoc(doc(as(admin), path), { title: "Changed" }));
  });
});

describe("tournament registration", () => {
  const registrations = (person: Person, id: string) =>
    collection(as(person), "tournaments", id, "registrations");
  const team = (owner: Person, ...others: Person[]) => ({
    ownerId: owner.uid,
    team: [owner, ...others].map((p) => ({
      id: p.uid,
      displayName: p.firstName,
    })),
    registeredAt: serverTimestamp(),
  });
  // A team already in the closed tournament, registered before it closed.
  const closedTeam = async () => {
    const path = `tournaments/${tournaments.closed.id}/registrations/early`;
    await env.withSecurityRulesDisabled((context) =>
      setDoc(doc(context.firestore(), path), team(member, teammate)),
    );
    return path;
  };

  it("works while the window is open", async () => {
    await assertSucceeds(
      addDoc(
        registrations(member, tournaments.open.id),
        team(member, teammate),
      ),
    );
  });

  it("is refused once the window has closed, except for admins", async () => {
    const closed = tournaments.closed.id;
    await assertFails(
      addDoc(registrations(member, closed), team(member, teammate)),
    );
    await assertSucceeds(
      addDoc(registrations(admin, closed), team(member, teammate)),
    );
  });

  it("is refused for the wrong team size or someone else's team", async () => {
    const open = registrations(member, tournaments.open.id);
    await assertFails(addDoc(open, team(member)));
    await assertFails(addDoc(open, team(member, teammate, board)));
    await assertFails(addDoc(open, team(teammate, board)));
  });

  it("can be changed only by the team's owner or an admin", async () => {
    const created = await addDoc(
      registrations(member, tournaments.open.id),
      team(member, teammate),
    );
    await assertFails(deleteDoc(doc(as(board), created.path)));
    await assertFails(deleteDoc(doc(as(teammate), created.path)));
    await assertSucceeds(deleteDoc(doc(as(member), created.path)));
  });

  it("can't be created with a chosen or missing registration time", async () => {
    const open = registrations(member, tournaments.open.id);
    const { registeredAt: _, ...untimed } = team(member, teammate);
    await assertFails(addDoc(open, untimed));
    await assertFails(
      addDoc(open, { ...untimed, registeredAt: Timestamp.fromMillis(0) }),
    );
  });

  it("lets the owner edit a valid team but not its owner or place in line", async () => {
    const { path } = await addDoc(
      registrations(member, tournaments.open.id),
      team(member, teammate),
    );
    const mine = doc(as(member), path);
    const { registeredAt: _, ...edited } = team(member, board);
    await assertSucceeds(setDoc(mine, edited, { merge: true }));

    await assertFails(
      updateDoc(mine, { registeredAt: Timestamp.fromMillis(0) }),
    );
    await assertFails(updateDoc(mine, { registeredAt: serverTimestamp() }));
    await assertFails(updateDoc(mine, { registeredAt: deleteField() }));
    await assertFails(updateDoc(mine, { ownerId: board.uid }));
    await assertFails(updateDoc(mine, { team: team(member).team }));
    await assertFails(updateDoc(mine, { team: team(teammate, board).team }));
  });

  it("can't be changed or canceled by its owner after closing", async () => {
    const path = await closedTeam();
    const mine = doc(as(member), path);
    await assertFails(updateDoc(mine, { openSpotsOptIn: true }));
    await assertFails(deleteDoc(mine));

    const asAdmin = doc(as(admin), path);
    await assertSucceeds(updateDoc(asAdmin, { openSpotsOptIn: true }));
    await assertSucceeds(deleteDoc(asAdmin));
  });
});

describe("public pages", () => {
  it("visitors can read tournaments and membership settings", async () => {
    await assertSucceeds(getDocs(collection(visitor(), "tournaments")));
    await assertSucceeds(
      getDoc(doc(visitor(), "config", "membershipSettings")),
    );
  });

  it("only admins can see draft announcements", async () => {
    const published = await assertSucceeds(
      getDocs(
        query(
          collection(visitor(), "blogPosts"),
          where("status", "==", "published"),
        ),
      ),
    );
    expect(published.size).toBe(1);
    await assertFails(getDoc(doc(visitor(), "blogPosts", "draft")));
    await assertFails(getDoc(doc(as(member), "blogPosts", "draft")));
    await assertSucceeds(getDoc(doc(as(admin), "blogPosts", "draft")));
  });
});
