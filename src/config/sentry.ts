import { useEffect } from "react";
import {
  createRoutesFromChildren,
  matchRoutes,
  useLocation,
  useNavigationType,
} from "react-router-dom";
import * as Sentry from "@sentry/react";

const SENTRY_DSN =
  import.meta.env.VITE_SENTRY_DSN ??
  "https://fc000efe85e0fae20f18bfb05ee0ab21@o4510721156644864.ingest.us.sentry.io/4510721158283264";

const enabled =
  import.meta.env.PROD || import.meta.env.VITE_SENTRY_ENABLE_IN_DEV === "true";

// Sign-out terminates Firestore (clearOfflineData) and then reloads.
// Components that re-render for the signed-out user in that gap hit the
// terminated client, and requests still in flight fail with "Firestore
// shutting down"; the reload discards them, so those errors are dropped.
// Only for a short window, so a terminated client in any other situation (or
// a reload that never happens) is still reported.
const SIGN_OUT_TERMINATION_WINDOW_MS = 10_000;
let firestoreTerminatedForSignOutAt: number | null = null;

/** Call right before sign-out terminates Firestore. */
export function markFirestoreTerminatedForSignOut(now = Date.now()): void {
  firestoreTerminatedForSignOutAt = now;
}

export function isSignOutTerminationNoise(
  text: string,
  now = Date.now(),
): boolean {
  return (
    firestoreTerminatedForSignOutAt !== null &&
    now - firestoreTerminatedForSignOutAt <= SIGN_OUT_TERMINATION_WINDOW_MS &&
    /The client has already been terminated|Firestore shutting down/i.test(
      text,
    )
  );
}

/**
 * Firestore's live connection drops whenever a laptop sleeps, and the browser
 * reports the cut stream as an unhandled "Failed to fetch" with no stack
 * (RGC-REACT-2T). Firestore reconnects by itself. A failed `fetch()` in our own
 * code always has a stack (the SDK adds one if the browser doesn't), so it is
 * still reported.
 */
export function isDroppedStreamNoise(event: Sentry.ErrorEvent): boolean {
  const values = event.exception?.values ?? [];
  if (values.length !== 1) return false;
  const [{ type, value, mechanism, stacktrace }] = values;
  return (
    type === "TypeError" &&
    /^(?:Failed to fetch|Load failed|network error)$/i.test(value ?? "") &&
    mechanism?.type === "auto.browser.global_handlers.onunhandledrejection" &&
    !stacktrace?.frames?.length
  );
}

// Custom logger to match project guidelines
export const logger = {
  fmt: (strings: TemplateStringsArray, ...values: any[]) => {
    return strings.reduce((acc, str, i) => {
      const val = values[i];
      const formattedVal = typeof val === "object" ? JSON.stringify(val) : val;
      return acc + str + (i < values.length ? formattedVal : "");
    }, "");
  },
  trace: (msg: any, data?: any) => {
    Sentry.addBreadcrumb({
      category: "log",
      level: "debug",
      message: String(msg),
      data,
    });
  },
  debug: (msg: any, data?: any) => {
    Sentry.addBreadcrumb({
      category: "log",
      level: "debug",
      message: String(msg),
      data,
    });
  },
  // info/warn go to Sentry Logs (searchable, attached to the trace) rather
  // than creating issues. error/fatal also raise an issue so they alert.
  info: (msg: any, data?: Record<string, unknown>) => {
    Sentry.logger.info(String(msg), data);
  },
  warn: (msg: any, data?: Record<string, unknown>) => {
    Sentry.logger.warn(String(msg), data);
  },
  error: (msg: any, data?: Record<string, unknown>) => {
    Sentry.logger.error(String(msg), data);
    Sentry.captureMessage(String(msg), { level: "error", extra: data });
  },
  fatal: (msg: any, data?: Record<string, unknown>) => {
    Sentry.logger.fatal(String(msg), data);
    Sentry.captureMessage(String(msg), { level: "fatal", extra: data });
  },
  // Metrics
  count: (name: string, value: number = 1, data?: Record<string, unknown>) => {
    Sentry.metrics.count(name, value, data ? { attributes: data } : undefined);
  },
  gauge: (name: string, value: number, data?: Record<string, unknown>) => {
    Sentry.metrics.gauge(name, value, data ? { attributes: data } : undefined);
  },
  distribution: (
    name: string,
    value: number,
    data?: Record<string, unknown>,
  ) => {
    Sentry.metrics.distribution(
      name,
      value,
      data ? { attributes: data } : undefined,
    );
  },
};

function parseCsv(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((v) => v.trim())
    .filter((v) => v.length > 0);
}

function getSentryClient(): unknown {
  const sentry = Sentry as unknown as Record<string, unknown>;

  const getClient = sentry["getClient"];
  if (typeof getClient === "function") {
    return (getClient as () => unknown)();
  }

  // Check getCurrentScope (v7+) or getCurrentHub (legacy)
  for (const methodName of ["getCurrentScope", "getCurrentHub"]) {
    const getMethod = sentry[methodName];
    if (typeof getMethod === "function") {
      const result = (getMethod as () => unknown)();
      if (result && typeof result === "object") {
        const resultRecord = result as Record<string, unknown>;
        const resultGetClient = resultRecord["getClient"];
        if (typeof resultGetClient === "function") {
          return (resultGetClient as () => unknown)();
        }
      }
    }
  }

  return undefined;
}

if (enabled) {
  const isSmokeTest = new URLSearchParams(window.location.search).has(
    "sentryTest",
  );

  const tracesSampleRate = isSmokeTest
    ? 1.0
    : Number(
        import.meta.env.DEV
          ? "1.0"
          : (import.meta.env.VITE_SENTRY_TRACES_SAMPLE_RATE ?? "0.2"),
      );

  const replaysSessionSampleRate = isSmokeTest
    ? 1.0
    : Number(
        import.meta.env.DEV
          ? "1.0"
          : (import.meta.env.VITE_SENTRY_REPLAYS_SESSION_SAMPLE_RATE ?? "0.1"),
      );

  const replaysOnErrorSampleRate = Number(
    import.meta.env.VITE_SENTRY_REPLAYS_ON_ERROR_SAMPLE_RATE ?? "1.0",
  );

  Sentry.init({
    dsn: SENTRY_DSN,
    // CI sets VITE_SENTRY_ENVIRONMENT ("production" / "preview") so preview
    // channels, which are also built in production mode, stay separate.
    environment: import.meta.env.VITE_SENTRY_ENVIRONMENT || import.meta.env.MODE,

    // Privacy: keep PII off unless explicitly enabled. Leaving dataCollection
    // out keeps the SDK's no-PII default; an empty object turns on every
    // category, as sendDefaultPii: true used to.
    ...(import.meta.env.VITE_SENTRY_SEND_DEFAULT_PII === "true"
      ? { dataCollection: {} }
      : {}),

    // Suppress only the known non-actionable abort noise from Firebase's internal
    // Firestore/webchannel transport when listeners are intentionally unsubscribed.
    beforeSend(event, hint) {
      const exceptionValues = event.exception?.values ?? [];
      const exceptionText = exceptionValues
        .flatMap((value) => [
          value.type,
          value.value,
          ...(value.stacktrace?.frames?.flatMap((frame) => [
            frame.module,
            frame.filename,
            frame.function,
          ]) ?? []),
        ])
        .filter((part): part is string => typeof part === "string")
        .join(" ");

      const originalException = hint.originalException;
      const originalExceptionText =
        originalException instanceof Error ||
        originalException instanceof DOMException
          ? `${originalException.name} ${originalException.message}`
          : "";

      const combinedText = `${exceptionText} ${originalExceptionText}`;
      const isAbortError = /\bAbortError\b/i.test(combinedText);
      const isFirebaseWebchannelAbort =
        /(firebase|firestore|webchannel|persistentstream|listen stream)/i.test(
          combinedText,
        );

      if (isAbortError && isFirebaseWebchannelAbort) {
        return null;
      }

      // Suppress Chrome's non-actionable View Transitions API errors:
      //  - InvalidStateError: Skipping view transition because viewport size changed
      //    (fired on mobile when soft keyboard dismisses during navigation)
      //  - AbortError: Old view transition aborted by new view transition
      //    (fired when two navigations race, e.g. magic-link then redirect)
      // Both are browser-level noise; the navigation still completes normally.
      const isViewTransitionError =
        (/InvalidStateError/i.test(combinedText) &&
          /Skipping view transition because viewport size changed/i.test(
            combinedText,
          )) ||
        (/AbortError/i.test(combinedText) &&
          /Old view transition aborted by new view transition/i.test(
            combinedText,
          ));
      if (isViewTransitionError) {
        return null;
      }

      const hasBrowserExtensionFrame = exceptionValues.some((value) =>
        value.stacktrace?.frames?.some((frame) => {
          const filename = frame.filename;
          return (
            typeof filename === "string" &&
            /(?:chrome|moz|safari-web|edge)-extension:\/\//i.test(filename)
          );
        }),
      );
      const isBrowserExtensionSendMessageNoise =
        (/runtime\.sendmessage/i.test(combinedText) &&
          /\btab not found\b/i.test(combinedText)) ||
        (hasBrowserExtensionFrame && /\btab not found\b/i.test(combinedText));
      if (isBrowserExtensionSendMessageNoise) {
        return null;
      }

      // Service worker registration rejected by an injected script (browser
      // extension / security software wrapping ServiceWorkerContainer.register)
      // or unsupported in in-app WKWebViews (Gmail, Facebook). Not actionable.
      const isServiceWorkerRegistrationNoise =
        event.tags?.error_type === "service_worker_registration_failure" &&
        (/^Rejected$/i.test(exceptionValues[0]?.value ?? "") ||
          /firebase-messaging-sw\.js load failed/i.test(combinedText) ||
          // Chrome's wording when the script fetch fails on a flaky network.
          /unknown error occurred when fetching the script/i.test(
            combinedText,
          ));
      if (isServiceWorkerRegistrationNoise) {
        return null;
      }

      // Thrown from inside Google's reCAPTCHA script, typically after the
      // widget unmounts; the form surfaces its own error if submit fails.
      if (/reCAPTCHA Timeout/i.test(combinedText)) {
        return null;
      }

      // Rejection raised by Outlook's Safe Links scanner (a headless browser
      // that opens links from emails), not by a member's browser.
      if (/Object Not Found Matching Id:\d+/i.test(combinedText)) {
        return null;
      }

      // Thrown by the Obscura headless crawler (Deno-based, frames like
      // `<obscura:bootstrap>` / `ext:core/`), not by a member's browser.
      const isHeadlessCrawlerFrame = exceptionValues.some((value) =>
        value.stacktrace?.frames?.some((frame) =>
          /^(?:<obscura:|ext:core\/)/.test(frame.filename ?? ""),
        ),
      );
      if (isHeadlessCrawlerFrame) {
        return null;
      }

      if (isSignOutTerminationNoise(combinedText)) {
        return null;
      }

      if (isDroppedStreamNoise(event)) {
        return null;
      }

      const isChunkLoadFailure =
        /failed to fetch dynamically imported module/i.test(combinedText) ||
        /importing a module script failed/i.test(combinedText) ||
        /loading chunk/i.test(combinedText) ||
        /not a valid javascript mime type/i.test(combinedText);
      const isExplicitChunkRecoveryEvent =
        event.tags?.error_type === "chunk_load_failure";
      if (isChunkLoadFailure && !isExplicitChunkRecoveryEvent) {
        return null;
      }

      return event;
    },
    integrations: [
      Sentry.reactRouterBrowserTracingIntegration({
        useEffect,
        useLocation,
        useNavigationType,
        createRoutesFromChildren,
        matchRoutes,
      }),
      Sentry.replayIntegration(),
      Sentry.consoleLoggingIntegration({
        levels: ["error", "warn", "log"],
      }),
    ],

    // Tracing
    tracesSampleRate: Number.isFinite(tracesSampleRate)
      ? tracesSampleRate
      : 0.2,
    tracePropagationTargets:
      parseCsv(import.meta.env.VITE_SENTRY_TRACE_PROPAGATION_TARGETS).length > 0
        ? parseCsv(import.meta.env.VITE_SENTRY_TRACE_PROPAGATION_TARGETS)
        : ["localhost", window.location.hostname],

    // Session Replay
    replaysSessionSampleRate: Number.isFinite(replaysSessionSampleRate)
      ? replaysSessionSampleRate
      : 0.1,
    replaysOnErrorSampleRate: Number.isFinite(replaysOnErrorSampleRate)
      ? replaysOnErrorSampleRate
      : 1.0,

    // Enable logs to be sent to Sentry
    enableLogs: import.meta.env.VITE_SENTRY_ENABLE_LOGS !== "false",

    // Metrics
    enableMetrics: true,
  });

  // Emit a short runtime status to help verify Sentry is initialized in prod
  try {
    const sentryClient = getSentryClient();
    const hasClient = !!sentryClient;

    // Optional, opt-in smoke test: add `?sentryTest=1` to the URL.
    if (hasClient && isSmokeTest) {
      const eventId = Sentry.captureMessage("Sentry smoke test", {
        level: "info",
        tags: { smokeTest: "true" },
      });
      // eslint-disable-next-line no-console
      console.log(`[Sentry] smoke test sent: eventId=${eventId}`);

      // Also try an error
      try {
        throw new Error("Sentry test error");
      } catch (e) {
        Sentry.captureException(e);
      }

      // Test Metrics
      Sentry.metrics.count("button_click", 1, {
        attributes: { test: "true" },
      });
      Sentry.metrics.gauge("page_load_time", 150, {
        attributes: { test: "true" },
      });
      Sentry.metrics.distribution("response_time", 200, {
        attributes: { test: "true" },
      });

      // eslint-disable-next-line no-console
      console.log("[Sentry] smoke test metrics sent");
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.log("[Sentry] initialization check failed:", err);
  }
}
