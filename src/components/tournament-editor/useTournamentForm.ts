import React from "react";
import {
  parseDate,
  parseDateTime,
  type CalendarDateTime,
  type DateValue,
} from "@internationalized/date";
import {
  TournamentStatus,
  type BracketRoundPayout,
  type Tournament,
  type TournamentWeather,
} from "@/types/tournament";
import type { WinnerGroup } from "@/types/winner";
import { getStatus } from "@/utils/tournamentStatus";
import {
  isAutomatedBracketWinnerGroup,
  mergeBracketWinnerGroups,
  normalizeBracketRoundPayouts,
} from "@/utils/bracketPayouts";
import { formatForDateTimeInput } from "./formUtils";
import { isTeeColor, type TeeColor } from "./SettingsSection";

export interface TournamentFormValues {
  title: string;
  description: string;
  detailsMarkdown: string;
  date: DateValue | null;
  registrationStart: CalendarDateTime | null;
  registrationEnd: CalendarDateTime | null;
  registrationOpeningNotificationEnabled: boolean;
  players: number;
  maxTeams: number | undefined;
  prizePool: number;
  tee: TeeColor;
  assignedTeeTimes: boolean;
  goldTeesEnabled: boolean;
  bracketNotificationsDisabled: boolean;
  previousTournamentId: string | undefined;
  status: TournamentStatus;
  weather: TournamentWeather | null;
  winnerGroups: WinnerGroup[];
  bracketRoundPayouts: BracketRoundPayout[];
}

const serializeValues = (
  values: TournamentFormValues,
): Record<string, string> =>
  Object.fromEntries(
    Object.entries({
      ...values,
      date: values.date?.toString(),
      registrationStart: values.registrationStart?.toString(),
      registrationEnd: values.registrationEnd?.toString(),
    }).map(([key, value]) => [key, JSON.stringify(value ?? null)]),
  );

/** The editor's form fields, and which of them have unsaved changes. */
export function useTournamentForm(
  tournament: Tournament | null | undefined,
  initialValues: Partial<Tournament> | undefined,
) {
  const seed: Partial<Tournament> = tournament ?? initialValues ?? {};

  const [title, setTitle] = React.useState(seed.title || "");
  const [description, setDescription] = React.useState(seed.description || "");
  const [detailsMarkdown, setDetailsMarkdown] = React.useState(
    seed.detailsMarkdown || "",
  );
  const [players, setPlayers] = React.useState(seed.players || 1);
  const [maxTeams, setMaxTeams] = React.useState<number | undefined>(
    typeof seed.maxTeams === "number" ? seed.maxTeams : undefined,
  );
  const [completed, setCompleted] = React.useState(
    getStatus(seed) === TournamentStatus.Completed ||
      getStatus(seed) === TournamentStatus.InProgress,
  );
  const [prizePool, setPrizePool] = React.useState(seed.prizePool || 0);
  const [winnerGroups, setWinnerGroups] = React.useState<WinnerGroup[]>(
    tournament?.winnerGroups ?? [],
  );
  const [bracketRoundPayouts, setBracketRoundPayouts] = React.useState<
    BracketRoundPayout[]
  >(() => normalizeBracketRoundPayouts(seed.bracketRoundPayouts));
  const [status, setStatus] = React.useState<TournamentStatus>(getStatus(seed));
  const [tee, setTee] = React.useState<TeeColor>(
    isTeeColor(seed.tee) ? (seed.tee as TeeColor) : "Mixed",
  );
  const [assignedTeeTimes, setAssignedTeeTimes] = React.useState<boolean>(
    Boolean(seed.assignedTeeTimes),
  );
  const [goldTeesEnabled, setGoldTeesEnabled] = React.useState<boolean>(
    Boolean(seed.goldTeesEnabled),
  );
  const [date, setDate] = React.useState<DateValue | null>(
    seed.date ? parseDate(seed.date.toISOString().split("T")[0]) : null,
  );
  const [previousTournamentId, setPreviousTournamentId] = React.useState<
    string | undefined
  >(seed.previousTournamentId);
  const [registrationStart, setRegistrationStart] =
    React.useState<CalendarDateTime | null>(
      seed.registrationStart
        ? parseDateTime(formatForDateTimeInput(seed.registrationStart))
        : null,
    );
  const [registrationEnd, setRegistrationEnd] =
    React.useState<CalendarDateTime | null>(
      seed.registrationEnd
        ? parseDateTime(formatForDateTimeInput(seed.registrationEnd))
        : null,
    );
  const [
    registrationOpeningNotificationEnabled,
    setRegistrationOpeningNotificationEnabled,
  ] = React.useState<boolean>(
    seed.registrationOpeningNotificationEnabled !== false,
  );
  const [bracketNotificationsDisabled, setBracketNotificationsDisabled] =
    React.useState<boolean>(Boolean(seed.bracketNotificationsDisabled));
  const [weather, setWeather] = React.useState<TournamentWeather | null>(
    seed.weather || null,
  );

  const incomingPreviousTournamentId =
    tournament?.previousTournamentId ?? undefined;

  const values: TournamentFormValues = {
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
  };

  // Unsaved-change tracking: each form field serialized, compared with the
  // values as of the last load or save. Live tools (entries, bracket) save on
  // their own and are not part of this.
  const formValues = serializeValues(values);
  const [savedValues, setSavedValues] =
    React.useState<Record<string, string>>(formValues);
  const unsavedCount = Object.keys(formValues).filter(
    (key) => formValues[key] !== savedValues[key],
  ).length;

  // Bracket results are saved live from the Bracket section, which regenerates
  // the bracket standings on the tournament doc. Pull those in so saving the
  // form doesn't write back standings from before the latest match result.
  const liveBracketWinnerGroupsKey = JSON.stringify(
    (tournament?.winnerGroups ?? []).filter(isAutomatedBracketWinnerGroup),
  );
  React.useEffect(() => {
    const liveGroups = JSON.parse(liveBracketWinnerGroupsKey) as WinnerGroup[];
    const withLiveBracketGroups = (groups: WinnerGroup[]) =>
      mergeBracketWinnerGroups(
        groups.filter((group) => !isAutomatedBracketWinnerGroup(group)),
        liveGroups,
      );
    setWinnerGroups((prev) => {
      const next = withLiveBracketGroups(prev);
      return JSON.stringify(next) === JSON.stringify(prev) ? prev : next;
    });
    setSavedValues((prev) => {
      const saved = JSON.parse(prev.winnerGroups ?? "[]") as WinnerGroup[];
      const next = JSON.stringify(withLiveBracketGroups(saved));
      return next === prev.winnerGroups
        ? prev
        : { ...prev, winnerGroups: next };
    });
  }, [liveBracketWinnerGroupsKey]);

  // Sync previousTournamentId state with tournament prop updates
  React.useEffect(() => {
    if (incomingPreviousTournamentId !== previousTournamentId) {
      setPreviousTournamentId(incomingPreviousTournamentId);
    }
  }, [incomingPreviousTournamentId, previousTournamentId]);

  const automatedBracketWinnerGroups = React.useMemo(
    () => winnerGroups.filter(isAutomatedBracketWinnerGroup),
    [winnerGroups],
  );

  const manualWinnerGroups = React.useMemo(
    () => winnerGroups.filter((group) => !isAutomatedBracketWinnerGroup(group)),
    [winnerGroups],
  );

  const handleManualWinnerGroupsChange = React.useCallback(
    (nextManualGroups: WinnerGroup[]) => {
      setWinnerGroups(
        mergeBracketWinnerGroups(
          nextManualGroups,
          automatedBracketWinnerGroups,
        ),
      );
    },
    [automatedBracketWinnerGroups],
  );

  /** Records the current values as saved. */
  const markSaved = () => setSavedValues(formValues);

  /** Shows payouts and standings that were just saved on their own. */
  const applySavedPayouts = React.useCallback(
    (
      saved: Pick<TournamentFormValues, "winnerGroups" | "bracketRoundPayouts">,
    ) => {
      setWinnerGroups(saved.winnerGroups);
      setBracketRoundPayouts(saved.bracketRoundPayouts);
      setSavedValues((prev) => ({
        ...prev,
        winnerGroups: JSON.stringify(saved.winnerGroups),
        bracketRoundPayouts: JSON.stringify(saved.bracketRoundPayouts),
      }));
    },
    [],
  );

  return {
    values,
    completed,
    unsavedCount,
    markSaved,
    applySavedPayouts,
    automatedBracketWinnerGroups,
    manualWinnerGroups,
    handleManualWinnerGroupsChange,
    setTitle,
    setDescription,
    setDetailsMarkdown,
    setDate,
    setRegistrationStart,
    setRegistrationEnd,
    setRegistrationOpeningNotificationEnabled,
    setPlayers,
    setMaxTeams,
    setPrizePool,
    setTee,
    setAssignedTeeTimes,
    setGoldTeesEnabled,
    setBracketNotificationsDisabled,
    setPreviousTournamentId,
    setStatus,
    setCompleted,
    setWeather,
    setBracketRoundPayouts,
  };
}
