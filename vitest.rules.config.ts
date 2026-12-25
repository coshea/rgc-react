import { defineConfig } from "vitest/config";

// Security rules tests. They need the emulators: npm run test:rules
export default defineConfig({
  test: {
    environment: "node",
    include: ["e2e/rules/**/*.spec.ts"],
    // The files share one set of emulators.
    fileParallelism: false,
  },
});
