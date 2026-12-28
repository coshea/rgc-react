import "./config/sentry";

import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import * as Sentry from "@sentry/react";

import App from "./App.tsx";
import { Provider } from "./provider.tsx";
import "@/styles/globals.css";
import ScrollToTop from "@/components/scroll-to-top.tsx";
import DefaultLayout from "@/layouts/default";
import { onAppCheckRecovered } from "@/utils/appCheckRecovery";
import { installFirestoreCacheRecovery } from "@/utils/firestoreCacheRecovery";
import {
  CHUNK_RELOAD_GUARD_KEY,
  installChunkLoadRecovery,
} from "@/utils/chunkLoadRecovery";
import {
  installAppUpdateChecks,
  installInstallPromptCapture,
  saveLoadedAssetsOffline,
} from "@/utils/pwa";

// "offlineFirst" runs each query once even when the browser reports no
// connection, so Firestore can answer from the data saved on the device. The
// default ("online") would pause them and leave pages loading at the course.
const queryClient = new QueryClient({
  defaultOptions: { queries: { networkMode: "offlineFirst" } },
});

// Reads refused while App Check was failing have used up their retries.
onAppCheckRecovered(() => {
  void queryClient.refetchQueries({
    predicate: (query) => query.state.status === "error",
  });
});

function registerAppServiceWorker(): void {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return;
  }

  if (import.meta.env.DEV) {
    window.addEventListener(
      "load",
      () => {
        void navigator.serviceWorker
          .getRegistrations()
          .then(async (registrations) => {
            await Promise.all(
              registrations.map((registration) => registration.unregister()),
            );

            if (typeof window.caches === "undefined") return;

            const cacheKeys = await window.caches.keys();
            await Promise.all(
              cacheKeys
                .filter((key) => key.startsWith("rgc-"))
                .map((key) => window.caches.delete(key)),
            );
          })
          .catch(() => {
            // Ignore cleanup failures in local development.
          });
      },
      { once: true },
    );

    return;
  }

  window.addEventListener(
    "load",
    () => {
      navigator.serviceWorker
        .register("/firebase-messaging-sw.js", { scope: "/" })
        .then((registration) => installAppUpdateChecks(registration))
        .catch((error) => {
          Sentry.captureException(error, {
            level: "warning",
            tags: {
              error_type: "service_worker_registration_failure",
            },
          });
        });
    },
    { once: true },
  );
}

/**
 * Loads the code for the pages members need at the course once the app is
 * idle, so the service worker has cached it before they lose reception.
 * Routes are otherwise only cached after a visit. Money List is left out on
 * purpose: its season awards aren't saved, so offline totals could be wrong.
 */
function warmOfflineRoutes(): void {
  if (import.meta.env.DEV || typeof window === "undefined") return;

  const warm = () => {
    void Promise.all([
      import("@/pages/tournaments"),
      import("@/pages/tournament-detail"),
      import("@/pages/profile"),
      import("@/pages/user-profile"),
    ])
      .catch(() => {
        // Best-effort; the routes still load normally when visited.
      })
      .then(saveLoadedAssetsOffline);
  };

  window.addEventListener(
    "load",
    () => {
      if ("requestIdleCallback" in window) {
        window.requestIdleCallback(warm, { timeout: 10_000 });
      } else {
        setTimeout(warm, 5_000);
      }
    },
    { once: true },
  );
}

installChunkLoadRecovery();
installFirestoreCacheRecovery();
// Chrome fires beforeinstallprompt early; capture it before React mounts.
installInstallPromptCapture();
registerAppServiceWorker();
warmOfflineRoutes();

// If we previously reloaded to recover from a chunk load failure, clear the
// guard now that the main bundle has loaded successfully. This ensures that a
// second deployment during the same browser session still gets a recovery
// reload instead of silently failing.
window.sessionStorage.removeItem(CHUNK_RELOAD_GUARD_KEY);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <QueryClientProvider client={queryClient}>
        <Provider>
          <DefaultLayout>
            <ScrollToTop />
            <App />
          </DefaultLayout>
        </Provider>
        {(import.meta.env.DEV ||
          import.meta.env.VITE_ENABLE_REACT_QUERY_DEVTOOLS === "true") && (
          <ReactQueryDevtools initialIsOpen={false} />
        )}
      </QueryClientProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
