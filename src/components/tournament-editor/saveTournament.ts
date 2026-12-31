import type { DocumentData } from "firebase/firestore";
import type { Tournament } from "@/types/tournament";
import type { WinnerGroup, WinnerPlace } from "@/types/winner";
import { normalizeBracketRoundPayouts } from "@/utils/bracketPayouts";
import type { TournamentFormValues } from "./useTournamentForm";

/**
 * Updates the tournament, or creates it at `urlSlug` when `tournamentId` is
 * null, and returns it as saved.
 */
export async function saveTournament(
  values: TournamentFormValues,
  { tournamentId, urlSlug }: { tournamentId: string | null; urlSlug: string },
): Promise<Tournament> {
  const {
    title,
    description,
    detailsMarkdown,
    date,
    registrationStart,
    registrationEnd,
    registrationOpeningNotificationEnabled,
    players,
    maxTeams,
    prizePool,
    tee,
    assignedTeeTimes,
    goldTeesEnabled,
    bracketNotificationsDisabled,
    previousTournamentId,
    status,
    weather,
    winnerGroups,
    bracketRoundPayouts,
  } = values;
  const { db } = await import("@/config/firebase");
  const { collection, updateDoc, doc, deleteField } =
    await import("firebase/firestore");
  const sanitizedBracketRoundPayouts =
    normalizeBracketRoundPayouts(bracketRoundPayouts);
  // Sanitize winnerGroups to avoid writing `undefined` fields to Firestore
  const sanitizedGroups: WinnerGroup[] = (winnerGroups || []).map((g) => ({
    ...g,
    winners: (g.winners || []).map((w): WinnerPlace => {
      const out: WinnerPlace = {
        id: w.id,
        place: w.place,
        competitors: w.competitors || [],
      };
      if (w.prizeAmount !== undefined && w.prizeAmount !== null) {
        out.prizeAmount = w.prizeAmount;
      }
      if (w.score !== undefined && w.score !== null) {
        out.score = w.score;
      }
      if (typeof w.roundsWon === "number") {
        out.roundsWon = w.roundsWon;
      }
      return out;
    }),
  }));

  const tournamentData: DocumentData = {
    title,
    description,
    detailsMarkdown,
    players,
    status,
    prizePool,
    winnerGroups: sanitizedGroups, // grouped model
    date: date ? new Date(date.toString()) : new Date(),
    tee,
    assignedTeeTimes,
    goldTeesEnabled,
    bracketNotificationsDisabled,
  };

  const parsedStart = registrationStart
    ? new Date(registrationStart.toString())
    : undefined;
  const parsedEnd = registrationEnd
    ? new Date(registrationEnd.toString())
    : undefined;

  if (parsedStart) {
    tournamentData.registrationStart = parsedStart;
  } else if (tournamentId) {
    tournamentData.registrationStart = deleteField();
  }

  if (parsedEnd) {
    tournamentData.registrationEnd = parsedEnd;
  } else if (tournamentId) {
    tournamentData.registrationEnd = deleteField();
  }

  tournamentData.registrationOpeningNotificationEnabled =
    registrationOpeningNotificationEnabled;

  if (sanitizedBracketRoundPayouts.length > 0) {
    tournamentData.bracketRoundPayouts = sanitizedBracketRoundPayouts;
  } else if (tournamentId) {
    tournamentData.bracketRoundPayouts = deleteField();
  }

  if (
    typeof maxTeams === "number" &&
    Number.isFinite(maxTeams) &&
    maxTeams > 0
  ) {
    tournamentData.maxTeams = maxTeams;
  } else if (tournamentId) {
    tournamentData.maxTeams = deleteField();
  }

  // Add weather if it has a value, or use deleteField() to clear it on updates
  if (weather) {
    tournamentData.weather = weather;
  } else if (tournamentId) {
    // For updates: explicitly delete the field if it was cleared
    tournamentData.weather = deleteField();
  }

  // Add previousTournamentId if it has a value, or use deleteField() to clear it on updates
  if (previousTournamentId) {
    tournamentData.previousTournamentId = previousTournamentId;
  } else if (tournamentId) {
    // For updates: explicitly delete the field if it was cleared
    tournamentData.previousTournamentId = deleteField();
  }

  const colRef = collection(db, "tournaments");
  let createdDocRef: { id?: string } | null = null;
  if (tournamentId) {
    const docRef = doc(db, "tournaments", tournamentId);
    await updateDoc(docRef, tournamentData);
  } else {
    const { setDoc } = await import("firebase/firestore");
    const newDocRef = doc(colRef, urlSlug);
    await setDoc(newDocRef, tournamentData);
    createdDocRef = { id: urlSlug };
  }
  const savedTournament: Tournament = {
    title,
    description,
    detailsMarkdown,
    players,
    status,
    prizePool,
    winnerGroups: sanitizedGroups,
    bracketRoundPayouts:
      sanitizedBracketRoundPayouts.length > 0
        ? sanitizedBracketRoundPayouts
        : undefined,
    date: date ? new Date(date.toString()) : new Date(),
    tee,
    assignedTeeTimes,
    goldTeesEnabled,
    maxTeams:
      typeof maxTeams === "number" && Number.isFinite(maxTeams) && maxTeams > 0
        ? maxTeams
        : undefined,
    previousTournamentId: previousTournamentId || undefined,
    weather: weather || undefined,
    registrationStart: parsedStart || undefined,
    registrationEnd: parsedEnd || undefined,
    registrationOpeningNotificationEnabled,
    bracketNotificationsDisabled,
  };
  if (createdDocRef && createdDocRef.id) {
    savedTournament.firestoreId = createdDocRef.id;
  } else if (tournamentId) {
    savedTournament.firestoreId = tournamentId;
  }
  return savedTournament;
}
