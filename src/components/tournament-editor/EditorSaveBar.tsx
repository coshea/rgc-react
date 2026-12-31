import React from "react";
import { Button } from "@heroui/react";
import { Icon } from "@iconify/react";

interface EditorSaveBarProps {
  formId: string;
  isEditing: boolean;
  isSubmitting: boolean;
  unsavedCount: number;
  onCancel: () => void;
}

/** Sits at the bottom of the screen, clear of the home indicator. */
export const EditorSaveBar: React.FC<EditorSaveBarProps> = ({
  formId,
  isEditing,
  isSubmitting,
  unsavedCount,
  onCancel,
}) => (
  <div className="sticky bottom-0 z-30 -mx-3 mt-6 flex items-center gap-3 border-t border-border bg-background px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:-mx-4 sm:px-4">
    <p
      className="mr-auto flex min-w-0 items-center gap-2 text-sm text-muted"
      aria-live="polite"
    >
      {unsavedCount > 0 && (
        <span className="h-2 w-2 shrink-0 rounded-full bg-warning" />
      )}
      {unsavedCount > 0
        ? `${unsavedCount} unsaved ${unsavedCount === 1 ? "change" : "changes"}`
        : isEditing
          ? "All changes saved"
          : "Not created yet"}
    </p>
    <Button
      variant="tertiary"
      onPress={onCancel}
      className="hidden md:inline-flex"
    >
      Cancel
    </Button>
    <Button
      type="submit"
      form={formId}
      isDisabled={isSubmitting}
      className="min-h-11 md:min-h-0"
    >
      {!isSubmitting && <Icon icon="lucide:save" />}
      {isEditing ? "Save Changes" : "Create Tournament"}
    </Button>
  </div>
);
