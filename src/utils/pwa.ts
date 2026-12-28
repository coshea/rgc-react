import * as Sentry from "@sentry/react";

import { addToast } from "@/providers/toast";
import { AnalyticsEvent, trackEvent } from "@/utils/analytics";

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------

/** iPhone, iPod or iPad (iPadOS reports itself as a touch Mac). */
export function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const isTouchMac =
    navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  return /iPad|iPhone|iPod/i.test(navigator.userAgent) || isTouchMac;
}

/** True when running as an installed app (Home Screen / app window). */
export function isStandaloneApp(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  const standaloneMedia =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(display-mode: standalone)").matches;
  const standaloneNavigator =
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return standaloneMedia || standaloneNavigator;
}

// ---------------------------------------------------------------------------
// Install prompt (Chromium's beforeinstallprompt)
// ---------------------------------------------------------------------------

/** Chromium-only event; not in the DOM lib types. */
export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
const installPromptListeners = new Set<() => void>();

function notifyInstallPromptListeners() {
  installPromptListeners.forEach((listener) => listener());
}

export function subscribeInstallPrompt(listener: () => void): () => void {
  installPromptListeners.add(listener);
  return () => installPromptListeners.delete(listener);
}

/** True when the browser has offered to install the app and we can prompt. */
export function getCanPromptInstall(): boolean {
  return deferredInstallPrompt !== null;
}

/**
 * Holds on to Chromium's install event so our own button can show the native
 * dialog later. Call once at startup, before React renders.
 */
export function installInstallPromptCapture(): void {
  if (typeof window === "undefined") return;

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event as BeforeInstallPromptEvent;
    notifyInstallPromptListeners();
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    notifyInstallPromptListeners();
    trackEvent(AnalyticsEvent.PWA_INSTALLED);
  });
}

/** Shows the native install dialog. Must be called from a user gesture. */
export async function promptInstall(): Promise<
  "accepted" | "dismissed" | "unavailable"
> {
  const event = deferredInstallPrompt;
  if (!event) return "unavailable";

  // The event can only be used once.
  deferredInstallPrompt = null;
  notifyInstallPromptListeners();

  try {
    await event.prompt();
    const { outcome } = await event.userChoice;
    trackEvent(
      outcome === "accepted"
        ? AnalyticsEvent.PWA_INSTALL_ACCEPTED
        : AnalyticsEvent.PWA_INSTALL_DISMISSED,
      { method: "native" },
    );
    return outcome;
  } catch (error) {
    Sentry.captureException(error, { level: "warning" });
    return "unavailable";
  }
}

// ---------------------------------------------------------------------------
// Offline files
// ---------------------------------------------------------------------------

/**
 * Asks the service worker to save the build files this page has loaded. On a
 * first visit they load before the worker is in control, so it never sees
 * them, and the browser may drop its own copies at any time.
 */
export async function saveLoadedAssetsOffline(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return;
  }
  const registration = await navigator.serviceWorker.ready;
  const paths = performance
    .getEntriesByType("resource")
    .map((entry) => new URL(entry.name, window.location.origin))
    .filter(
      (url) =>
        url.origin === window.location.origin &&
        url.pathname.startsWith("/assets/"),
    )
    .map((url) => url.pathname);
  registration.active?.postMessage({
    type: "SAVE_ASSETS",
    paths: [...new Set(paths)],
  });
}

// ---------------------------------------------------------------------------
// Update checks
// ---------------------------------------------------------------------------

/** Don't re-check more often than this when the app returns to the front. */
export const UPDATE_CHECK_MIN_INTERVAL_MS = 10 * 60 * 1000;
/** Background re-check while the app stays open and visible. */
export const UPDATE_CHECK_POLL_MS = 30 * 60 * 1000;

/** Fetches the deployed build id; null when it can't be read (e.g. offline). */
export async function fetchDeployedBuildId(): Promise<string | null> {
  try {
    const response = await fetch("/version.json", { cache: "no-store" });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    if (
      typeof body === "object" &&
      body !== null &&
      "buildId" in body &&
      typeof body.buildId === "string"
    ) {
      return body.buildId;
    }
    return null;
  } catch {
    return null;
  }
}

let updateToastShown = false;

function showUpdateToast() {
  if (updateToastShown) return;
  updateToastShown = true;
  addToast({
    title: "A new version is available",
    description: "Refresh to get the latest updates.",
    timeout: 0,
    action: {
      label: "Refresh",
      onPress: () => {
        trackEvent(AnalyticsEvent.APP_UPDATE_RELOAD);
        window.location.reload();
      },
    },
  });
}

/**
 * Checks for a new deploy and a new service worker. The page's hashed bundles
 * don't change while it stays open, which on an installed app can be days, so
 * offer a refresh when /version.json reports a different build.
 */
export async function checkForAppUpdate(
  registration?: ServiceWorkerRegistration,
): Promise<boolean> {
  if (navigator.onLine === false) return false;

  registration?.update().catch(() => undefined);

  const deployed = await fetchDeployedBuildId();
  if (!deployed || deployed === __APP_BUILD_ID__) return false;

  showUpdateToast();
  return true;
}

/**
 * Checks for updates now, when the app comes back to the front, and every so
 * often. The check at launch matters because a slow connection can open the
 * app from its saved copy.
 */
export function installAppUpdateChecks(
  registration?: ServiceWorkerRegistration,
): void {
  if (typeof document === "undefined") return;

  let lastCheck = -Infinity;
  const check = () => {
    if (document.visibilityState !== "visible") return;
    // An offline launch shouldn't use up the check due once back online.
    if (navigator.onLine === false) return;
    if (Date.now() - lastCheck < UPDATE_CHECK_MIN_INTERVAL_MS) return;
    lastCheck = Date.now();
    void checkForAppUpdate(registration);
  };

  document.addEventListener("visibilitychange", check);
  window.addEventListener("online", check);
  window.setInterval(check, UPDATE_CHECK_POLL_MS);
  check();
}

/** Test helper: resets module state between tests. */
export function resetPwaStateForTests(): void {
  deferredInstallPrompt = null;
  updateToastShown = false;
  installPromptListeners.clear();
}
