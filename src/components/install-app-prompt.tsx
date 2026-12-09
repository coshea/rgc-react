import { useEffect } from "react";
import { Icon } from "@iconify/react";

import { FloatingPromptCard } from "@/components/floating-prompt-card";
import { useInstallPrompt } from "@/hooks/useInstallPrompt";
import { usePromptSlotTaken } from "@/hooks/usePromptSlot";
import { AnalyticsEvent, trackEvent } from "@/utils/analytics";

/**
 * Invites members to add the site to their home screen, in the same floating
 * card as the notifications prompt. Chromium browsers get an Install button
 * that opens the browser's own dialog; iOS has no such API, so it shows the
 * Share → Add to Home Screen steps instead. iPhone push notifications only
 * work from the installed app.
 */
export function InstallAppPrompt() {
  const { mode: installMode, install, dismiss } = useInstallPrompt();
  // The notifications prompt shares this corner and goes first.
  const slotTaken = usePromptSlotTaken();
  const mode = slotTaken ? null : installMode;

  useEffect(() => {
    if (!mode) return;
    trackEvent(AnalyticsEvent.PWA_INSTALL_PROMPT_VIEW, {
      method: mode === "native" ? "native" : "ios_instructions",
    });
  }, [mode]);

  if (!mode) return null;

  if (mode === "native") {
    return (
      <FloatingPromptCard
        title="Get the RGC app"
        description="Add it to your home screen for one-tap access, notifications and tournament info at the course."
        icon="lucide:smartphone"
        allow={{ label: "Install", icon: "lucide:download", onPress: install }}
        onDismiss={dismiss}
      />
    );
  }

  return (
    <FloatingPromptCard
      title="Get the RGC app"
      description={
        <>
          Tap{" "}
          <Icon
            icon="lucide:share"
            aria-label="Share"
            className="inline-block align-[-2px] text-sm text-foreground"
          />{" "}
          Share, then <strong>Add to Home Screen</strong>. Notifications on
          iPhone only work from the home screen app.
        </>
      }
      icon="lucide:smartphone"
      dismissLabel="Got it"
      onDismiss={dismiss}
    />
  );
}
