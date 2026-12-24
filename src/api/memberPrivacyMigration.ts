import * as Sentry from "@sentry/react";
import {
  collection,
  deleteField,
  doc,
  getDocs,
  query,
  where,
  writeBatch,
} from "firebase/firestore";

import {
  getAllMemberPrivateDetails,
  memberPrivateRef,
  privateDetailsPayload,
  type MemberPrivateDetails,
} from "@/api/memberPrivate";
import type { MembershipPayment } from "@/api/membership";
import type { User } from "@/api/users";
import { db } from "@/config/firebase";
import { hasEverPaid } from "@/utils/membership";

export interface MemberPrivacyChange {
  user: User;
  /** Birth year or shirt size is still in `users/{uid}`. */
  movesDetails: boolean;
  /** Values to copy; empty when `memberPrivate` already has newer ones. */
  details: MemberPrivateDetails;
  /** Year to record for someone with a confirmed payment but no paid year. */
  lastPaidYear?: number;
}

export interface MemberPrivacyPlan {
  changes: MemberPrivacyChange[];
  /** Accounts that can't see other members: no dues payment on record. */
  withoutAccess: User[];
}

/** Works out the one-time move without writing anything. */
export function planMemberPrivacyMigration(
  users: User[],
  confirmedPayments: Pick<MembershipPayment, "userId" | "year" | "purpose">[],
  existing: ReadonlyMap<string, MemberPrivateDetails>,
): MemberPrivacyPlan {
  const lastDuesYear = new Map<string, number>();
  for (const p of confirmedPayments) {
    if ((p.purpose ?? "dues") !== "dues") continue;
    lastDuesYear.set(
      p.userId,
      Math.max(p.year, lastDuesYear.get(p.userId) ?? 0),
    );
  }

  const changes: MemberPrivacyChange[] = [];
  const withoutAccess: User[] = [];
  for (const user of users) {
    const current = existing.get(user.id);
    const movesDetails = "birthYear" in user || "tShirtSize" in user;
    const details: MemberPrivateDetails = {
      ...(user.birthYear &&
        current?.birthYear === undefined && { birthYear: user.birthYear }),
      ...(user.tShirtSize &&
        current?.tShirtSize === undefined && { tShirtSize: user.tShirtSize }),
    };
    const paidYear = hasEverPaid(user) ? undefined : lastDuesYear.get(user.id);
    if (movesDetails || paidYear) {
      changes.push({
        user,
        movesDetails,
        details,
        ...(paidYear && { lastPaidYear: paidYear }),
      });
    }
    if (
      !user.isMigrated &&
      !user.boardMember &&
      !hasEverPaid(user) &&
      !paidYear
    ) {
      withoutAccess.push(user);
    }
  }
  return { changes, withoutAccess };
}

/** Admin-only: reads members and payments and returns the plan. */
export async function loadMemberPrivacyPlan(): Promise<MemberPrivacyPlan> {
  const [users, payments, existing] = await Promise.all([
    getDocs(collection(db, "users")),
    getDocs(
      query(
        collection(db, "memberPayments"),
        where("status", "==", "confirmed"),
      ),
    ),
    getAllMemberPrivateDetails(),
  ]);
  return planMemberPrivacyMigration(
    users.docs.map((d) => ({ ...d.data(), id: d.id }) as User),
    payments.docs.map((d) => d.data() as MembershipPayment),
    existing,
  );
}

/** Two writes per member at most, well under Firestore's 500 per batch. */
const MEMBERS_PER_BATCH = 200;

/** Admin-only: applies the plan. Each member's copy and removal are atomic. */
export async function applyMemberPrivacyChanges(
  changes: MemberPrivacyChange[],
): Promise<void> {
  await Sentry.startSpan(
    { op: "db.write", name: "applyMemberPrivacyChanges" },
    async () => {
      for (let i = 0; i < changes.length; i += MEMBERS_PER_BATCH) {
        const batch = writeBatch(db);
        for (const change of changes.slice(i, i + MEMBERS_PER_BATCH)) {
          if (Object.keys(change.details).length > 0) {
            batch.set(
              memberPrivateRef(change.user.id),
              privateDetailsPayload(change.details),
              { merge: true },
            );
          }
          batch.update(doc(db, "users", change.user.id), {
            ...(change.movesDetails && {
              birthYear: deleteField(),
              tShirtSize: deleteField(),
            }),
            ...(change.lastPaidYear && { lastPaidYear: change.lastPaidYear }),
          });
        }
        await batch.commit();
      }
    },
  );
}
