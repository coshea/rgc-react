import * as Sentry from "@sentry/react";
import { TournamentStatus } from "@/types/tournament";
import { getStatus, parseToDate } from "@/utils/tournamentStatus";
import { isFirestoreOfflineError } from "@/utils/firebaseErrors";
// Centralized tournament-related Firestore access.
// Components and hooks should import ONLY from this module (or hooks built atop it),
// not directly from '@/config/firebase' or 'firebase/firestore'. This enables
// easier code-splitting (via dynamic import of this module) and keeps low-level
// SDK usage consolidated per project conventions.

import { db } from "@/config/firebase";
import { onLiveSnapshot } from "@/api/liveSnapshot";
import {
  doc,
  collection,
  collectionGroup,
  query,
  orderBy,
  deleteDoc,
  FirestoreError,
  getDoc,
  where,
  getDocs,
  limit,
  addDoc,
  setDoc,
  updateDoc,
  serverTimestamp,
  getCountFromServer,
  QueryDocumentSnapshot,
  DocumentData,
} from "firebase/firestore";

// Real-time listener for a single tournament document.
export function onTournament(
  id: string,
  next: (snap: any) => void,
  error?: (error: FirestoreError) => void,
) {
  const ref = doc(db, "tournaments", id);
  return onLiveSnapshot(ref, next, error);
}

// Real-time listener for tournament registrations (ordered by registeredAt asc).
export function onTournamentRegistrations(
  tournamentId: string,
  next: (snap: any) => void,
  error?: (error: FirestoreError) => void,
) {
  const col = collection(db, "tournaments", tournamentId, "registrations");
  const q = query(col, orderBy("registeredAt", "asc"));
  return onLiveSnapshot(q, next, error);
}

// Real-time listener for all tournaments ordered by date.
export function onAllTournaments(
  next: (snap: any) => void,
  error?: (error: FirestoreError) => void,
) {
  const col = collection(db, "tournaments");
  const q = query(col, orderBy("date", "asc"));
  return onLiveSnapshot(q, next, error);
}

// Delete a tournament by id.
export async function deleteTournament(id: string) {
  await deleteDoc(doc(db, "tournaments", id));
}

export function mapTournamentDoc(d: any) {
  const data: any = d.data();
  const dateField =
    data.date && typeof data.date.toDate === "function"
      ? data.date.toDate()
      : data.date
        ? new Date(data.date)
        : new Date();
  const registrationStart = parseToDate(data.registrationStart);
  const registrationEnd = parseToDate(data.registrationEnd);
  const status: TournamentStatus = getStatus({
    status: data.status as TournamentStatus | undefined,
    registrationStart,
    registrationEnd,
  });
  return {
    firestoreId: d.id,
    title: data.title,
    date: dateField,
    description: data.description,
    detailsMarkdown: data.detailsMarkdown || data.details || "",
    players: data.players,
    status,
    registrationStart,
    registrationEnd,
    registrationOpeningNotificationEnabled:
      data.registrationOpeningNotificationEnabled !== false,
    icon: data.icon,
    href: data.href,
    prizePool: data.prizePool || 0,
    winnerGroups: data.winnerGroups || [],
    bracketRoundPayouts: data.bracketRoundPayouts || [],
    tee: data.tee || "Mixed",
    assignedTeeTimes: Boolean(data.assignedTeeTimes),
    maxTeams: typeof data.maxTeams === "number" ? data.maxTeams : undefined,
    previousTournamentId: data.previousTournamentId,
    weather: data.weather,
    goldTeesEnabled: Boolean(data.goldTeesEnabled),
    bracketPublished: Boolean(data.bracketPublished),
    bracketNotificationsDisabled: Boolean(data.bracketNotificationsDisabled),
  };
}

// One-off fetch for a single tournament (non real-time) used in register flow.
export async function fetchTournament(id: string) {
  const ref = doc(db, "tournaments", id);
  const snap = await getDoc(ref);
  return snap.exists()
    ? mapTournamentDoc({ id: snap.id, data: () => snap.data() })
    : null;
}

// Fetch an existing registration for a user (first match) or null.
export async function fetchUserRegistration(tournamentId: string, uid: string) {
  const col = collection(db, "tournaments", tournamentId, "registrations");
  const q = query(col, where("ownerId", "==", uid));
  const snaps = await getDocs(q);
  if (snaps.empty) return null;
  const d = snaps.docs[0];
  return { id: d.id, ...(d.data() ?? {}) };
}

export interface RegistrationMember {
  id: string;
  displayName: string;
  /** When true, this player will play from the gold (senior) tees */
  goldTee?: boolean;
}
export interface RegistrationPayload {
  team: RegistrationMember[];
  ownerId: string;
  /** When true, the captain opts in to advertising open spots on the team. */
  openSpotsOptIn?: boolean;
}

// Create or update a registration. If registrationId provided, merges; else adds.
export async function upsertRegistration(
  tournamentId: string,
  registrationId: string | null,
  payload: RegistrationPayload,
) {
  // memberIds is a derived flat array of team member IDs stored alongside the
  // registration to enable efficient collectionGroup queries (array-contains).
  const memberIds = payload.team.map((m) => m.id);

  // When creating a new registration, stamp it with the server timestamp so
  // ordering by `registeredAt` reflects the original registration time.
  // When updating an existing registration, DO NOT modify `registeredAt` to
  // preserve original ordering.
  if (registrationId) {
    const ref = doc(
      db,
      "tournaments",
      tournamentId,
      "registrations",
      registrationId,
    );
    // Merge the payload but intentionally omit `registeredAt` so the existing
    // value remains unchanged.
    await setDoc(ref, { ...payload, memberIds }, { merge: true });
    return registrationId;
  }

  const col = collection(db, "tournaments", tournamentId, "registrations");
  const created = await addDoc(col, {
    ...payload,
    memberIds,
    registeredAt: serverTimestamp(),
  });
  return created.id;
}

export async function deleteRegistration(
  tournamentId: string,
  registrationId: string,
) {
  const ref = doc(
    db,
    "tournaments",
    tournamentId,
    "registrations",
    registrationId,
  );
  await deleteDoc(ref);
}

// Fetch all registrations for a tournament (non real-time) used for conflict detection
export async function fetchAllRegistrations(tournamentId: string) {
  const colRef = collection(db, "tournaments", tournamentId, "registrations");
  const snaps = await getDocs(colRef);
  return snaps.docs.map((d) => ({ id: d.id, ...(d.data() ?? {}) }));
}

// ── Looking For Team ─────────────────────────────────────────────────────────
// Sub-collection: tournaments/{tournamentId}/lookingForTeam/{uid}
// One document per user. Document ID == the user's UID.

export interface LookingForTeamPost {
  /** Firestore document ID (== ownerId) */
  id: string;
  ownerId: string;
  createdAt: Date;
}

/** Real-time listener for the lookingForTeam sub-collection. */
export function onLookingForTeam(
  tournamentId: string,
  next: (posts: LookingForTeamPost[]) => void,
  error?: (err: FirestoreError) => void,
) {
  const col = collection(db, "tournaments", tournamentId, "lookingForTeam");
  const q = query(col, orderBy("createdAt", "asc"));
  return onLiveSnapshot(
    q,
    (snap) => {
      const posts: LookingForTeamPost[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: data.ownerId as string,
          createdAt: data.createdAt?.toDate?.() ?? new Date(),
        };
      });
      next(posts);
    },
    error,
  );
}

/** Create or overwrite the current user's "looking for team" post. */
export async function setLookingForTeamPost(tournamentId: string, uid: string) {
  const ref = doc(db, "tournaments", tournamentId, "lookingForTeam", uid);
  await setDoc(ref, {
    ownerId: uid,
    createdAt: serverTimestamp(),
  });
}

/** Delete the current user's "looking for team" post. */
export async function deleteLookingForTeamPost(
  tournamentId: string,
  uid: string,
) {
  const ref = doc(db, "tournaments", tournamentId, "lookingForTeam", uid);
  await deleteDoc(ref);
}

// Fetch only the registration count for a tournament using Firestore count aggregation.
// Much cheaper than fetchAllRegistrations — reads zero document fields.
export async function fetchRegistrationCount(
  tournamentId: string,
): Promise<number> {
  const colRef = collection(db, "tournaments", tournamentId, "registrations");
  const snap = await getCountFromServer(colRef);
  return snap.data().count;
}

/** Toggle bracket visibility for non-admin users. */
export async function setBracketPublished(
  tournamentId: string,
  published: boolean,
) {
  const ref = doc(db, "tournaments", tournamentId);
  await updateDoc(ref, { bracketPublished: published });
}

// ── User upcoming registrations ───────────────────────────────────────────────

export interface UserRegistrationWithTournament {
  registration: {
    id: string;
    ownerId: string;
    team: RegistrationMember[];
    openSpotsOptIn?: boolean;
    registeredAt?: Date;
  };
  tournament: ReturnType<typeof mapTournamentDoc>;
  /** True when the team is past the tournament's `maxTeams` cap. */
  isWaitlisted: boolean;
}

/**
 * IDs of the teams that have a place, or null when none can be waitlisted: no
 * cap, or the cap isn't reached. Uses the same order as the tournament page.
 */
async function fetchPlacedTeamIds(
  tournamentId: string,
  maxTeams: number | undefined,
): Promise<Set<string> | null> {
  if (!maxTeams || !Number.isFinite(maxTeams) || maxTeams <= 0) return null;
  const cap = Math.ceil(maxTeams);
  const snap = await getDocs(
    query(
      collection(db, "tournaments", tournamentId, "registrations"),
      orderBy("registeredAt", "asc"),
      limit(cap),
    ),
  );
  return snap.docs.length < cap ? null : new Set(snap.docs.map((d) => d.id));
}

/**
 * Today's calendar date as midnight UTC, which is how tournament dates are
 * stored (date-only). Tournaments happening today still count as upcoming.
 */
function todayAsUtcMidnight(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

function toUserRegistration(
  regDoc: QueryDocumentSnapshot<DocumentData>,
  tournament: ReturnType<typeof mapTournamentDoc>,
  uid: string,
  placedTeamIds: Set<string> | null,
): UserRegistrationWithTournament {
  const regData = regDoc.data();
  const team = Array.isArray(regData.team)
    ? (regData.team as RegistrationMember[])
    : [];
  const ownerId = typeof regData.ownerId === "string" ? regData.ownerId : uid;
  const openSpotsOptIn =
    typeof regData.openSpotsOptIn === "boolean"
      ? regData.openSpotsOptIn
      : undefined;

  return {
    registration: {
      id: regDoc.id,
      ownerId,
      team,
      openSpotsOptIn,
      registeredAt: parseToDate(regData.registeredAt),
    },
    tournament,
    isWaitlisted: placedTeamIds !== null && !placedTeamIds.has(regDoc.id),
  };
}

/**
 * Fetch upcoming tournaments where the given user is registered (as owner or
 * team member).
 *
 * "Upcoming" means the tournament date is today or later and it has not been
 * manually marked Completed or Canceled.
 *
 * Two indexed collectionGroup queries find the user's registrations (as
 * captain via `ownerId`, as teammate via `memberIds`), then only the
 * referenced tournament documents are read. For upcoming tournaments with a
 * team cap, the teams within it are read too, to tell who is waitlisted. The
 * date filter runs in code so
 * tournaments whose `date` is stored as a string still match.
 *
 * Results are sorted by tournament date ascending.
 */
export async function fetchUserUpcomingRegistrations(
  uid: string,
): Promise<UserRegistrationWithTournament[]> {
  return Sentry.startSpan(
    { name: "fetchUserUpcomingRegistrations", op: "db.query" },
    async () => {
      try {
        const [ownedSnap, memberSnap] = await Promise.all([
          getDocs(
            query(
              collectionGroup(db, "registrations"),
              where("ownerId", "==", uid),
            ),
          ),
          getDocs(
            query(
              collectionGroup(db, "registrations"),
              where("memberIds", "array-contains", uid),
            ),
          ),
        ]);

        // Dedupe by full path: a captain matches both queries, and doc IDs
        // are only unique within one tournament.
        const regDocs = new Map<string, QueryDocumentSnapshot<DocumentData>>();
        for (const d of [...ownedSnap.docs, ...memberSnap.docs]) {
          regDocs.set(d.ref.path, d);
        }
        if (regDocs.size === 0) return [];

        const tournamentIds = new Set<string>();
        for (const d of regDocs.values()) {
          const tournamentId = d.ref.parent.parent?.id;
          if (tournamentId) tournamentIds.add(tournamentId);
        }

        // Offline, getDoc throws "unavailable" for a tournament that isn't in
        // the device cache. Skip just that one so the cached registrations
        // still show; the next online refetch fills it in.
        const tournamentSnaps = await Promise.all(
          Array.from(tournamentIds, (id) =>
            getDoc(doc(db, "tournaments", id)).catch((error: unknown) => {
              if (isFirestoreOfflineError(error)) return null;
              throw error;
            }),
          ),
        );
        const today = todayAsUtcMidnight().getTime();
        const upcomingById = new Map<
          string,
          ReturnType<typeof mapTournamentDoc>
        >();
        for (const tSnap of tournamentSnaps) {
          if (!tSnap?.exists()) continue;
          const tournament = mapTournamentDoc(tSnap);
          if (
            tournament.status === TournamentStatus.Completed ||
            tournament.status === TournamentStatus.Canceled ||
            tournament.date.getTime() < today
          ) {
            continue;
          }
          upcomingById.set(tSnap.id, tournament);
        }

        const placedTeamIds = new Map(
          await Promise.all(
            Array.from(
              upcomingById,
              async ([id, { maxTeams }]) =>
                [id, await fetchPlacedTeamIds(id, maxTeams)] as const,
            ),
          ),
        );

        const results: UserRegistrationWithTournament[] = [];
        for (const d of regDocs.values()) {
          const tournamentId = d.ref.parent.parent?.id ?? "";
          const tournament = upcomingById.get(tournamentId);
          if (tournament) {
            results.push(
              toUserRegistration(
                d,
                tournament,
                uid,
                placedTeamIds.get(tournamentId) ?? null,
              ),
            );
          }
        }

        return results.sort(
          (a, b) => a.tournament.date.getTime() - b.tournament.date.getTime(),
        );
      } catch (error) {
        Sentry.captureException(error);
        throw error;
      }
    },
  );
}
