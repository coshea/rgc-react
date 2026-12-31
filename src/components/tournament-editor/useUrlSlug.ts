import React from "react";
import type { DateValue } from "@internationalized/date";
import { toSlug } from "./formUtils";

/** The URL slug of a new tournament, and whether it is free. */
export function useUrlSlug({
  isEditing,
  title,
  date,
}: {
  isEditing: boolean;
  title: string;
  date: DateValue | null;
}) {
  const [urlSlug, setUrlSlugRaw] = React.useState("");
  const [slugEdited, setSlugEdited] = React.useState(false);
  const [slugChecking, setSlugChecking] = React.useState(false);
  const [slugAvailable, setSlugAvailable] = React.useState<boolean | null>(
    null,
  );

  const setUrlSlug = React.useCallback((raw: string, manual = false) => {
    const sanitized = raw
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "")
      .replace(/-{2,}/g, "-")
      .replace(/^-+|-+$/g, "");
    setUrlSlugRaw(sanitized);
    setSlugAvailable(null);
    if (manual) setSlugEdited(true);
  }, []);

  // Auto-generate slug from year + title when not manually edited
  React.useEffect(() => {
    if (isEditing || slugEdited) return;
    const year = date ? new Date(date.toString()).getUTCFullYear() : "";
    const base = year ? `${year}-${toSlug(title)}` : toSlug(title);
    setUrlSlugRaw(base.replace(/-{2,}/g, "-").replace(/^-+|-+$/, ""));
    setSlugAvailable(null);
  }, [title, date, isEditing, slugEdited]);

  // Debounced uniqueness check
  React.useEffect(() => {
    if (isEditing || !urlSlug) return;
    setSlugChecking(true);
    setSlugAvailable(null);
    const timer = setTimeout(async () => {
      try {
        const { db } = await import("@/config/firebase");
        const { doc, getDoc } = await import("firebase/firestore");
        const snap = await getDoc(doc(db, "tournaments", urlSlug));
        setSlugAvailable(!snap.exists());
      } catch {
        setSlugAvailable(null);
      } finally {
        setSlugChecking(false);
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [urlSlug, isEditing]);

  return { urlSlug, setUrlSlug, slugChecking, slugAvailable };
}
