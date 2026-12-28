import { useState, useEffect, type SubmitEvent } from "react";
import { Card, Button, Separator, Switch } from "@heroui/react";
import { Icon } from "@iconify/react";
import { useAuth } from "@/providers/AuthProvider";
import { useUserProfile } from "@/hooks/useUserProfile";
import { saveNotificationPreferences } from "@/api/users";
import type { NotificationPreferences } from "@/api/users";
import {
  resolvePreferences,
  DEFAULT_NOTIFICATION_PREFERENCES,
} from "@/utils/notificationPreferences";
import {
  usePushSubscription,
  isPushSupported,
} from "@/hooks/usePushSubscription";
import { addToast } from "@/providers/toast";
import BackButton from "@/components/back-button";
import { usePageTracking } from "@/hooks/usePageTracking";
import { useInstallMode } from "@/hooks/useInstallPrompt";
import { isIosDevice, isStandaloneApp, promptInstall } from "@/utils/pwa";

export default function NotificationSettingsPage() {
  usePageTracking("Notification Settings");
  const { user } = useAuth();
  const { userProfile, isLoading } = useUserProfile();
  const { requestPermission, isPushEnabledOnDevice } = usePushSubscription(
    user?.uid ?? null,
  );
  const showIosNotificationHelp = isIosDevice();
  const iosStandalone = isStandaloneApp();
  // iPhones have no install button; the setup steps below cover them.
  const canInstall = useInstallMode() === "native";

  // Track browser-level push permission state
  const [pushPermission, setPushPermission] =
    useState<NotificationPermission | null>(null);
  const [requestingPush, setRequestingPush] = useState(false);

  useEffect(() => {
    if (isPushSupported()) {
      setPushPermission(Notification.permission);
    }
  }, []);

  const [prefs, setPrefs] = useState<NotificationPreferences>(
    DEFAULT_NOTIFICATION_PREFERENCES,
  );
  const [_saving, setSaving] = useState(false);

  // Keep local state in sync when the profile finishes loading
  // (only on first successful load, not on every render)
  useEffect(() => {
    if (!isLoading && userProfile) {
      setPrefs(resolvePreferences(userProfile.notificationPreferences));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, userProfile]);

  function toggle(key: keyof NotificationPreferences) {
    setPrefs((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  async function handleSave(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!user?.uid) return;
    setSaving(true);
    try {
      await saveNotificationPreferences(user.uid, prefs);
      addToast({
        title: "Preferences saved",
        description: "Your notification settings have been updated.",
        color: "success",
      });
    } catch (err) {
      addToast({
        title: "Failed to save",
        description: err instanceof Error ? err.message : "Unknown error",
        color: "danger",
      });
    } finally {
      setSaving(false);
    }
  }

  function handleReset() {
    setPrefs(DEFAULT_NOTIFICATION_PREFERENCES);
  }

  const pushStatus =
    pushPermission === "denied"
      ? "blocked"
      : pushPermission === "granted" && isPushEnabledOnDevice
        ? "enabled"
        : pushPermission === "granted"
          ? "off-device"
          : "off";

  return (
    <div className="py-6 flex flex-col items-center px-3 sm:px-4">
      <div className="w-full max-w-lg mb-3">
        <BackButton />
      </div>
      <Card className="w-full max-w-lg p-2">
        <Card.Header className="flex flex-col items-start px-4 pt-4 pb-0 gap-1">
          <div className="flex items-center gap-2">
            <Icon icon="lucide:bell" className="text-xl text-accent" />
            <p className="text-lg font-semibold">Notification Settings</p>
          </div>
          <p className="text-sm text-muted">
            Manage your notification preferences
          </p>
        </Card.Header>
        <Card.Content className="overflow-visible">
          {canInstall && (
            <div className="mb-1 flex items-center justify-between gap-3 py-2">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent/10">
                  <Icon
                    icon="lucide:smartphone"
                    className="text-xl text-accent"
                  />
                </div>
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Get the RGC app
                  </p>
                  <p className="text-xs text-muted">
                    Open the club site in one tap, like any other app.
                  </p>
                </div>
              </div>
              <Button
                className="min-h-11 shrink-0"
                onPress={() => void promptInstall()}
              >
                Install
              </Button>
            </div>
          )}
          {showIosNotificationHelp && pushPermission !== "granted" && (
            <div
              role="note"
              aria-label="iPhone notification setup"
              className="mb-4 rounded-2xl border border-warning/40 bg-warning/5 px-4 py-4"
            >
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-warning/10">
                  <Icon
                    icon="lucide:smartphone"
                    className="text-xl text-warning"
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">
                    iPhone setup required
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    iPhone notifications only work from the Home Screen app, not
                    a regular Safari tab.
                  </p>
                  <ol className="mt-3 list-decimal space-y-1 pl-4 text-xs leading-relaxed text-muted">
                    {!iosStandalone && (
                      <>
                        <li>Open this site in Safari.</li>
                        <li>Tap Share, then Add to Home Screen.</li>
                        <li>Open the RGC app from your Home Screen.</li>
                      </>
                    )}
                    <li>Sign in from the Home Screen app.</li>
                    <li>Come back here and tap Enable notifications.</li>
                    <li>
                      If notifications were previously blocked, re-enable them
                      in iPhone Settings.
                    </li>
                  </ol>
                </div>
              </div>
            </div>
          )}

          {/* Push permission status */}
          {pushPermission !== null && (
            <>
              <div className="flex items-center justify-between gap-3 py-2 mb-1">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      pushStatus === "enabled"
                        ? "bg-success/10"
                        : pushStatus === "blocked"
                          ? "bg-danger/10"
                          : "bg-default/60"
                    }`}
                  >
                    <Icon
                      icon={
                        pushStatus === "enabled"
                          ? "lucide:bell-ring"
                          : pushStatus === "blocked"
                            ? "lucide:bell-off"
                            : "lucide:bell"
                      }
                      className={`text-xl ${
                        pushStatus === "enabled"
                          ? "text-success"
                          : pushStatus === "blocked"
                            ? "text-danger"
                            : "text-muted"
                      }`}
                    />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-foreground">
                      {pushStatus === "enabled"
                        ? "Push notifications enabled on this device"
                        : pushStatus === "blocked"
                          ? "Push notifications blocked"
                          : pushStatus === "off-device"
                            ? "Push notifications off on this device"
                            : "Push notifications off"}
                    </p>
                    <p className="text-xs text-muted">
                      {pushStatus === "enabled"
                        ? "You'll receive alerts in this browser even when the app is in the background."
                        : pushStatus === "blocked"
                          ? "Unblock in your browser's site settings to enable."
                          : pushStatus === "off-device"
                            ? "Notifications may still be enabled on another device, but this browser is not registered for push alerts."
                            : "Enable to receive alerts when the app is in the background."}
                    </p>
                  </div>
                </div>
                {(pushStatus === "off" || pushStatus === "off-device") && (
                  <Button
                    size="sm"
                    variant="tertiary"
                    className="shrink-0"
                    isDisabled={requestingPush}
                    onPress={async () => {
                      setRequestingPush(true);
                      await requestPermission();
                      if ("Notification" in window) {
                        setPushPermission(Notification.permission);
                      }
                      setRequestingPush(false);
                    }}
                  >
                    Enable
                  </Button>
                )}
              </div>
              <Separator className="my-3" />
            </>
          )}
          <form className="flex flex-col gap-2" onSubmit={handleSave}>
            {/* Column headers */}
            <div className="flex items-center gap-2 px-4 pb-0.5">
              <div className="flex-1" />
              <div className="flex items-center gap-1 w-16 justify-center text-xs text-muted font-medium">
                <Icon icon="lucide:bell" className="text-sm" />
                Push
              </div>
              <div className="flex items-center gap-1 w-16 justify-center text-xs text-muted font-medium">
                <Icon icon="lucide:mail" className="text-sm" />
                Email
              </div>
            </div>

            {/* Tournament Registration */}
            <div className="flex items-center bg-surface-secondary rounded-lg px-4 py-3 gap-4">
              <div className="flex-1 min-w-0">
                <p className="text-base">Tournament Registration</p>
                <p className="text-sm text-muted">
                  When you are added to a tournament team
                </p>
              </div>
              <div className="w-16 flex justify-center">
                <Switch
                  isSelected={prefs.tournamentRegistration}
                  onChange={() => toggle("tournamentRegistration")}
                  isDisabled={isLoading}
                  aria-label="Push: Tournament Registration"
                >
                  <Switch.Content>
                    <Switch.Control className="shrink-0">
                      <Switch.Thumb />
                    </Switch.Control>
                  </Switch.Content>
                </Switch>
              </div>
              <div className="w-16 flex justify-center">
                <Switch
                  isSelected={prefs.emailTournamentRegistration}
                  onChange={() => toggle("emailTournamentRegistration")}
                  isDisabled={isLoading}
                  aria-label="Email: Tournament Registration"
                >
                  <Switch.Content>
                    <Switch.Control className="shrink-0">
                      <Switch.Thumb />
                    </Switch.Control>
                  </Switch.Content>
                </Switch>
              </div>
            </div>

            {/* Tournament Updates */}
            <div className="flex items-center bg-surface-secondary rounded-lg px-4 py-3 gap-4">
              <div className="flex-1 min-w-0">
                <p className="text-base">Tournament Updates & Cancellations</p>
                <p className="text-sm text-muted">
                  When registration opens, a tournament is canceled, or has
                  important updates
                </p>
              </div>
              <div className="w-16 flex justify-center">
                <Switch
                  isSelected={prefs.tournamentUpdates}
                  onChange={() => toggle("tournamentUpdates")}
                  isDisabled={isLoading}
                  aria-label="Push: Tournament Updates"
                >
                  <Switch.Content>
                    <Switch.Control className="shrink-0">
                      <Switch.Thumb />
                    </Switch.Control>
                  </Switch.Content>
                </Switch>
              </div>
              <div className="w-16 flex justify-center">
                <Switch
                  isSelected={prefs.emailTournamentUpdates}
                  onChange={() => toggle("emailTournamentUpdates")}
                  isDisabled={isLoading}
                  aria-label="Email: Tournament Updates"
                >
                  <Switch.Content>
                    <Switch.Control className="shrink-0">
                      <Switch.Thumb />
                    </Switch.Control>
                  </Switch.Content>
                </Switch>
              </div>
            </div>

            {/* Announcements */}
            <div className="flex items-center bg-surface-secondary rounded-lg px-4 py-3 gap-4">
              <div className="flex-1 min-w-0">
                <p className="text-base">Announcements</p>
                <p className="text-sm text-muted">
                  Club news and general announcements
                </p>
              </div>
              <div className="w-16 flex justify-center">
                <Switch
                  isSelected={prefs.generalAnnouncements}
                  onChange={() => toggle("generalAnnouncements")}
                  isDisabled={isLoading}
                  aria-label="Push: Announcements"
                >
                  <Switch.Content>
                    <Switch.Control className="shrink-0">
                      <Switch.Thumb />
                    </Switch.Control>
                  </Switch.Content>
                </Switch>
              </div>
              <div className="w-16 flex justify-center">
                <Switch
                  isSelected={prefs.emailGeneralAnnouncements}
                  onChange={() => toggle("emailGeneralAnnouncements")}
                  isDisabled={isLoading}
                  aria-label="Email: Announcements"
                >
                  <Switch.Content>
                    <Switch.Control className="shrink-0">
                      <Switch.Thumb />
                    </Switch.Control>
                  </Switch.Content>
                </Switch>
              </div>
            </div>

            {/* New Features */}
            <div className="flex items-center bg-surface-secondary rounded-lg px-4 py-3 gap-4">
              <div className="flex-1 min-w-0">
                <p className="text-base">New Features</p>
                <p className="text-sm text-muted">
                  New app features and improvements
                </p>
              </div>
              <div className="w-16 flex justify-center">
                <Switch
                  isSelected={prefs.newFeatures}
                  onChange={() => toggle("newFeatures")}
                  isDisabled={isLoading}
                  aria-label="Push: New Features"
                >
                  <Switch.Content>
                    <Switch.Control className="shrink-0">
                      <Switch.Thumb />
                    </Switch.Control>
                  </Switch.Content>
                </Switch>
              </div>
              <div className="w-16 flex justify-center">
                <Switch
                  isSelected={prefs.emailNewFeatures}
                  onChange={() => toggle("emailNewFeatures")}
                  isDisabled={isLoading}
                  aria-label="Email: New Features"
                >
                  <Switch.Content>
                    <Switch.Control className="shrink-0">
                      <Switch.Thumb />
                    </Switch.Control>
                  </Switch.Content>
                </Switch>
              </div>
            </div>

            <div className="flex w-full justify-end gap-2 pt-4">
              <Button variant="outline" onPress={handleReset}>
                Reset to Default
              </Button>
              <Button type="submit" isDisabled={isLoading}>
                Save Changes
              </Button>
            </div>
          </form>
        </Card.Content>
      </Card>
    </div>
  );
}
