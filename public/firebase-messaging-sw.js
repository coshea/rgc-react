// App service worker: offline app shell, cached build assets and push notifications.
//
// The filename is kept for continuity: existing installs are registered at
// /firebase-messaging-sw.js, and renaming it would orphan those registrations.
// It no longer loads the Firebase SDK. Push payloads are handled directly so
// that every push displays exactly one notification. iOS revokes push
// subscriptions that receive pushes without a visible notification.
//
// Payload formats handled:
//   1. Declarative Web Push ({ web_push: 8030, notification: {...} }), sent
//      directly by the dispatch_push_notification Cloud Function. Safari 18.4+
//      displays these itself; other browsers render them here.
//   2. Legacy FCM data messages ({ data: { title, body, link, ... } }) for
//      devices that have not yet migrated off their FCM token.
const APP_SHELL_CACHE = "rgc-app-shell-v4";
const STATIC_ASSET_CACHE = "rgc-static-v3";
// Each deploy adds new hashed bundles; keep the newest so the cache can't grow
// without limit. Comfortably more than one build's worth of files.
const STATIC_ASSET_LIMIT = 250;
// On a weak signal at the course, a page request can hang for a long time.
// After this long, serve the saved app shell and let the network finish in
// the background to refresh it.
const NAVIGATION_TIMEOUT_MS = 4000;
// The worker saves files with its own requests, whose headers differ from the
// page's. Without this, a Vary header can hide a saved file from the page.
const ASSET_MATCH = { ignoreVary: true };
const APP_SHELL_URL = "/";
const APP_ICON_URLS = [
  "/apple-touch-icon.png",
  "/pwa-192.png",
  "/pwa-512.png",
  "/rgc_fav.png",
];
const DEFAULT_TITLE = "Ridgefield Golf Club";
const DEFAULT_ICON = "/rgc_fav.png";
// The small icon in Android's status bar. Android uses only its transparency
// and picks the color itself, so it must be one color on a clear background.
const STATUS_BAR_ICON = "/notification-badge.png";

function isSameOrigin(url) {
  return url.origin === self.location.origin;
}

function isCacheableAssetRequest(request, url) {
  if (["font", "image", "manifest"].includes(request.destination)) return true;
  // Vite's build output is content-hashed (and served immutable), so a cached
  // copy is always the right one. Without these the shell loads offline but
  // its scripts don't.
  return url.pathname.startsWith("/assets/");
}

function isHtml(response) {
  return (response.headers.get("content-type") || "").includes("text/html");
}

/** The scripts and styles a page's HTML needs before it can show anything. */
function findAssetPaths(html) {
  return [...new Set(html.match(/\/assets\/[^"'\s?#<>]+/g) || [])];
}

/** Drops the oldest assets, but never the ones the saved page needs to open. */
async function trimStaticAssets() {
  const cache = await caches.open(STATIC_ASSET_CACHE);
  const keys = await cache.keys();
  const excess = keys.length - STATIC_ASSET_LIMIT;
  if (excess <= 0) return;

  const shellCache = await caches.open(APP_SHELL_CACHE);
  const shell = await shellCache.match(APP_SHELL_URL);
  const needed = new Set(shell ? findAssetPaths(await shell.text()) : []);
  // Keys come back in insertion order, so the oldest go first.
  await Promise.all(
    keys
      .filter((key) => !needed.has(new URL(key.url).pathname))
      .slice(0, excess)
      .map((key) => cache.delete(key)),
  );
}

/** Saves any of these build files that aren't saved yet; throws if one fails. */
async function saveAssets(paths) {
  const cache = await caches.open(STATIC_ASSET_CACHE);
  await Promise.all(
    paths.map(async (path) => {
      const saved = await cache.match(path, ASSET_MATCH);
      if (saved && !isHtml(saved)) return;
      const response = await fetch(path);
      // A file from an older deploy can come back as the home page's HTML.
      if (!response.ok || isHtml(response)) {
        throw new Error(`Could not save ${path}`);
      }
      await cache.put(path, response);
    }),
  );
}

/**
 * Saves the app's HTML for offline use. Every route is served the same
 * index.html, so one copy is enough. Its scripts and styles are saved first:
 * HTML without them opens to a blank page, so if one fails the previous copy
 * stays in place.
 */
async function saveAppShell(response) {
  if (!response.ok || response.redirected || !isHtml(response)) return false;
  const assets = findAssetPaths(await response.clone().text());
  if (assets.length === 0) return false;

  await saveAssets(assets);
  const cache = await caches.open(APP_SHELL_CACHE);
  await cache.put(APP_SHELL_URL, response);
  await trimStaticAssets();
  return true;
}

async function applyBadgeCount(count) {
  if (typeof navigator.setAppBadge !== "function") return;
  const normalized =
    Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;

  try {
    if (normalized > 0) {
      await navigator.setAppBadge(normalized);
    } else if (typeof navigator.clearAppBadge === "function") {
      await navigator.clearAppBadge();
    } else {
      await navigator.setAppBadge(0);
    }
  } catch {
    // Unsupported or permission-restricted badging should not break push.
  }
}

async function handleNavigationRequest(event) {
  const cachedShell = async () =>
    (await caches.open(APP_SHELL_CACHE)).match(APP_SHELL_URL);

  const network = fetch(event.request);
  // Keep the worker alive so a slow response still refreshes the saved copy.
  event.waitUntil(
    network
      .then((response) => saveAppShell(response.clone()))
      .catch(() => undefined),
  );

  const timeout = new Promise((resolve) =>
    setTimeout(resolve, NAVIGATION_TIMEOUT_MS),
  ).then(async () => (await cachedShell()) || network);

  try {
    return await Promise.race([network, timeout]);
  } catch {
    return (await cachedShell()) || Response.error();
  }
}

async function handleStaticAssetRequest(event) {
  const { request } = event;
  const cache = await caches.open(STATIC_ASSET_CACHE);
  const cachedResponse = await cache.match(request, ASSET_MATCH);
  if (cachedResponse && !isHtml(cachedResponse)) return cachedResponse;

  const response = await fetch(request);
  if (response.ok && !isHtml(response)) {
    await cache.put(request, response.clone());
    event.waitUntil(trimStaticAssets());
  }
  return response;
}

// ---------------------------------------------------------------------------
// Push subscription helpers
// ---------------------------------------------------------------------------

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

function keysEqual(buffer, expected) {
  if (!buffer) return false;
  const actual = new Uint8Array(buffer);
  if (actual.length !== expected.length) return false;
  for (let i = 0; i < actual.length; i += 1) {
    if (actual[i] !== expected[i]) return false;
  }
  return true;
}

/**
 * Returns a push subscription for the given VAPID public key, replacing any
 * subscription made with a different key (e.g. the legacy FCM key).
 *
 * Subscribing from the worker does not need a user gesture once permission is
 * granted, which lets existing iOS installs migrate without any taps.
 */
async function ensurePushSubscription(applicationServerKey) {
  const key = urlBase64ToUint8Array(applicationServerKey);
  const pushManager = self.registration.pushManager;
  const existing = await pushManager.getSubscription();

  if (existing && keysEqual(existing.options?.applicationServerKey, key)) {
    return existing;
  }
  if (existing) {
    await existing.unsubscribe();
  }
  return pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  });
}

// ---------------------------------------------------------------------------
// Push rendering
// ---------------------------------------------------------------------------

function parseBadge(value) {
  const count = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(count) ? count : undefined;
}

/** Normalizes declarative and legacy FCM payloads into one shape. */
function parsePushPayload(eventData) {
  let payload = null;
  try {
    payload = eventData ? eventData.json() : null;
  } catch {
    payload = null;
  }

  if (payload && payload.web_push === 8030 && payload.notification) {
    const n = payload.notification;
    return {
      declarative: true,
      title: n.title || DEFAULT_TITLE,
      body: n.body || "",
      tag: n.tag,
      link: n.navigate,
      badge: parseBadge(n.app_badge),
      data: { ...(n.data || {}), link: n.data?.link || n.navigate },
    };
  }

  const data = (payload && payload.data) || {};
  const fcmNotification = (payload && payload.notification) || {};
  return {
    declarative: false,
    title: fcmNotification.title || data.title || DEFAULT_TITLE,
    body: fcmNotification.body || data.body || "",
    tag: data.notificationId,
    link: data.link,
    badge: parseBadge(data.badge),
    data,
  };
}

/**
 * Chromium does not penalize a push without a notification while one of the
 * site's windows is focused, so skip the banner there (the in-app bell already
 * updates live). Safari and Firefox always get a notification.
 */
async function isChromiumWithFocusedClient() {
  const ua = self.navigator.userAgent || "";
  const isChromium =
    /\b(Chrome|Chromium|Edg)\//.test(ua) && !/\b(iPhone|iPad|iPod)\b/.test(ua);
  if (!isChromium) return false;

  const windowClients = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  return windowClients.some((client) => client.focused);
}

async function handlePush(event) {
  const message = parsePushPayload(event.data);

  // Browsers with Declarative Web Push expose the proposed notification on
  // the event and display it themselves if the worker shows nothing.
  if (message.declarative && event.notification) return;

  if (await isChromiumWithFocusedClient()) return;

  // Show the notification before any other work so nothing can prevent it.
  await self.registration.showNotification(message.title, {
    body: message.body,
    icon: DEFAULT_ICON,
    badge: STATUS_BAR_ICON,
    tag: message.tag,
    data: message.data,
  });

  if (message.badge !== undefined) {
    await applyBadgeCount(message.badge);
  }
}

// ---------------------------------------------------------------------------
// Lifecycle and event listeners
// ---------------------------------------------------------------------------

async function installAppShell() {
  const response = await fetch(
    new Request(APP_SHELL_URL, { cache: "reload" }),
  );
  if (!(await saveAppShell(response))) {
    throw new Error("Could not save the app shell");
  }
  // The app opens without these, so they don't hold up the install.
  const cache = await caches.open(APP_SHELL_CACHE);
  await cache.addAll(APP_ICON_URLS).catch(() => undefined);
}

self.addEventListener("install", (event) => {
  self.skipWaiting();
  // If this fails the browser keeps the previous worker and its saved pages,
  // and tries again on the next visit.
  event.waitUntil(installAppShell());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then(async (keys) => {
      await Promise.all(
        keys
          .filter(
            (key) => key !== APP_SHELL_CACHE && key !== STATIC_ASSET_CACHE,
          )
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    }),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (!isSameOrigin(url)) return;
  // Firebase's own pages, such as the sign-in handler.
  if (url.pathname.startsWith("/__/")) return;

  if (request.mode === "navigate") {
    event.respondWith(handleNavigationRequest(event));
    return;
  }

  if (isCacheableAssetRequest(request, url)) {
    event.respondWith(handleStaticAssetRequest(event));
  }
});

self.addEventListener("message", (event) => {
  const payload = event.data;

  if (payload?.type === "BADGE_SYNC") {
    const count = Number(payload.count);
    if (!Number.isFinite(count)) return;
    event.waitUntil(applyBadgeCount(count));
    return;
  }

  // Files the page loaded before this worker was in control (the first visit).
  if (payload?.type === "SAVE_ASSETS") {
    if (!Array.isArray(payload.paths)) return;
    const paths = payload.paths.filter(
      (path) => typeof path === "string" && path.startsWith("/assets/"),
    );
    event.waitUntil(
      saveAssets(paths)
        .then(trimStaticAssets)
        .catch(() => undefined),
    );
    return;
  }

  // Page asks the worker to (re)subscribe; replies on the transferred port.
  if (payload?.type === "PUSH_SUBSCRIBE") {
    const port = event.ports?.[0];
    if (!port || typeof payload.applicationServerKey !== "string") return;
    event.waitUntil(
      ensurePushSubscription(payload.applicationServerKey).then(
        (subscription) =>
          port.postMessage({ ok: true, subscription: subscription.toJSON() }),
        (error) =>
          port.postMessage({
            ok: false,
            error: String(error?.message || error),
          }),
      ),
    );
  }
});

self.addEventListener("push", (event) => {
  event.waitUntil(handlePush(event));
});

// Keep the device subscribed if the push service rotates the subscription.
// The page records the new endpoint in Firestore on its next launch.
self.addEventListener("pushsubscriptionchange", (event) => {
  const applicationServerKey =
    event.oldSubscription?.options?.applicationServerKey;
  if (!applicationServerKey) return;
  event.waitUntil(
    self.registration.pushManager
      .subscribe({ userVisibleOnly: true, applicationServerKey })
      .catch(() => undefined),
  );
});

// Opens or focuses the correct page when the user taps an OS-level notification.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const link = event.notification.data?.link;
  const url = link
    ? new URL(link, self.location.origin).href
    : self.location.origin + "/";

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      const exactMatch = windowClients.find((client) => client.url === url);
      if (exactMatch && "focus" in exactMatch) {
        return exactMatch.focus();
      }

      // Reuse an open app window rather than spawning a second one.
      const appWindow = windowClients.find((client) =>
        client.url.startsWith(self.location.origin),
      );
      if (appWindow && "navigate" in appWindow) {
        try {
          const focused = await appWindow.focus();
          return await (focused || appWindow).navigate(url);
        } catch {
          // Uncontrolled clients cannot be navigated; open a window instead.
        }
      }

      return self.clients.openWindow(url);
    })(),
  );
});
