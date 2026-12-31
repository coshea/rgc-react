import type { BracketRoundPayout } from "@/types/tournament";
import { computeTotalPayout } from "@/utils/winners";
import type { TournamentFormValues } from "./useTournamentForm";

export type EditorErrors = Record<string, string>;

// Which validation error keys belong to which editor section, so the nav can
// flag a section and Save can jump to the first one with a problem.
const SECTION_ERROR_KEYS: Record<string, string[]> = {
  details: ["title", "description", "date", "urlSlug"],
  registration: ["registrationWindow"],
  format: ["players", "maxTeams", "prizePool"],
  results: ["winners", "bracketRoundPayouts"],
};

// Slugs that would collide with static routes under /tournaments.
const RESERVED_SLUGS = new Set(["new"]);

export const sectionHasError = (
  sectionId: string,
  errors: EditorErrors,
): boolean => (SECTION_ERROR_KEYS[sectionId] ?? []).some((k) => !!errors[k]);

export function getBracketRoundPayoutError(
  payouts: BracketRoundPayout[],
): string | undefined {
  const seenPayoutRounds = new Set<number>();
  for (const payout of payouts) {
    if (!Number.isFinite(payout.round) || payout.round < 1) {
      return "Bracket payout rounds must be 1 or greater";
    }
    if (!Number.isFinite(payout.amount) || payout.amount < 0) {
      return "Bracket payout amounts cannot be negative";
    }
    if (
      payout.runnerUpAmount !== undefined &&
      (!Number.isFinite(payout.runnerUpAmount) || payout.runnerUpAmount < 0)
    ) {
      return "Runner-up payouts cannot be negative";
    }
    if (seenPayoutRounds.has(payout.round)) {
      return "Each bracket round can only be configured once";
    }
    seenPayoutRounds.add(payout.round);
  }
  return undefined;
}

interface ValidationContext {
  isEditing: boolean;
  completed: boolean;
  urlSlug: string;
  slugChecking: boolean;
  slugAvailable: boolean | null;
}

export function validateTournament(
  values: TournamentFormValues,
  {
    isEditing,
    completed,
    urlSlug,
    slugChecking,
    slugAvailable,
  }: ValidationContext,
): EditorErrors {
  const {
    title,
    description,
    date,
    players,
    maxTeams,
    prizePool,
    bracketRoundPayouts,
    registrationStart,
    registrationEnd,
    winnerGroups,
  } = values;
  const newErrors: EditorErrors = {};

  if (!title.trim()) newErrors.title = "Title is required";
  if (!description.trim()) newErrors.description = "Description is required";
  if (!date) newErrors.date = "Date is required";
  if (!isEditing) {
    if (!urlSlug) {
      newErrors.urlSlug = "URL slug is required";
    } else if (RESERVED_SLUGS.has(urlSlug)) {
      newErrors.urlSlug = "This URL is reserved. Choose a different one.";
    } else if (
      !/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(urlSlug) &&
      urlSlug.length > 1
    ) {
      newErrors.urlSlug =
        "Slug must be lowercase letters, numbers, and hyphens";
    } else if (slugChecking) {
      newErrors.urlSlug = "Checking availability...";
    } else if (slugAvailable === false) {
      newErrors.urlSlug = "This URL is already taken";
    }
  }
  // markdown not required but if provided can be large; no validation now
  if (players < 1) newErrors.players = "Must have at least 1 player";
  if (maxTeams !== undefined && maxTeams < 1) {
    newErrors.maxTeams = "Must be at least 1 team";
  }
  if (prizePool < 0) newErrors.prizePool = "Prize pool cannot be negative";
  const bracketRoundPayoutError =
    getBracketRoundPayoutError(bracketRoundPayouts);
  if (bracketRoundPayoutError) {
    newErrors.bracketRoundPayouts = bracketRoundPayoutError;
  }
  const parsedStart = registrationStart
    ? new Date(registrationStart.toString())
    : undefined;
  const parsedEnd = registrationEnd
    ? new Date(registrationEnd.toString())
    : undefined;
  if (parsedStart && parsedEnd && parsedStart.getTime() > parsedEnd.getTime()) {
    newErrors.registrationWindow =
      "Registration closing time must be after the opening time";
  }

  // Grouped winners validation replaces legacy winners
  if (completed && winnerGroups.length > 0) {
    const totalPrizeAmount = computeTotalPayout(winnerGroups);
    if (totalPrizeAmount > prizePool) {
      newErrors.winners = "Total prize amount exceeds prize pool";
    }
    const hasEmptyPlaces = winnerGroups.some((g) =>
      (g.winners || []).some(
        (w) => !w.competitors || w.competitors.length === 0,
      ),
    );
    if (hasEmptyPlaces) {
      newErrors.winners = "All winners must have competitors selected";
    }
  }

  return newErrors;
}
