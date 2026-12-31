import React from "react";
import * as Sentry from "@sentry/react";
import { recalculateTournamentBracketPayouts } from "@/api/brackets";
import { addToast } from "@/providers/toast";
import type { TournamentFormValues } from "./useTournamentForm";
import { getBracketRoundPayoutError, type EditorErrors } from "./validation";

type Payouts = Pick<
  TournamentFormValues,
  "winnerGroups" | "bracketRoundPayouts"
>;

/** Saves the payout settings and refreshes the bracket winners from them. */
export function useRecalculateBracketPayouts({
  tournamentId,
  winnerGroups,
  bracketRoundPayouts,
  onRecalculated,
  setErrors,
}: Payouts & {
  tournamentId: string | null;
  onRecalculated: (saved: Payouts) => void;
  setErrors: React.Dispatch<React.SetStateAction<EditorErrors>>;
}) {
  const [recalculatingBracketPayouts, setRecalculatingBracketPayouts] =
    React.useState(false);

  const handleRecalculateBracketPayouts = React.useCallback(async () => {
    if (!tournamentId) return;

    const bracketRoundPayoutError =
      getBracketRoundPayoutError(bracketRoundPayouts);
    setErrors((prev) => {
      const next = { ...prev };
      if (bracketRoundPayoutError) {
        next.bracketRoundPayouts = bracketRoundPayoutError;
      } else {
        delete next.bracketRoundPayouts;
      }
      return next;
    });
    if (bracketRoundPayoutError) return;

    setRecalculatingBracketPayouts(true);
    try {
      const result = await recalculateTournamentBracketPayouts({
        tournamentId,
        bracketRoundPayouts,
        existingWinnerGroups: winnerGroups,
      });

      onRecalculated(result);

      if (result.bracket) {
        addToast({
          title: "Bracket payouts recalculated",
          description:
            "Saved bracket winners were refreshed using the current payout amounts.",
          color: "success",
        });
      } else {
        addToast({
          title: "Payout settings saved",
          description:
            "No bracket exists yet, so there were no winners to recalculate.",
          color: "warning",
        });
      }
    } catch (error) {
      Sentry.captureException(error);
      const code =
        typeof error === "object" && error !== null && "code" in error
          ? String((error as { code?: unknown }).code)
          : undefined;

      if (code === "permission-denied") {
        addToast({
          title: "Access Denied",
          description: "You do not have permission to perform this action.",
          color: "danger",
        });
      } else {
        addToast({
          title: "Error",
          description: "Failed to recalculate bracket payouts.",
          color: "danger",
        });
      }
    } finally {
      setRecalculatingBracketPayouts(false);
    }
  }, [
    tournamentId,
    bracketRoundPayouts,
    winnerGroups,
    onRecalculated,
    setErrors,
  ]);

  return { recalculatingBracketPayouts, handleRecalculateBracketPayouts };
}
