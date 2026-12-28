import { defineConfig } from "vitest/config";

// Runs the functions against the real Auth and Firestore emulators, from the
// repository root: npm run test:functions:emulator
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/__emulator__/**/*.spec.ts"],
    // The files share one set of emulators.
    fileParallelism: false,
    testTimeout: 20_000,
    env: { FUNCTIONS_EMULATOR: "true", RESEND_API_KEY: "test-key" },
  },
});
