import { auth, withAuthPersistenceRetry } from "@/config/firebase";
import {
  usePushSubscription,
  PUSH_SUBSCRIPTION_ID_KEY,
  LEGACY_FCM_TOKEN_ID_KEY,
} from "@/hooks/usePushSubscription";
import { NotificationPermissionPrompt } from "@/components/notification-permission-prompt";
import { isStandaloneApp } from "@/utils/pwa";
import { getUserProfile } from "@/api/users";
import { getAnalyticsInstance } from "@/config/firebase";
import { setUserProperties } from "firebase/analytics";
import { MEMBERSHIP_TYPES } from "@@/types";
import { siteConfig } from "@/config/site";
import {
  onAuthStateChanged,
  getRedirectResult,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User as FirebaseUser,
  ActionCodeSettings,
  sendSignInLinkToEmail,
  isSignInWithEmailLink,
  signInWithEmailLink,
  signInWithCustomToken,
  sendPasswordResetEmail,
  UserCredential,
} from "firebase/auth";
import React, { useEffect, useState, createContext, useContext } from "react";
import * as Sentry from "@sentry/react";
import { logger, markFirestoreTerminatedForSignOut } from "@/config/sentry";
import {
  extractFirebaseAuthError,
  isFirestoreOfflineError,
} from "@/utils/firebaseErrors";
import { rememberMemberOnDevice } from "@/utils/homePopup";

const EMAIL_FOR_SIGN_IN_STORAGE_KEY = "emailForSignIn";
const HEROUI_THEME_STORAGE_KEY = "heroui-theme";

function applyLightThemeForLoggedOutUser() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(HEROUI_THEME_STORAGE_KEY, "light");
    document.documentElement.classList.remove("dark");
    document.documentElement.classList.add("light");
    document.documentElement.setAttribute("data-theme", "light");
  } catch {
    // Ignore storage/document errors and continue auth flow.
  }
}

function normalizeAndValidateEmail(email: string): string {
  const trimmed = email.trim();
  // Intentionally lightweight validation (matches other parts of the app).
  // Prevents persisting malformed values that could break the email-link flow.
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(trimmed)) {
    throw new Error("Please enter a valid email address.");
  }
  return trimmed;
}

// localStorage key that forces redirect-based Google sign-in for debugging.
// Set to "true" in the browser console to test the redirect flow on desktop.
export const FORCE_REDIRECT_AUTH_KEY = "rgc_force_redirect_auth";

function shouldUseRedirectForGoogleSignIn(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }

  // Debug override: ?auth_debug=1 in the URL or the localStorage flag forces
  // redirect for testing on any platform (e.g. desktop Chrome).
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("auth_debug") === "1") {
      return true;
    }
    if (window.localStorage.getItem(FORCE_REDIRECT_AUTH_KEY) === "true") {
      return true;
    }
  } catch {
    // URL/localStorage may be unavailable in some sandboxed contexts.
  }

  // Standalone PWA / iOS Home Screen apps must use signInWithRedirect because
  // signInWithPopup on iOS opens a SFSafariViewController (separate process).
  // When that in-app browser closes the popup result is lost — there is no
  // window.opener postMessage channel between SFSafariViewController and the
  // WKWebView that hosts the PWA. signInWithRedirect navigates the WKWebView
  // itself, and getRedirectResult picks up the credential after the page reloads.
  return isStandaloneApp();
}

// Define the shape of the context value
interface AuthContextType {
  user: FirebaseUser | null;
  userLoggedIn: boolean;
  loading: boolean;
  error: Error | null;
  loginEmailAndPassword: (
    email: string,
    password: string,
  ) => Promise<UserCredential>;
  signupEmailAndPassword: (
    email: string,
    password: string,
  ) => Promise<UserCredential>;
  sendLoginLink: (email: string) => Promise<void>;
  signInWithLink: (email: string, href: string) => Promise<UserCredential>;
  signInWithCode: (email: string, code: string) => Promise<void>;
  signInWithGoogle: () => Promise<UserCredential | void>;
  resetPassword: (email: string) => Promise<void>;
  logout: () => Promise<void>;
}

// Create the context with a default undefined value initially,
// or a default object matching AuthContextType if preferred.
// Using undefined forces consumers to check if the context is available.
export const AuthContext = createContext<AuthContextType | undefined>(
  undefined,
);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [userLoggedIn, setUserLoggedIn] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, initializeUser);

    // After a signInWithRedirect flow (used for Google auth in iOS standalone
    // mode), Firebase stores the pending credential in localStorage but does
    // NOT resolve it until getRedirectResult is called. Without this call,
    // onAuthStateChanged never fires with the signed-in user.
    // We also re-call it on visibilitychange so that when the user returns to
    // the standalone app after the in-app browser (SFSafariViewController)
    // closes, the credential is picked up immediately.
    const processRedirectResult = () => {
      getRedirectResult(auth)
        .then(async (result) => {
          if (result) {
            const { getAdditionalUserInfo } = await import("firebase/auth");
            const additionalUserInfo = getAdditionalUserInfo(result);
            if (additionalUserInfo?.isNewUser) {
              const { hydrateUserProfileFromAuth } =
                await import("@/api/users");
              const { parseDisplayName } =
                await import("@/utils/profileCompletion");
              const { firstName: first, lastName } = parseDisplayName(
                result.user.displayName,
              );
              try {
                await hydrateUserProfileFromAuth(result.user.uid, {
                  firstName: first,
                  lastName: lastName,
                  email: result.user.email || undefined,
                  displayName: result.user.displayName || undefined,
                  photoURL: result.user.photoURL || undefined,
                });
              } catch (profileError: unknown) {
                console.error(
                  "Failed to save profile after Google redirect sign-in",
                  profileError,
                );
              }
              window.location.href = siteConfig.pages.profile.link;
            }
          }
        })
        .catch((err: unknown) => {
          const code = (err as { code?: string })?.code;
          // These codes are normal when no redirect is in progress.
          if (code !== "auth/no-auth-event" && code !== "auth/null-user") {
            console.warn("[Auth] getRedirectResult error:", err);
          }
        });
    };

    processRedirectResult();

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") processRedirectResult();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  // initializeUser is not async itself, but it's called by onAuthStateChanged
  function initializeUser(firebaseUser: FirebaseUser | null) {
    if (firebaseUser) {
      setUser(firebaseUser); // Store the original Firebase User object
      setUserLoggedIn(true);
      // UID only (no email/name) so Sentry can count affected users.
      Sentry.setUser({ id: firebaseUser.uid });
      rememberMemberOnDevice();
    } else {
      applyLightThemeForLoggedOutUser();
      Sentry.setUser(null);
      setUser(null);
      setUserLoggedIn(false);
    }
    setLoading(false);
  }

  const loginEmailAndPassword = async (email: string, password: string) => {
    setLoading(true);
    setError(null);
    try {
      const result = await withAuthPersistenceRetry(() =>
        signInWithEmailAndPassword(auth, email, password),
      );
      return result;
      // onAuthStateChanged will handle setting user and userLoggedIn
    } catch (err) {
      setError(err as Error);
      throw err; // Re-throw the error for the calling component
    } finally {
      setLoading(false);
    }
  };

  const signupEmailAndPassword = async (email: string, password: string) => {
    setLoading(true);
    setError(null);
    try {
      const userCredential = await withAuthPersistenceRetry(() =>
        createUserWithEmailAndPassword(auth, email, password),
      );
      // onAuthStateChanged will handle setting user and userLoggedIn
      if (userCredential.user) {
        const actionCodeSettings: ActionCodeSettings = {
          url: window.location.origin + "/verify-email",
          handleCodeInApp: true,
        };
        try {
          await sendEmailVerification(userCredential.user, actionCodeSettings);
        } catch (ve) {
          console.error("Failed to send verification email", ve);
          // don't block signup, but surface error
          setError(ve as Error);
        }
      }
      return userCredential;
    } catch (err) {
      setError(err as Error);
      throw err; // Re-throw the error for the calling component
    } finally {
      setLoading(false);
    }
  };

  const signInWithGoogle = async () => {
    type WindowWithCOI = Window & { crossOriginIsolated?: boolean };
    setLoading(true);
    setError(null);

    // evaluate once so both the try block and the catch handler can reference it
    const isCrossOriginIsolated: boolean | undefined =
      typeof window !== "undefined" &&
      (window as WindowWithCOI).crossOriginIsolated;
    const shouldUseRedirect = shouldUseRedirectForGoogleSignIn();

    try {
      const provider = new GoogleAuthProvider();
      provider.addScope("profile");
      provider.addScope("email");
      provider.setCustomParameters({ prompt: "select_account" }); // Ensure explicit account selection
      // If the page is running in a cross-origin isolated context (COOP/COEP),
      // accessing `window.closed` from the popup can be blocked causing the
      // popup-based flow to fail with console errors. Detect that and use the
      // redirect flow proactively to avoid the popup error noise.

      if (isCrossOriginIsolated || shouldUseRedirect) {
        console.info("Google auth using redirect", {
          currentUserUid: auth.currentUser?.uid ?? null,
          isCrossOriginIsolated,
          shouldUseRedirect,
        });
        await withAuthPersistenceRetry(() =>
          signInWithRedirect(auth, provider),
        );
        return;
      }

      try {
        const result = await withAuthPersistenceRetry(() =>
          signInWithPopup(auth, provider),
        );
        return result;
      } catch (popupErr) {
        // Some hosting setups (Cross-Origin-Opener-Policy) block reading
        // `window.closed` from the popup which causes the firebase popup
        // flow to throw. Fall back to redirect-based sign-in in that case.
        const message = (popupErr as Error)?.message || "";
        if (
          message.includes("Cross-Origin-Opener-Policy") ||
          message.includes("blocked the window.closed call") ||
          message.includes("Unable to use window.closed")
        ) {
          console.warn("Google popup flow failed; falling back to redirect", {
            currentUserUid: auth.currentUser?.uid ?? null,
            popupErrorMessage: message,
            isCrossOriginIsolated,
          });
          // Use redirect as a fallback; this will navigate away.
          await withAuthPersistenceRetry(() =>
            signInWithRedirect(auth, provider),
          );
          return; // caller should handle void result (redirect occurred)
        }
        throw popupErr;
      }
      // onAuthStateChanged will handle setting user and userLoggedIn
      // and creating a new user if one doesn't exist.
    } catch (err) {
      const authError = err as {
        code?: unknown;
        message?: unknown;
        name?: unknown;
      };
      console.error("Google auth failed", {
        currentUserUid: auth.currentUser?.uid ?? null,
        code: typeof authError.code === "string" ? authError.code : undefined,
        message:
          typeof authError.message === "string"
            ? authError.message
            : "Unknown Firebase auth error",
        name: typeof authError.name === "string" ? authError.name : undefined,
        isCrossOriginIsolated,
      });
      setError(err as Error);
      throw err; // Re-throw the error for the calling component
    } finally {
      setLoading(false);
    }
  };

  const sendLoginLink = async (email: string) => {
    setLoading(true);
    setError(null);
    try {
      const safeEmail = normalizeAndValidateEmail(email);
      const actionCodeSettings: ActionCodeSettings = {
        // Firebase requires an absolute URL (including domain) for continue URLs.
        // Use the current origin as a fallback when siteConfig provides a relative path.
        url: window.location.origin + siteConfig.pages.login.link,
        handleCodeInApp: true,
      };
      await withAuthPersistenceRetry(() =>
        sendSignInLinkToEmail(auth, safeEmail, actionCodeSettings),
      );
      window.localStorage.setItem(EMAIL_FOR_SIGN_IN_STORAGE_KEY, safeEmail);
    } catch (err) {
      setError(err as Error);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const signInWithLink = async (email: string, href: string) => {
    setLoading(true);
    setError(null);
    try {
      const safeEmail = normalizeAndValidateEmail(email);
      if (isSignInWithEmailLink(auth, href)) {
        const result = await withAuthPersistenceRetry(() =>
          signInWithEmailLink(auth, safeEmail, href),
        );
        window.localStorage.removeItem(EMAIL_FOR_SIGN_IN_STORAGE_KEY);
        return result;
      }
      throw new Error("Invalid sign-in link");
    } catch (err) {
      setError(err as Error);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  /** Signs in with the 6-digit code from `requestSignInCode()`. */
  const signInWithCode = async (email: string, code: string) => {
    setError(null);
    try {
      const { verifySignInCode } = await import("@/api/signInCode");
      const token = await verifySignInCode(email, code);
      await withAuthPersistenceRetry(() => signInWithCustomToken(auth, token));
    } catch (err) {
      setError(err as Error);
      throw err;
    }
  };

  const resetPassword = async (email: string) => {
    setLoading(true);
    setError(null);
    try {
      const safeEmail = normalizeAndValidateEmail(email);
      const actionCodeSettings: ActionCodeSettings = {
        url: window.location.origin + siteConfig.pages.login.link,
      };
      await withAuthPersistenceRetry(() =>
        sendPasswordResetEmail(auth, safeEmail, actionCodeSettings),
      );
    } catch (err) {
      setError(err as Error);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  // Signed-out visitors shouldn't be able to read the member data Firestore
  // saved for offline use. Clearing shuts Firestore down, so reload to home.
  const clearOfflineDataAndReload = async () => {
    try {
      const { clearOfflineData } = await import("@/config/firebase");
      markFirestoreTerminatedForSignOut();
      const cleared = await clearOfflineData();
      if (!cleared) {
        logger.warn(
          "Offline data not cleared on sign-out; another tab has it open",
        );
      }
    } catch (error) {
      Sentry.captureException(error);
    }
    window.location.assign(siteConfig.pages.home.link);
  };

  const logout = async () => {
    setLoading(true);
    setError(null);
    try {
      // Remove only the current device's push registration (best-effort,
      // non-blocking). Deleting the whole subcollection would silently stop
      // push notifications on other still-active devices; stale entries on
      // other devices are pruned by the Cloud Function's send failure handling.
      if (user) {
        const registrations = [
          { key: PUSH_SUBSCRIPTION_ID_KEY, collection: "pushSubscriptions" },
          { key: LEGACY_FCM_TOKEN_ID_KEY, collection: "fcmTokens" },
        ];
        for (const { key, collection } of registrations) {
          const id = localStorage.getItem(key);
          if (!id) continue;
          try {
            const [{ db }, { deleteDoc, doc }] = await Promise.all([
              import("@/config/firebase"),
              import("firebase/firestore"),
            ]);
            await deleteDoc(doc(db, "users", user.uid, collection, id));
          } catch {
            // Non-fatal — proceed with logout even if cleanup fails
          } finally {
            localStorage.removeItem(key);
          }
        }
      }
      await withAuthPersistenceRetry(() => signOut(auth));
      // onAuthStateChanged will handle setting user to null and userLoggedIn to false
      await clearOfflineDataAndReload();
    } catch (err) {
      setError(err as Error);
      throw err; // Re-throw the error for the calling component
    } finally {
      setLoading(false);
    }
  };

  const value = {
    user,
    userLoggedIn,
    loading,
    error,
    loginEmailAndPassword,
    signupEmailAndPassword,
    sendLoginLink,
    signInWithLink,
    signInWithCode,
    signInWithGoogle,
    resetPassword,
    logout,
  };

  return (
    <AuthContext.Provider value={value}>
      {user && <PushSubscriptionRegistrar uid={user.uid} />}
      {user && <AnalyticsUserTagger uid={user.uid} />}
      {children}
    </AuthContext.Provider>
  );
}

/**
 * Tags the current user in Google Analytics with their membership tier so
 * GA audiences / reports can segment by member type:
 *   - "full"       → paid full member
 *   - "handicap"   → paid handicap-only member
 *   - "non_paying" → authenticated but no active membership
 *
 * Polls for the analytics instance so that membership_tier is set even when
 * consent is granted after initial page load. Short-circuits the Firestore
 * profile read until analytics is actually enabled.
 */
/** Failed profile reads before AnalyticsUserTagger stops retrying. */
const ANALYTICS_TAG_MAX_FAILED_READS = 5;

function AnalyticsUserTagger({ uid }: { uid: string }) {
  useEffect(() => {
    let cancelled = false;
    let retryInterval: ReturnType<typeof setInterval> | null = null;
    let failedReads = 0;

    async function tag() {
      const instance = getAnalyticsInstance();
      if (!instance) return false; // not ready yet

      let profile;
      try {
        profile = await getUserProfile(uid);
      } catch (error) {
        // Tagging is best-effort: never let it reject. Offline, or denied
        // because Firestore sent the read before the auth token was attached
        // (seen on iOS Safari after its IndexedDB cache fails), is retried a
        // few times; anything else is reported once and polling stops.
        const code = extractFirebaseAuthError(error)?.code;
        const retryable =
          isFirestoreOfflineError(error) || code === "permission-denied";
        failedReads += 1;
        if (retryable && failedReads < ANALYTICS_TAG_MAX_FAILED_READS) {
          return false;
        }
        if (!retryable) Sentry.captureException(error);
        return true; // give up
      }

      if (cancelled) return true;

      const tier =
        profile?.membershipType === MEMBERSHIP_TYPES.FULL
          ? MEMBERSHIP_TYPES.FULL
          : profile?.membershipType === MEMBERSHIP_TYPES.HANDICAP
            ? MEMBERSHIP_TYPES.HANDICAP
            : "non_paying";
      setUserProperties(instance, { membership_tier: tier });
      return true; // done
    }

    const stopPolling = () => {
      if (retryInterval) {
        clearInterval(retryInterval);
        retryInterval = null;
      }
    };
    const reportAndStop = (error: unknown) => {
      Sentry.captureException(error);
      stopPolling();
      return true;
    };

    // Try immediately; if analytics isn't ready yet, poll until it is.
    tag()
      .catch(reportAndStop)
      .then((done) => {
        if (done || cancelled) return;
        retryInterval = setInterval(() => {
          tag()
            .catch(reportAndStop)
            .then((done) => {
              if (done || cancelled) stopPolling();
            });
        }, 2000);
      });

    return () => {
      cancelled = true;
      if (retryInterval) {
        clearInterval(retryInterval);
        retryInterval = null;
      }
    };
  }, [uid]);
  return null;
}

/** Thin component so usePushSubscription is only called when a user is present. */
function PushSubscriptionRegistrar({ uid }: { uid: string }) {
  const { shouldPrompt, needsResubscribe, requestPermission, dismissPrompt } =
    usePushSubscription(uid);
  if (needsResubscribe) {
    return (
      <NotificationPermissionPrompt
        title="Keep notifications on"
        description="Tap below to finish turning on notifications for this device."
        allowLabel="Turn on"
        onAllow={requestPermission}
        onDismiss={dismissPrompt}
      />
    );
  }
  if (!shouldPrompt) return null;
  return (
    <NotificationPermissionPrompt
      onAllow={requestPermission}
      onDismiss={dismissPrompt}
    />
  );
}
