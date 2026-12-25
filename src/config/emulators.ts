/**
 * Emulator mode: `npm run dev:demo` and the Playwright tests run the site
 * against the Firebase emulators with made-up data instead of production.
 *
 * `import.meta.env.DEV` is always false in a production build, so this can't be
 * switched on there and the emulator code is dropped from the bundle.
 */
export const USE_EMULATORS: boolean =
  import.meta.env.DEV &&
  !import.meta.env.VITEST &&
  import.meta.env.VITE_USE_FIREBASE_EMULATORS === "true";

/** Firebase never sends requests for a `demo-` project to real services. */
export const EMULATOR_PROJECT_ID = "demo-rgc";

export const EMULATOR_HOST = "127.0.0.1";

/** Must match `emulators` in firebase.json. */
export const EMULATOR_PORTS = {
  auth: 9099,
  firestore: 8080,
  functions: 5001,
  storage: 9199,
} as const;
