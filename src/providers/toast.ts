// Centralized toast export so app code does not import from the UI library directly.
// This makes it easy to change providers in one place and matches our AI rules.
import { toast } from "@heroui/react";

export type ToastArgs = {
  title: string;
  description?: string;
  color?:
    | "success"
    | "danger"
    | "warning"
    | "default"
    | "accent"
    | "primary"
    | "secondary";
  /** Milliseconds before auto-dismiss; 0 keeps the toast until closed. */
  timeout?: number;
  /** Optional action button; the toast closes after it is pressed. */
  action?: { label: string; onPress: () => void };
};

/**
 * Wrapper around the HeroUI v3 toast() function.
 * Maps legacy `color` values to v3 helper methods so all call-sites stay unchanged.
 */
export const addToast = ({
  title,
  description,
  color,
  timeout,
  action,
}: ToastArgs): void => {
  let toastId: string | undefined;
  const hasOptions = !!description || timeout !== undefined || !!action;
  const opts = hasOptions
    ? {
        ...(description && { description }),
        ...(timeout !== undefined && { timeout }),
        ...(action && {
          actionProps: {
            children: action.label,
            onPress: () => {
              if (toastId) toast.close(toastId);
              action.onPress();
            },
          },
        }),
      }
    : undefined;
  switch (color) {
    case "success":
      toastId = toast.success(title, opts);
      break;
    case "danger":
      toastId = toast.danger(title, opts);
      break;
    case "warning":
      toastId = toast.warning(title, opts);
      break;
    default:
      toastId = toast(title, opts);
  }
};
