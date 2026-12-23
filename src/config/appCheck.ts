import type { FirebaseApp } from "firebase/app";
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  type AppCheckToken,
} from "firebase/app-check";

// Firebase App Check: Google scores the visitor with reCAPTCHA Enterprise and
// issues a short-lived token, which the SDK attaches to every Firestore,
// Storage, Auth and callable-function request. Google's servers check it, so
// unlike a token that only the browser sees, a script can't skip it once
// enforcement is on (Firebase console > App Check > APIs).

const RECAPTCHA_SCRIPT_URL = "https://www.google.com/recaptcha/enterprise.js";
const TOKEN_TIMEOUT_MS = 10_000;
const RETRY_AFTER_FAILURE_MS = 30_000;

/** Methods the SDK calls on a provider but leaves out of its public types. */
type ProviderInternals = {
  initialize(app: FirebaseApp): void;
  getToken(isLimitedUse?: boolean): Promise<AppCheckToken>;
};

const sdkProvider =
  ReCaptchaEnterpriseProvider.prototype as unknown as ProviderInternals;

/**
 * The SDK waits forever for a token when the reCAPTCHA script can't load (a
 * content blocker, or no reception at the course), and every Firebase request
 * waits with it. This gives up instead, so requests go out without a valid
 * token and offline reads fall back to the cache straight away.
 */
export class FailFastRecaptchaProvider extends ReCaptchaEnterpriseProvider {
  private firebaseApp: FirebaseApp | null = null;
  private scriptError: Promise<never> | null = null;
  private scriptFailed = false;
  private retryAt = 0;

  initialize(app: FirebaseApp): void {
    this.firebaseApp = app;
    this.loadScript(app);
  }

  async getToken(isLimitedUse?: boolean): Promise<AppCheckToken> {
    if (Date.now() < this.retryAt) {
      throw new Error("App Check: reCAPTCHA is unavailable");
    }
    if (this.scriptFailed && this.firebaseApp) {
      this.loadScript(this.firebaseApp);
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        this.retryAt = Date.now() + RETRY_AFTER_FAILURE_MS;
        reject(new Error("App Check: reCAPTCHA timed out"));
      }, TOKEN_TIMEOUT_MS);
    });

    try {
      return await Promise.race([
        sdkProvider.getToken.call(this, isLimitedUse),
        timeout,
        ...(this.scriptError ? [this.scriptError] : []),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  private loadScript(app: FirebaseApp): void {
    this.scriptFailed = false;
    // Adds the script tag to <head> synchronously, without an error handler.
    sdkProvider.initialize.call(this, app);
    const script = Array.from(
      document.querySelectorAll<HTMLScriptElement>(
        `script[src^="${RECAPTCHA_SCRIPT_URL}"]`,
      ),
    ).at(-1);
    this.scriptError = new Promise<never>((_, reject) => {
      script?.addEventListener("error", () => {
        this.scriptFailed = true;
        this.retryAt = Date.now() + RETRY_AFTER_FAILURE_MS;
        script.remove();
        reject(new Error("App Check: the reCAPTCHA script failed to load"));
      });
    });
    // It may fail while no request is waiting for a token.
    this.scriptError.catch(() => undefined);
  }
}

export function initAppCheck(app: FirebaseApp): void {
  if (import.meta.env.VITEST) return;

  if (import.meta.env.DEV) {
    // localhost isn't an allowed domain for the site key, so dev needs a debug
    // token registered in the Firebase console.
    const debugToken = import.meta.env.VITE_APPCHECK_DEBUG_TOKEN;
    if (!debugToken) return;
    (
      globalThis as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string }
    ).FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken;
  }

  const siteKey = (import.meta.env.VITE_RECAPTCHA_SITE_KEY ?? "").trim();
  if (!siteKey || siteKey === "your_recaptcha_site_key_here") {
    console.error("App Check is off: VITE_RECAPTCHA_SITE_KEY is not set.");
    return;
  }

  try {
    initializeAppCheck(app, {
      provider: new FailFastRecaptchaProvider(siteKey),
      isTokenAutoRefreshEnabled: true,
    });
  } catch (error) {
    // Never keep the site from starting over App Check.
    console.error("App Check failed to start:", error);
  }
}
