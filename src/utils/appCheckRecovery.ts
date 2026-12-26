/**
 * Tracks whether Firebase App Check is failing in this tab, so whatever was
 * refused in the meantime can start again once a token is issued. Kept free of
 * Firebase imports so any module can use it.
 */
const RECOVERED_AT_KEY = "rgc:app-check-recovered-at";

let failing = false;
const listeners = new Set<() => void>();

function notifyRecovered(): void {
  for (const listener of [...listeners]) listener();
}

export function isAppCheckFailing(): boolean {
  return failing;
}

export function markAppCheckFailed(): void {
  failing = true;
}

export function markAppCheckSucceeded(): void {
  if (!failing) return;
  failing = false;
  // Firestore hears about the new token in the same pass as this call. Wait
  // for that, so it has started to reconnect before anything listens again.
  setTimeout(notifyRecovered, 0);
  // Tabs share one Firestore connection, so a failure here may have refused
  // listeners in other tabs too. Writing the key fires "storage" in them.
  try {
    window.localStorage.setItem(RECOVERED_AT_KEY, String(Date.now()));
  } catch {
    // Storage is blocked; the other tabs recover when reloaded.
  }
}

/** Calls `listener` each time App Check works again after failing. */
export function onAppCheckRecovered(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === RECOVERED_AT_KEY) notifyRecovered();
  });
}
