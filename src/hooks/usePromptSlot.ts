import { useEffect, useSyncExternalStore } from "react";

/**
 * Coordinates the bottom-right floating prompts so they never stack. The
 * notifications prompt claims the slot while it is on screen; lower-priority
 * prompts (installing the app) wait until it's free.
 */
let claims = 0;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Holds the prompt slot for as long as the calling component is mounted. */
export function useClaimPromptSlot(): void {
  useEffect(() => {
    claims += 1;
    emit();
    return () => {
      claims -= 1;
      emit();
    };
  }, []);
}

/** True while a higher-priority prompt holds the slot. */
export function usePromptSlotTaken(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => claims > 0,
    () => false,
  );
}
