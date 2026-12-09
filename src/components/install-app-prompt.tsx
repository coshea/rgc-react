import { useEffect } from "react";
import { Button, Card } from "@heroui/react";
import { Icon } from "@iconify/react";

import { useInstallPrompt } from "@/hooks/useInstallPrompt";
import { AnalyticsEvent, trackEvent } from "@/utils/analytics";

/**
 * Invites members to add the site to their home screen. Chromium browsers get
 * an Install button that opens the browser's own dialog; iOS has no such API,
 * so it shows the Share → Add to Home Screen steps instead. iPhone push
 * notifications only work from the installed app.
 */
export function InstallAppPrompt() {
  const { mode, install, dismiss } = useInstallPrompt();

  useEffect(() => {
    if (!mode) return;
    trackEvent(AnalyticsEvent.PWA_INSTALL_PROMPT_VIEW, {
      method: mode === "native" ? "native" : "ios_instructions",
    });
  }, [mode]);

  if (!mode) return null;

  return (
    <Card
      role="region"
      aria-label="Install the RGC app"
      className="mb-3 border border-accent/30"
    >
      <Card.Content className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10">
            <Icon icon="lucide:smartphone" className="text-xl text-accent" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">
              Get the RGC app
            </p>
            {mode === "native" ? (
              <p className="mt-0.5 text-sm text-muted">
                Add it to your home screen for one-tap access, notifications and
                tournament info at the course.
              </p>
            ) : (
              <p className="mt-0.5 text-sm text-muted">
                Tap{" "}
                <Icon
                  icon="lucide:share"
                  aria-label="Share"
                  className="inline-block align-[-2px] text-base text-foreground"
                />{" "}
                Share, then <strong>Add to Home Screen</strong>. Notifications
                on iPhone only work from the home screen app.
              </p>
            )}
          </div>
        </div>
        <div className="flex gap-2 sm:shrink-0">
          {mode === "native" && (
            <Button className="min-h-11 flex-1 sm:flex-none" onPress={install}>
              <Icon icon="lucide:download" className="shrink-0" />
              Install
            </Button>
          )}
          <Button
            variant="tertiary"
            className="min-h-11 flex-1 sm:flex-none"
            onPress={dismiss}
          >
            {mode === "native" ? "Not now" : "Got it"}
          </Button>
        </div>
      </Card.Content>
    </Card>
  );
}
