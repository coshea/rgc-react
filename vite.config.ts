import { sentryVitePlugin } from "@sentry/vite-plugin";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const isPreviewBuild = process.env.VITE_SENTRY_ENVIRONMENT === "preview";

// Identifies this build. The running app compares it with /version.json to
// tell an installed app (which can stay open for days) that a deploy is out.
const buildId =
  process.env.SENTRY_RELEASE || process.env.GITHUB_SHA || `local-${Date.now()}`;

function versionFilePlugin(): Plugin {
  return {
    name: "rgc-version-file",
    apply: "build",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "version.json",
        source: JSON.stringify({ buildId }),
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  define: {
    __APP_BUILD_ID__: JSON.stringify(buildId),
  },
  optimizeDeps: {},
  resolve: {
    tsconfigPaths: true,
  },
  plugins: [
    react(),
    tailwindcss(),
    versionFilePlugin(),
    sentryVitePlugin({
      org: "ridgefield-golf-club",
      project: "rgc-react",
      release: {
        // CI sets SENTRY_RELEASE (e.g. rgc-react@9.10.0+<sha>) so the deploy
        // step can mark the same release as deployed. Locally the plugin
        // falls back to the git SHA.
        name: process.env.SENTRY_RELEASE || undefined,
        // Preview builds must not claim commits, or each production release's
        // commit range starts at the last preview instead of the last release.
        setCommits: isPreviewBuild
          ? false
          : { auto: true, ignoreMissing: true },
      },
      sourcemaps: {
        // Maps are uploaded to Sentry for symbolication; don't ship them publicly.
        filesToDeleteAfterUpload: ["./dist/**/*.map"],
      },
    }),
  ],
  build: {
    rollupOptions: {
      onwarn(warning, warn) {
        // Suppress sourcemap warnings from third-party packages with missing source files
        if (warning.code === "SOURCEMAP_ERROR") return;
        warn(warning);
      },
      output: {
        manualChunks: (id) => {
          if (/node_modules\/firebase\/auth/.test(id))
            return "vendor-firebase-auth";
          if (/node_modules\/firebase\/firestore/.test(id))
            return "vendor-firebase-firestore";
          if (/node_modules\/firebase\/storage/.test(id))
            return "vendor-firebase-storage";
          if (/node_modules\/(react-markdown|remark-gfm)/.test(id))
            return "vendor-markdown";
          if (/node_modules\/@tanstack\/react-query/.test(id))
            return "vendor-query";
          if (
            /node_modules\/(@heroui\/react|@heroicons\/react|@iconify\/react|framer-motion)/.test(
              id,
            )
          )
            return "vendor-ui";
          if (/node_modules\/(react\/|react-dom\/|react-router-dom\/)/.test(id))
            return "vendor-react";
        },
      },
    },

    chunkSizeWarningLimit: 1200,
    sourcemap: true,
  },
});
