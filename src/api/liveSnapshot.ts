import {
  onSnapshot,
  type DocumentData,
  type DocumentReference,
  type DocumentSnapshot,
  type FirestoreError,
  type Query,
  type QuerySnapshot,
} from "firebase/firestore";

import { onAppCheckRecovered } from "@/utils/appCheckRecovery";

/**
 * `onSnapshot`, but a listener refused because App Check failed starts again
 * once App Check recovers. Firestore reports that as "permission-denied", the
 * same as a refusal by the rules, and never restarts a refused listener.
 * A refusal by the rules is not retried unless App Check was also failing.
 *
 * `error` is still called at once, so pages can stop loading; `next` runs
 * later if the listener recovers.
 */
export function onLiveSnapshot(
  target: DocumentReference<DocumentData>,
  next: (snap: DocumentSnapshot<DocumentData>) => void,
  error?: (error: FirestoreError) => void,
): () => void;
export function onLiveSnapshot(
  target: Query<DocumentData>,
  next: (snap: QuerySnapshot<DocumentData>) => void,
  error?: (error: FirestoreError) => void,
): () => void;
export function onLiveSnapshot(
  target: DocumentReference<DocumentData> | Query<DocumentData>,
  next: (snap: never) => void,
  error?: (error: FirestoreError) => void,
): () => void {
  let active = true;
  let unsubscribe = () => {};
  let stopWaiting = () => {};

  const start = () => {
    unsubscribe = onSnapshot(
      target as Query<DocumentData>,
      next as (snap: QuerySnapshot<DocumentData>) => void,
      (err) => {
        if (active && err.code === "permission-denied") {
          stopWaiting();
          stopWaiting = onAppCheckRecovered(() => {
            stopWaiting();
            unsubscribe();
            start();
          });
        }
        if (error) error(err);
        else console.error("Uncaught error in Firestore listener", err);
      },
    );
  };
  start();

  return () => {
    active = false;
    stopWaiting();
    unsubscribe();
  };
}
