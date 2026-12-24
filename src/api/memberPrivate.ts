import {
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  type DocumentData,
} from "firebase/firestore";

import { db } from "@/config/firebase";
import type { User, UserProfilePayload } from "@/api/users";

/**
 * Details only the member and admins may read, stored in
 * `memberPrivate/{uid}`. They can't live in `users/{uid}`, which every paid
 * member can read. Keep the field list in step with `firestore.rules`.
 */
export type MemberPrivateDetails = Pick<
  UserProfilePayload,
  "birthYear" | "tShirtSize"
>;

export const MEMBER_PRIVATE = "memberPrivate";

export const memberPrivateRef = (uid: string) => doc(db, MEMBER_PRIVATE, uid);

function toDetails(data: DocumentData | undefined): MemberPrivateDetails {
  return {
    ...(typeof data?.birthYear === "number" && { birthYear: data.birthYear }),
    ...(typeof data?.tShirtSize === "string" && {
      tShirtSize: data.tShirtSize as MemberPrivateDetails["tShirtSize"],
    }),
  };
}

/**
 * Splits a profile payload into its private details (null when it has none)
 * and the rest, which goes to `users/{uid}`.
 */
export function splitPrivateDetails<T extends Partial<UserProfilePayload>>(
  data: T,
): {
  details: MemberPrivateDetails | null;
  rest: Omit<T, keyof MemberPrivateDetails>;
} {
  const { birthYear, tShirtSize, ...rest } = data;
  const details: MemberPrivateDetails = {
    ...(birthYear !== undefined && { birthYear }),
    ...(tShirtSize !== undefined && { tShirtSize }),
  };
  return { details: Object.keys(details).length > 0 ? details : null, rest };
}

/** The `memberPrivate/{uid}` payload for a merge write. */
export function privateDetailsPayload(details: MemberPrivateDetails) {
  return { ...details, updatedAt: serverTimestamp() };
}

/** One member's private details; only they and admins may read them. */
export async function getMemberPrivateDetails(
  uid: string,
): Promise<MemberPrivateDetails> {
  return toDetails((await getDoc(memberPrivateRef(uid))).data());
}

/** Admin-only: everyone's private details, keyed by uid. */
export async function getAllMemberPrivateDetails(): Promise<
  Map<string, MemberPrivateDetails>
> {
  const snap = await getDocs(collection(db, MEMBER_PRIVATE));
  return new Map(snap.docs.map((d) => [d.id, toDetails(d.data())]));
}

/** Admin screens: a member with their private details filled in. */
export function withPrivateDetails(
  user: User,
  details: ReadonlyMap<string, MemberPrivateDetails> | undefined,
): User {
  return { ...user, ...details?.get(user.id) };
}
