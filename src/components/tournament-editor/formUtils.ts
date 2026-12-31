import type { DateValue } from "@internationalized/date";
import { parseToDate } from "@/utils/tournamentStatus";

export const formatTournamentDate = (date: DateValue | null): string | null => {
  if (!date) return null;
  // Tournament dates are date-only (midnight UTC); always format in UTC.
  return new Date(
    Date.UTC(date.year, date.month - 1, date.day),
  ).toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

export const formatForDateTimeInput = (value: unknown) => {
  const date = parseToDate(value);
  if (!date) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  const seconds = pad(date.getSeconds());
  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}`;
};

export const toSlug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/[\s-]+/g, "-");
