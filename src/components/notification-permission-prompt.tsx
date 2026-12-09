import { FloatingPromptCard } from "@/components/floating-prompt-card";
import { useClaimPromptSlot } from "@/hooks/usePromptSlot";

interface NotificationPermissionPromptProps {
  onAllow: () => void;
  onDismiss: () => void;
  title?: string;
  description?: string;
  allowLabel?: string;
}

/**
 * Custom pre-permission prompt shown before the browser's native dialog.
 * Explains the value of push notifications and lets users opt in (or skip)
 * before the browser's irreversible permission request fires.
 */
export function NotificationPermissionPrompt({
  onAllow,
  onDismiss,
  title = "Stay in the loop",
  description = "Get notified about tournament registrations, results, and club announcements.",
  allowLabel = "Enable notifications",
}: NotificationPermissionPromptProps) {
  // Keeps the install-app prompt from stacking on top of this one.
  useClaimPromptSlot();
  return (
    <FloatingPromptCard
      title={title}
      description={description}
      icon="lucide:bell-ring"
      allow={{ label: allowLabel, icon: "lucide:bell", onPress: onAllow }}
      onDismiss={onDismiss}
    />
  );
}
