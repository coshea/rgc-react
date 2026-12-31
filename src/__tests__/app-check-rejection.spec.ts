import { deleteApp, initializeApp, type FirebaseApp } from "firebase/app";
import { getToken, initializeAppCheck, type AppCheck } from "firebase/app-check";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { FailFastRecaptchaProvider, watchAppCheck } from "@/config/appCheck";
import { isAppCheckFailing, onAppCheckRecovered } from "@/utils/appCheckRecovery";

// Runs the real App Check SDK; only reCAPTCHA and the token request are faked.
const fetchMock = vi.fn<typeof fetch>();
const MINUTE = 60_000;

let app: FirebaseApp;
let appCheck: AppCheck;
let stop: () => void;

const rejected = async () => new Response("{}", { status: 403 });
const accepted = async () =>
  new Response(JSON.stringify({ token: "a.b.c", ttl: "3600s" }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("grecaptcha", {
    enterprise: {
      ready: (callback: () => void) => callback(),
      render: (_el: unknown, options: { callback: () => void }) => {
        options.callback();
        return "widget";
      },
      execute: async () => "recaptcha-token",
    },
  });
  fetchMock.mockReset().mockImplementation(rejected);
  app = initializeApp(
    { apiKey: "k", projectId: "p", appId: "1:1:web:1" },
    "app-check-rejection",
  );
  appCheck = initializeAppCheck(app, {
    provider: new FailFastRecaptchaProvider("site-key"),
    isTokenAutoRefreshEnabled: true,
  });
  stop = watchAppCheck(appCheck);
});

afterEach(async () => {
  stop();
  await deleteApp(app);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("recovers by itself within a few minutes of a rejection", async () => {
  const recovered = vi.fn();
  const off = onAppCheckRecovered(recovered);

  await vi.advanceTimersByTimeAsync(1_000);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(isAppCheckFailing()).toBe(true);

  fetchMock.mockImplementation(accepted);
  await vi.advanceTimersByTimeAsync(3 * MINUTE);
  expect(isAppCheckFailing()).toBe(false);
  expect(recovered).toHaveBeenCalledTimes(1);
  await expect(getToken(appCheck)).resolves.toEqual({ token: "a.b.c" });
  off();
});

it("asks less and less often while it keeps being rejected", async () => {
  await vi.advanceTimersByTimeAsync(1_000);
  // Every Firebase request asks for a token, so ask far more than once a minute.
  for (let i = 0; i < 6 * 60; i++) {
    await getToken(appCheck).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(10_000);
  }
  const requests = fetchMock.mock.calls.length;
  expect(requests).toBeGreaterThanOrEqual(5);
  expect(requests).toBeLessThanOrEqual(8);
});

it("recovers from a rejection that arrives after the timeout", async () => {
  // A laptop waking up: the provider gives up at 10 seconds, then Google's
  // answer comes in and the SDK blocks new requests for a day.
  fetchMock.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 12_000));
    return rejected();
  });
  await vi.advanceTimersByTimeAsync(13_000);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(isAppCheckFailing()).toBe(true);

  fetchMock.mockImplementation(accepted);
  await vi.advanceTimersByTimeAsync(5 * MINUTE);
  expect(isAppCheckFailing()).toBe(false);
  await expect(getToken(appCheck)).resolves.toEqual({ token: "a.b.c" });
});
