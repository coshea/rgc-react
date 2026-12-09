import type { ReactNode } from "react";
import * as Sentry from "@sentry/react";
import { Button, Link } from "@heroui/react";
import { Icon } from "@iconify/react";
import { useLocation } from "react-router-dom";

import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { siteConfig } from "@/config/site";
import {
  isChunkLoadError,
  reloadOnceForChunkFailure,
} from "@/utils/chunkLoadRecovery";

function RouteErrorFallback({ error }: { error: unknown }) {
  const online = useOnlineStatus();
  // A page whose code was never downloaded can't open without a connection.
  const notSavedOffline = !online && isChunkLoadError(error);

  return (
    <div
      role="alert"
      className="mx-auto flex min-h-[50vh] max-w-md flex-col items-center justify-center gap-3 px-4 text-center"
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-warning/10">
        <Icon
          icon={notSavedOffline ? "lucide:wifi-off" : "lucide:triangle-alert"}
          className="text-2xl text-warning"
        />
      </div>
      <p className="text-lg font-semibold text-foreground">
        {notSavedOffline
          ? "This page isn't saved on this device yet"
          : "Something went wrong loading this page"}
      </p>
      <p className="text-sm text-muted">
        {notSavedOffline
          ? "Reconnect to open it. Tournaments, your profile and pages you've visited still work offline."
          : "Try reloading. If it keeps happening, let us know through the contact page."}
      </p>
      <div className="mt-2 flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
        <Button
          className="min-h-11"
          isDisabled={!online}
          onPress={() => window.location.reload()}
        >
          <Icon icon="lucide:rotate-cw" className="shrink-0" />
          {online ? "Reload" : "Waiting for connection"}
        </Button>
        <Link
          href={siteConfig.pages.home.link}
          className="flex min-h-11 items-center justify-center px-4"
        >
          Go to home
        </Link>
      </div>
    </div>
  );
}

/**
 * Catches errors from route pages (including lazy chunks that fail to load) so
 * one broken page doesn't blank the whole app. Resets when the route changes.
 */
export function RouteErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();

  return (
    <Sentry.ErrorBoundary
      key={pathname}
      beforeCapture={(scope, error) => {
        if (isChunkLoadError(error)) {
          scope.setLevel("warning");
          scope.setTag("error_type", "chunk_load_failure");
        }
      }}
      onError={(error) => {
        // A boundary stops the error reaching the window listeners that
        // reload after a deploy, so trigger that recovery here.
        if (isChunkLoadError(error)) {
          reloadOnceForChunkFailure(error, { report: false });
        }
      }}
      fallback={({ error }) => <RouteErrorFallback error={error} />}
    >
      {children}
    </Sentry.ErrorBoundary>
  );
}
