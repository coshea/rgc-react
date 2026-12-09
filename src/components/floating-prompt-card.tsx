import type { ReactNode } from "react";
import { Button } from "@heroui/react";
import { Icon } from "@iconify/react";

interface FloatingPromptCardProps {
  title: string;
  description: ReactNode;
  /** Iconify name for the badge beside the title. */
  icon: string;
  /** Primary action; omit for an informational card with only the dismiss button. */
  allow?: { label: string; icon: string; onPress: () => void };
  dismissLabel?: string;
  onDismiss: () => void;
}

/**
 * Fixed bottom-right card for opt-in prompts (notifications, installing the
 * app). It floats over the page rather than pushing content down. Show one at
 * a time: they share the same corner.
 */
export function FloatingPromptCard({
  title,
  description,
  icon,
  allow,
  dismissLabel = "Not now",
  onDismiss,
}: FloatingPromptCardProps) {
  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label={title}
      className="fixed bottom-[max(1.5rem,env(safe-area-inset-bottom))] right-5 z-[9999] w-80 animate-in slide-in-from-bottom-4 fade-in duration-300"
    >
      <div className="bg-surface border rounded-2xl shadow-2xl overflow-hidden">
        {/* Colour accent bar */}
        <div className="h-1 w-full bg-gradient-to-r from-primary to-secondary" />

        <div className="p-5">
          {/* Icon + heading */}
          <div className="flex items-start gap-3 mb-3">
            <div className="w-10 h-10 rounded-xl bg-accent/10 flex items-center justify-center shrink-0">
              <Icon icon={icon} className="text-2xl text-accent" />
            </div>
            <div>
              <p className="font-semibold text-sm text-foreground leading-tight">
                {title}
              </p>
              <div className="text-xs text-muted mt-0.5 leading-snug">
                {description}
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="flex gap-2 mt-4">
            {allow && (
              <Button
                size="sm"
                className="flex-1 font-medium"
                onPress={allow.onPress}
              >
                <Icon icon={allow.icon} className="text-sm shrink-0" />
                {allow.label}
              </Button>
            )}
            <Button
              size="sm"
              variant="tertiary"
              className={allow ? "shrink-0" : "flex-1"}
              onPress={onDismiss}
            >
              {dismissLabel}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
