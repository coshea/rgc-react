// Fills the running emulators with made-up data. It only ever talks to
// 127.0.0.1 and the demo-rgc project, so it can't reach production.
//
// Run by the Playwright tests before each test, and by `npm run dev:demo`.
import { pathToFileURL } from "node:url";

import { getSeasonYear } from "../src/utils/season.ts";
import { fullName, PASSWORD, people, thisYear, type Person } from "./people.ts";

const PROJECT = "demo-rgc";
const AUTH = "http://127.0.0.1:9099";
const FIRESTORE = "http://127.0.0.1:8080";
const DAY = 24 * 60 * 60 * 1000;

// The emulators treat this token as the project owner, which skips the rules.
const OWNER = {
  Authorization: "Bearer owner",
  "Content-Type": "application/json",
};

type Data = Record<string, unknown>;

async function call(method: string, url: string, body?: Data) {
  const response = await fetch(url, {
    method,
    headers: OWNER,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    throw new Error(
      `${method} ${url}: ${response.status} ${await response.text()}`,
    );
  }
  return response.json() as Promise<Data>;
}

function toFirestoreValue(value: unknown): Data {
  if (value === null) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    return Number.isInteger(value)
      ? { integerValue: String(value) }
      : { doubleValue: value };
  }
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map(toFirestoreValue) } };
  }
  return { mapValue: { fields: toFields(value as Data) } };
}

const toFields = (data: Data) =>
  Object.fromEntries(
    Object.entries(data).map(([key, value]) => [key, toFirestoreValue(value)]),
  );

/** Date-only values (tournament dates) are stored as midnight UTC. */
function utcMidnight(daysFromNow: number): Date {
  const day = new Date(Date.now() + daysFromNow * DAY);
  return new Date(day.toISOString().slice(0, 10));
}

export const tournaments = {
  open: { id: "open-scramble", title: "Demo Two-Person Scramble" },
  closed: { id: "closed-classic", title: "Demo Closed Classic" },
  finished: { id: "finished-open", title: "Demo Finished Open" },
};

function documents(): Record<string, Data> {
  const now = new Date();
  const docs: Record<string, Data> = {
    "config/membershipSettings": {
      registrationOpen: true,
      fullMembershipPrice: 100,
      handicapMembershipPrice: 50,
      automatedMemberEmailsEnabled: false,
    },
    [`tournaments/${tournaments.open.id}`]: {
      title: tournaments.open.title,
      description: "Open for registration.",
      detailsMarkdown: "Shotgun start.",
      date: utcMidnight(30),
      players: 2,
      prizePool: 500,
      tee: "Blue",
      registrationStart: new Date(now.getTime() - 7 * DAY),
      registrationEnd: new Date(now.getTime() + 20 * DAY),
    },
    [`tournaments/${tournaments.closed.id}`]: {
      title: tournaments.closed.title,
      description: "Registration is over.",
      date: utcMidnight(10),
      players: 2,
      prizePool: 300,
      tee: "White",
      registrationStart: new Date(now.getTime() - 20 * DAY),
      registrationEnd: new Date(now.getTime() - 1 * DAY),
    },
    [`tournaments/${tournaments.finished.id}`]: {
      title: tournaments.finished.title,
      description: "Played earlier this year.",
      date: new Date(Date.UTC(getSeasonYear(), 0, 2)),
      players: 1,
      prizePool: 200,
      tee: "Blue",
      status: "Completed",
      winnerGroups: [
        {
          id: "overall",
          label: "Overall",
          type: "overall",
          order: 0,
          winners: [
            {
              id: "first",
              place: 1,
              prizeAmount: 125,
              competitors: [
                {
                  userId: people.teammate.uid,
                  displayName: fullName(people.teammate),
                },
              ],
            },
          ],
        },
      ],
    },
    "championships/last-year": {
      year: getSeasonYear() - 1,
      championshipType: "club-champion",
      winnerNames: [fullName(people.board)],
      winnerIds: [people.board.uid],
      isHistorical: true,
      createdAt: now,
      updatedAt: now,
    },
    "findAGame/teammate-post": {
      type: "needPlayers",
      date: utcMidnight(5).toISOString().slice(0, 10),
      time: "09:30",
      openSpots: 2,
      ownerId: people.teammate.uid,
      createdAt: now,
    },
    "memberPayments/payment-teammate": {
      userId: people.teammate.uid,
      year: thisYear,
      amount: 100,
      purpose: "dues",
      membershipType: "full",
      status: "confirmed",
      method: "check",
      createdAt: now,
    },
    "blogPosts/welcome": {
      title: "Welcome to the demo club",
      slug: "welcome",
      content: "Made-up news for testing.",
      excerpt: "Made-up news for testing.",
      authorId: people.admin.uid,
      authorName: fullName(people.admin),
      status: "published",
      category: "news",
      isPinned: false,
      publishedAt: now,
      createdAt: now,
      updatedAt: now,
    },
    "blogPosts/draft": {
      title: "Unfinished draft",
      slug: "draft",
      content: "Not ready.",
      authorId: people.admin.uid,
      authorName: fullName(people.admin),
      status: "draft",
      category: "news",
      createdAt: now,
      updatedAt: now,
    },
  };

  for (const person of Object.values<Person>(people)) {
    docs[`users/${person.uid}`] = {
      firstName: person.firstName,
      lastName: person.lastName,
      displayName: fullName(person),
      email: person.email,
      phone: person.phone,
      createdAt: now,
      updatedAt: now,
      ...person.profile,
    };
    docs[`memberPrivate/${person.uid}`] = { birthYear: 1970, tShirtSize: "L" };
    if (person.isAdmin) docs[`admin/${person.uid}`] = { isAdmin: true };
  }
  return docs;
}

/** Deletes everything in the emulators, then adds the made-up data. */
export async function seed(): Promise<void> {
  await Promise.all([
    call("DELETE", `${AUTH}/emulator/v1/projects/${PROJECT}/accounts`),
    call(
      "DELETE",
      `${FIRESTORE}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`,
    ),
  ]);

  const root = `projects/${PROJECT}/databases/(default)/documents`;
  await Promise.all([
    call("POST", `${FIRESTORE}/v1/${root}:commit`, {
      writes: Object.entries(documents()).map(([path, data]) => ({
        update: { name: `${root}/${path}`, fields: toFields(data) },
      })),
    }),
    ...Object.values<Person>(people).map((person) =>
      call(
        "POST",
        `${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts`,
        {
          localId: person.uid,
          email: person.email,
          password: PASSWORD,
          displayName: fullName(person),
          emailVerified: true,
        },
      ),
    ),
  ]);
}

function fromFirestoreValue(value: Data): unknown {
  const [type, raw] = Object.entries(value)[0];
  if (type === "integerValue") return Number(raw);
  if (type === "arrayValue") {
    return ((raw as { values?: Data[] }).values ?? []).map(fromFirestoreValue);
  }
  if (type === "mapValue") {
    return fromFields((raw as { fields?: Record<string, Data> }).fields);
  }
  return raw;
}

const fromFields = (fields: Record<string, Data> = {}): Data =>
  Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [
      key,
      fromFirestoreValue(value),
    ]),
  );

/** What a collection holds now, read as the project owner. */
export async function readCollection(path: string): Promise<Data[]> {
  const root = `projects/${PROJECT}/databases/(default)/documents`;
  const result = await call(
    "GET",
    `${FIRESTORE}/v1/${root}/${path}?pageSize=300`,
  );
  const documents = (result.documents ?? []) as {
    name: string;
    fields?: Record<string, Data>;
  }[];
  return documents.map((d) => ({
    ...fromFields(d.fields),
    id: d.name.split("/").at(-1),
  }));
}

/** One document's data now, or undefined if it doesn't exist. */
export async function readDocument(path: string): Promise<Data | undefined> {
  const [collection, id] = [
    path.slice(0, path.lastIndexOf("/")),
    path.slice(path.lastIndexOf("/") + 1),
  ];
  return (await readCollection(collection)).find((d) => d.id === id);
}

/** The latest sign-in link "emailed" to an address. */
export async function latestSignInLink(email: string): Promise<string> {
  const result = await call(
    "GET",
    `${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`,
  );
  const codes = (result.oobCodes ?? []) as {
    email: string;
    requestType: string;
    oobLink: string;
  }[];
  const link = codes
    .filter((c) => c.email === email && c.requestType === "EMAIL_SIGNIN")
    .at(-1)?.oobLink;
  if (!link) throw new Error(`No sign-in link was sent to ${email}`);
  return link;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await seed();
  console.log("\nDemo accounts (all use the password in e2e/people.ts):");
  for (const [role, person] of Object.entries<Person>(people)) {
    console.log(`  ${role.padEnd(9)} ${person.email}`);
  }
}
