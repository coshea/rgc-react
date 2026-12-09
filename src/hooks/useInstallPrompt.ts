import { useCallback, useState, useSyncExternalStore } from "react";

import {
  getCanPromptInstall,
  isIosDevice,
  isStandaloneApp,
  promptInstall,
  subscribeInstallPrompt,
} from "@/utils/pwa";
import { AnalyticsEvent, trackEvent } from "@/utils/analytics";

/** localStorage key holding when the member last said "Not now". */
export const INSTALL_PROMPT_DISMISSED_KEY = "rgc_install_prompt_dismissed_at";
/** Ask again after this long. */
export const INSTALL_PROMPT_SNOOZE_MS = 60 * 24 * 60 * 60 * 1000;

/** How this browser installs the app: its own dialog, or iOS Share steps. */
export type InstallMode = "native" | "ios";

function readDismissed(): boolean {
  try {
    const raw = window.localStorage.getItem(INSTALL_PROMPT_DISMISSED_KEY);
    if (!raw) return false;
    const dismissedAt = Number(raw);
    return (
      Number.isFinite(dismissedAt) &&
      Date.now() - dismissedAt < INSTALL_PROMPT_SNOOZE_MS
    );
  } catch {
    return false;
  }
}

function saveDismissed() {
  try {
    window.localStorage.setItem(
      INSTALL_PROMPT_DISMISSED_KEY,
      String(Date.now()),
    );
  } catch {
    // Storage can be unavailable (private mode); hide for this visit only.
  }
}

export interface UseInstallPromptReturn {
  /** null when the app is installed, can't be installed, or was snoozed. */
  mode: InstallMode | null;
  /** Shows the native dialog (native mode). Call from a press handler. */
  install: () => Promise<void>;
  /** Hides the prompt for INSTALL_PROMPT_SNOOZE_MS. */
  dismiss: () => void;
}

export function useInstallPrompt(): UseInstallPromptReturn {
  const canPrompt = useSyncExternalStore(
    subscribeInstallPrompt,
    getCanPromptInstall,
    () => false,
  );
  const [dismissed, setDismissed] = useState(readDismissed);

  const dismiss = useCallback(() => {
    saveDismissed();
    setDismissed(true);
    trackEvent(AnalyticsEvent.PWA_INSTALL_DISMISSED, {
      method: canPrompt ? "native" : "ios_instructions",
    });
  }, [canPrompt]);

  const install = useCallback(async () => {
    const outcome = await promptInstall();
    // A declined native dialog can't be reopened until Chrome offers again.
    if (outcome === "dismissed") {
      saveDismissed();
      setDismissed(true);
    }
  }, []);

  let mode: InstallMode | null = null;
  if (!dismissed && !isStandaloneApp()) {
    if (canPrompt) mode = "native";
    else if (isIosDevice()) mode = "ios";
  }

  return { mode, install, dismiss };
}
