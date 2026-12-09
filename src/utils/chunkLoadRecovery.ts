import * as Sentry from "@sentry/react";

/**
 * Recovers from lazy route chunks that fail to load, usually because a deploy
 * replaced the hashed bundle the open page still references: reload once to
 * pick up the new build. Offline, a reload can't fetch anything new, so the
 * route error boundary explains instead.
 */
export const CHUNK_RELOAD_GUARD_KEY = "rgc:chunk-reload-attempted";

export function isChunkLoadFailureMessage(message: string): boolean {
  const normalized = message.toLowerCase();
  return (
    normalized.includes("failed to fetch dynamically imported module") ||
    normalized.includes("importing a module script failed") ||
    normalized.includes("not a valid javascript mime type") ||
    normalized.includes("loading chunk")
  );
}

export function getErrorMessage(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "object" && value !== null) {
    const maybeError = value as { message?: unknown };
    if (typeof maybeError.message === "string") return maybeError.message;
  }
  return "";
}

export function isChunkLoadError(error: unknown): boolean {
  return isChunkLoadFailureMessage(getErrorMessage(error));
}

/**
 * Reloads the page once per session to fetch the current build. Returns true
 * when a reload was started. `report: false` skips the Sentry event for
 * callers (like `Sentry.ErrorBoundary`) that already captured the error.
 */
export function reloadOnceForChunkFailure(
  error: unknown,
  { report = true }: { report?: boolean } = {},
): boolean {
  if (typeof window === "undefined") return false;

  // Without a connection the reload would only bring back the cached shell
  // and use up the one retry.
  if (navigator.onLine === false) return false;

  const hasReloaded = window.sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY);
  const isRetry = hasReloaded === "true";

  if (report) {
    Sentry.captureException(error, {
      level: "warning",
      tags: {
        error_type: "chunk_load_failure",
        recovery_attempted: !isRetry,
      },
      extra: {
        errorMessage: getErrorMessage(error),
        hasReloadedBefore: isRetry,
        userAgent: window.navigator?.userAgent ?? "unknown",
        url: window.location.href,
      },
    });
  }

  if (isRetry) return false;

  window.sessionStorage.setItem(CHUNK_RELOAD_GUARD_KEY, "true");
  window.location.reload();
  return true;
}

export function installChunkLoadRecovery(): void {
  if (typeof window === "undefined") return;

  window.addEventListener("error", (event) => {
    const message = event.message || getErrorMessage(event.error);
    if (isChunkLoadFailureMessage(message)) {
      reloadOnceForChunkFailure(event.error || new Error(message));
    }
  });

  window.addEventListener("unhandledrejection", (event) => {
    const message = getErrorMessage(event.reason);
    if (isChunkLoadFailureMessage(message)) {
      reloadOnceForChunkFailure(event.reason || new Error(message));
    }
  });
}
