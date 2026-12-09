/// <reference types="vite/client" />

interface Window {
  gtag?: (command: string, ...args: unknown[]) => void;
  dataLayer?: unknown[];
}

/** Build identifier injected by Vite (see vite.config.ts); matches /version.json. */
declare const __APP_BUILD_ID__: string;
