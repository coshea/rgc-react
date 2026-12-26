import React from "react";
import { Button, Modal } from "@heroui/react";
import { Icon } from "@iconify/react";
import { addToast } from "@/providers/toast";
import { recalculateTournamentBracketPayouts } from "@/api/brackets";
import {
  BracketRoundPayout,
  Tournament,
  TournamentStatus,
  TournamentWeather,
} from "@/types/tournament";
import type { WinnerGroup, WinnerPlace } from "@/types/winner";
import { getStatus, parseToDate } from "@/utils/tournamentStatus";
import { auth } from "@/config/firebase";
import { onLiveSnapshot } from "@/api/liveSnapshot";
import { User } from "@/api/users";
import { isActiveFullMember } from "@/utils/membership";
import type { Registration } from "@/components/registrations-list";
import {
  parseDate,
  parseDateTime,
  DateValue,
  CalendarDateTime,
} from "@internationalized/date";
import { computeTotalPayout } from "@/utils/winners";
import {
  isAutomatedBracketWinnerGroup,
  mergeBracketWinnerGroups,
  normalizeBracketRoundPayouts,
} from "@/utils/bracketPayouts";
import type { DocumentData } from "firebase/firestore";
import * as Sentry from "@sentry/react";

import { TextField, Input, FieldError } from "@heroui/react";
import { Label } from "react-aria-components";
import { BasicInfoSection } from "@/components/tournament-editor/BasicInfoSection";
import { RegistrationWindowSection } from "@/components/tournament-editor/RegistrationWindowSection";
import {
  SettingsSection,
  TeeColor,
  isTeeColor,
} from "@/components/tournament-editor/SettingsSection";
import {
  WinnersSection,
  shouldShowWinnersSection,
} from "@/components/tournament-editor/WinnersSection";
import { WeatherSection } from "@/components/tournament-editor/WeatherSection";
import {
  EditorChipBar,
  EditorSectionCard,
  EditorSidebar,
  scrollToSection,
  sectionDomId,
  useActiveSection,
  type EditorNavItem,
} from "@/components/tournament-editor/EditorNav";
import { RegistrationsSection } from "@/components/tournament-editor/RegistrationsSection";
import { BracketSection } from "@/components/tournament-editor/BracketSection";
import { DetailsPopoutModal } from "@/components/tournament-editor/DetailsPopoutModal";

interface TournamentEditorProps {
  tournament?: Tournament | null;
  // When creating, optional initial values to prepopulate the form
  initialValues?: Partial<Tournament>;
  onSave: (tournament: Tournament) => void;
  onCancel: () => void;
}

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

const formatTournamentDate = (date: DateValue | null): string | null => {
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

const formatForDateTimeInput = (value: unknown) => {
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

export const TournamentEditor: React.FC<TournamentEditorProps> = ({
  tournament,
  initialValues,
  onSave,
  onCancel,
}) => {
  const isEditing = !!tournament;

  const seed = isEditing
    ? (tournament as Partial<Tournament>)
    : initialValues || {};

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
  const [winnerGroups, setWinnerGroups] = React.useState<
    import("@/types/winner").WinnerGroup[]
  >(tournament?.winnerGroups ?? []);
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

  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [registrations, setRegistrations] = React.useState<Registration[]>([]);
  const [regsLoading, setRegsLoading] = React.useState(false);
  const [editingRegId, setEditingRegId] = React.useState<string | null>(null);
  const [allUsers, setAllUsers] = React.useState<User[]>([]);
  const activeUsers = React.useMemo(
    () => allUsers.filter((u) => !u.isMigrated && isActiveFullMember(u)),
    [allUsers],
  );
  const [allTournaments, setAllTournaments] = React.useState<Tournament[]>([]);
  const [addOpen, setAddOpen] = React.useState(false);
  const [newMembers, setNewMembers] = React.useState<string[]>([""]); // start with one slot
  const [newOpenSpotsOptIn, setNewOpenSpotsOptIn] = React.useState(false);
  const [adding, setAdding] = React.useState(false);
  const [detailsPopoutOpen, setDetailsPopoutOpen] = React.useState(false);
  const [discardOpen, setDiscardOpen] = React.useState(false);
  const [publishingBracket, setPublishingBracket] = React.useState(false);
  const [weather, setWeather] = React.useState<TournamentWeather | null>(
    seed.weather || null,
  );
  const [fetchingWeather, setFetchingWeather] = React.useState(false);
  const [recalculatingBracketPayouts, setRecalculatingBracketPayouts] =
    React.useState(false);

  // URL slug (new tournaments only)
  const [urlSlug, setUrlSlugRaw] = React.useState("");
  const [slugEdited, setSlugEdited] = React.useState(false);
  const [slugChecking, setSlugChecking] = React.useState(false);
  const [slugAvailable, setSlugAvailable] = React.useState<boolean | null>(
    null,
  );

  const incomingPreviousTournamentId =
    tournament?.previousTournamentId ?? undefined;
  const tournamentId = tournament?.firestoreId ?? null;

  // Unsaved-change tracking: each form field serialized, compared with the
  // values as of the last load or save. Live tools (entries, bracket) save on
  // their own and are not part of this.
  const formValues = React.useMemo<Record<string, string>>(
    () => ({
      title: JSON.stringify(title),
      description: JSON.stringify(description),
      detailsMarkdown: JSON.stringify(detailsMarkdown),
      date: JSON.stringify(date?.toString() ?? null),
      registrationStart: JSON.stringify(registrationStart?.toString() ?? null),
      registrationEnd: JSON.stringify(registrationEnd?.toString() ?? null),
      registrationOpeningNotificationEnabled: JSON.stringify(
        registrationOpeningNotificationEnabled,
      ),
      players: JSON.stringify(players),
      maxTeams: JSON.stringify(maxTeams ?? null),
      prizePool: JSON.stringify(prizePool),
      tee: JSON.stringify(tee),
      assignedTeeTimes: JSON.stringify(assignedTeeTimes),
      goldTeesEnabled: JSON.stringify(goldTeesEnabled),
      bracketNotificationsDisabled: JSON.stringify(
        bracketNotificationsDisabled,
      ),
      previousTournamentId: JSON.stringify(previousTournamentId ?? null),
      status: JSON.stringify(status),
      weather: JSON.stringify(weather),
      winnerGroups: JSON.stringify(winnerGroups),
      bracketRoundPayouts: JSON.stringify(bracketRoundPayouts),
    }),
    [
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
    ],
  );
  const [savedValues, setSavedValues] =
    React.useState<Record<string, string>>(formValues);
  const unsavedCount = Object.keys(formValues).filter(
    (key) => formValues[key] !== savedValues[key],
  ).length;
  const hasUnsavedChanges = unsavedCount > 0;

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

  // Warn before closing or reloading the tab with unsaved changes.
  React.useEffect(() => {
    if (!hasUnsavedChanges) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasUnsavedChanges]);

  const requestCancel = () => {
    if (hasUnsavedChanges) setDiscardOpen(true);
    else onCancel();
  };

  const sectionHasError = (
    sectionId: string,
    errs: Record<string, string>,
  ): boolean => (SECTION_ERROR_KEYS[sectionId] ?? []).some((k) => !!errs[k]);

  const showResults = shouldShowWinnersSection({
    isEditing,
    status,
    bracketRoundPayoutsCount: bracketRoundPayouts.length,
  });
  const navItems: EditorNavItem[] = [
    { id: "details", label: "Details", group: "Setup" },
    { id: "registration", label: "Registration" },
    { id: "format", label: "Format" },
    ...(showResults
      ? [{ id: "results", label: "Results", group: "After the event" }]
      : []),
    {
      id: "weather",
      label: "Weather",
      ...(showResults ? {} : { group: "After the event" }),
    },
    ...(isEditing && tournamentId
      ? [
          {
            id: "entries",
            label: "Entries",
            group: "Live tools",
            badge: registrations.length,
          },
          { id: "bracket", label: "Bracket" },
        ]
      : []),
  ].map((item) => ({ ...item, hasError: sectionHasError(item.id, errors) }));
  const activeSection = useActiveSection(navItems.map((item) => item.id));

  const toSlug = (text: string) =>
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, "")
      .trim()
      .replace(/[\s-]+/g, "-");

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

  // Sync previousTournamentId state with tournament prop updates
  React.useEffect(() => {
    if (incomingPreviousTournamentId !== previousTournamentId) {
      setPreviousTournamentId(incomingPreviousTournamentId);
    }
  }, [incomingPreviousTournamentId, previousTournamentId]);

  // NOTE: Admin Add Registration workflow should not auto-select the current user.
  // Admins need the ability to add arbitrary registrations on behalf of others.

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

  const getBracketRoundPayoutError = React.useCallback(
    (payouts: BracketRoundPayout[]): string | undefined => {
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
    },
    [],
  );

  const validateForm = (): Record<string, string> => {
    const newErrors: Record<string, string> = {};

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
    if (
      parsedStart &&
      parsedEnd &&
      parsedStart.getTime() > parsedEnd.getTime()
    ) {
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

    setErrors(newErrors);
    return newErrors;
  };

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

      setWinnerGroups(result.winnerGroups);
      setBracketRoundPayouts(result.bracketRoundPayouts);
      setSavedValues((prev) => ({
        ...prev,
        winnerGroups: JSON.stringify(result.winnerGroups),
        bracketRoundPayouts: JSON.stringify(result.bracketRoundPayouts),
      }));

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
    getBracketRoundPayoutError,
    bracketRoundPayouts,
    winnerGroups,
  ]);

  const handleFetchWeather = async () => {
    if (!date) {
      addToast({
        title: "Date Required",
        description: "Please set a tournament date before fetching weather",
        color: "warning",
      });
      return;
    }

    setFetchingWeather(true);
    try {
      const { fetchHistoricalWeather } = await import("@/utils/weather");
      const tournamentDate = new Date(date.toString());
      const weatherData = await fetchHistoricalWeather(tournamentDate);

      if (weatherData) {
        setWeather(weatherData);
        addToast({
          title: "Weather Fetched",
          description: `${weatherData.condition}, ${weatherData.temperature}°F`,
          color: "success",
        });
      } else {
        addToast({
          title: "No Weather Data",
          description: "Could not fetch weather for this date",
          color: "warning",
        });
      }
    } catch (error) {
      Sentry.captureException(error);
      addToast({
        title: "Error",
        description: "Failed to fetch weather data",
        color: "danger",
      });
    } finally {
      setFetchingWeather(false);
    }
  };

  const handleSubmit = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    const validationErrors = validateForm();
    const firstInvalid = navItems.find((item) =>
      sectionHasError(item.id, validationErrors),
    );
    if (Object.keys(validationErrors).length > 0) {
      if (firstInvalid) scrollToSection(firstInvalid.id);
      addToast({
        title: "Check the highlighted fields",
        description: firstInvalid
          ? `Fix the errors in ${firstInvalid.label} before saving.`
          : "Fix the errors before saving.",
        color: "danger",
      });
      return;
    }
    setIsSubmitting(true);
    try {
      if (!auth || !auth.currentUser) {
        addToast({
          title: "Authentication required",
          description: "You must be signed in to save tournaments.",
          color: "danger",
        });
        setIsSubmitting(false);
        return;
      }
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
      } else if (tournament && tournament.firestoreId) {
        tournamentData.registrationStart = deleteField();
      }

      if (parsedEnd) {
        tournamentData.registrationEnd = parsedEnd;
      } else if (tournament && tournament.firestoreId) {
        tournamentData.registrationEnd = deleteField();
      }

      tournamentData.registrationOpeningNotificationEnabled =
        registrationOpeningNotificationEnabled;

      if (sanitizedBracketRoundPayouts.length > 0) {
        tournamentData.bracketRoundPayouts = sanitizedBracketRoundPayouts;
      } else if (tournament && tournament.firestoreId) {
        tournamentData.bracketRoundPayouts = deleteField();
      }

      if (
        typeof maxTeams === "number" &&
        Number.isFinite(maxTeams) &&
        maxTeams > 0
      ) {
        tournamentData.maxTeams = maxTeams;
      } else if (tournament && tournament.firestoreId) {
        tournamentData.maxTeams = deleteField();
      }

      // Add weather if it has a value, or use deleteField() to clear it on updates
      if (weather) {
        tournamentData.weather = weather;
      } else if (tournament && tournament.firestoreId) {
        // For updates: explicitly delete the field if it was cleared
        tournamentData.weather = deleteField();
      }

      // Add previousTournamentId if it has a value, or use deleteField() to clear it on updates
      if (previousTournamentId) {
        tournamentData.previousTournamentId = previousTournamentId;
      } else if (tournament && tournament.firestoreId) {
        // For updates: explicitly delete the field if it was cleared
        tournamentData.previousTournamentId = deleteField();
      }

      const colRef = collection(db, "tournaments");
      let createdDocRef: { id?: string } | null = null;
      if (tournament && tournament.firestoreId) {
        const docRef = doc(db, "tournaments", tournament.firestoreId);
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
          typeof maxTeams === "number" &&
          Number.isFinite(maxTeams) &&
          maxTeams > 0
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
      } else if (tournament && tournament.firestoreId) {
        savedTournament.firestoreId = tournament.firestoreId;
      }
      setSavedValues(formValues);
      onSave(savedTournament);
      addToast({
        title: isEditing ? "Tournament Updated" : "Tournament Created",
        description: `${savedTournament.title} has been successfully ${isEditing ? "updated" : "created"}.`,
        color: "success",
      });
    } catch (error) {
      Sentry.captureException(error);
      addToast({
        title: "Error",
        description: "Failed to save tournament. Please try again.",
        color: "danger",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  React.useEffect(() => {
    let unsubRegs: (() => void) | null = null;
    let unsubUsers: (() => void) | null = null;
    const init = async () => {
      if (!tournamentId) return;
      setRegsLoading(true);
      try {
        const { collection, orderBy, query } =
          await import("firebase/firestore");
        const { db } = await import("@/config/firebase");
        // Users real-time
        const usersCol = collection(db, "users");
        unsubUsers = onLiveSnapshot(usersCol, (snap) => {
          const list: User[] = snap.docs.map((d) => {
            const data = d.data() as unknown as Omit<User, "id">;
            return { id: d.id, ...data };
          });
          setAllUsers(list);
        });
        // Registrations real-time ordered by registeredAt
        const regsCol = collection(
          db,
          "tournaments",
          tournamentId,
          "registrations",
        );
        const qRegs = query(regsCol, orderBy("registeredAt", "asc"));
        unsubRegs = onLiveSnapshot(
          qRegs,
          (snap) => {
            const list = snap.docs.map((d) => {
              const data = d.data() as Record<string, unknown>;
              return { id: d.id, ...data };
            });
            setRegistrations(list);
            setRegsLoading(false);
          },
          (err) => {
            console.error("Failed to load registrations", err);
            addToast({
              title: "Error",
              description: "Failed to load registrations",
              color: "danger",
            });
            setRegsLoading(false);
          },
        );
      } catch (e) {
        console.error("Realtime init failed", e);
        setRegsLoading(false);
      }
    };
    init();
    return () => {
      if (unsubRegs) unsubRegs();
      if (unsubUsers) unsubUsers();
    };
  }, [tournamentId]);

  // Load all tournaments for the previous tournament selector
  React.useEffect(() => {
    let unsubTournaments: (() => void) | null = null;
    const loadTournaments = async () => {
      try {
        const { collection, orderBy, query } =
          await import("firebase/firestore");
        const { db } = await import("@/config/firebase");
        const tournamentsCol = collection(db, "tournaments");
        const q = query(tournamentsCol, orderBy("date", "desc"));
        unsubTournaments = onLiveSnapshot(q, (snap) => {
          const list: Tournament[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              firestoreId: d.id,
              title: data.title || "",
              date:
                data.date && typeof data.date.toDate === "function"
                  ? data.date.toDate()
                  : new Date(data.date || Date.now()),
              description: data.description || "",
              detailsMarkdown: data.detailsMarkdown,
              players: data.players || 0,
              status: data.status,
              prizePool: data.prizePool || 0,
              winnerGroups: data.winnerGroups || [],
              tee: data.tee,
              previousTournamentId: data.previousTournamentId,
            } as Tournament;
          });
          setAllTournaments(list);
        });
      } catch (e) {
        console.error("Failed to load tournaments", e);
      }
    };
    loadTournaments();
    return () => {
      if (unsubTournaments) unsubTournaments();
    };
  }, []);

  const startEdit = (reg: Registration) => setEditingRegId(reg.id);
  const cancelEdit = () => setEditingRegId(null);
  const deleteRegistration = async (regId: string) => {
    if (!tournament || !tournament.firestoreId) return;
    try {
      const { doc, deleteDoc } = await import("firebase/firestore");
      const { db } = await import("@/config/firebase");
      const regRef = doc(
        db,
        "tournaments",
        tournament.firestoreId,
        "registrations",
        regId,
      );
      await deleteDoc(regRef);
      setRegistrations((prev) => prev.filter((r) => r.id !== regId));
      addToast({
        title: "Deleted",
        description: "Registration removed.",
        color: "danger",
      });
    } catch (err) {
      Sentry.captureException(err);
      addToast({
        title: "Error",
        description: "Failed to delete registration.",
        color: "danger",
      });
    }
  };

  const handleSaveEdit = async (
    regId: string,
    ids: string[],
    openSpotsOptIn: boolean,
    goldTees: string[],
  ) => {
    const team = ids.map((id) => {
      const u = allUsers.find((x) => x.id === id);
      return {
        id,
        displayName: u?.displayName || u?.email || id,
        ...(goldTees.includes(id) ? { goldTee: true } : {}),
      };
    });
    try {
      const { doc, updateDoc } = await import("firebase/firestore");
      const { db } = await import("@/config/firebase");
      const regRef = doc(
        db,
        "tournaments",
        tournament!.firestoreId!,
        "registrations",
        regId,
      );
      await updateDoc(regRef, {
        team,
        // Keep in sync with team: the profile's upcoming-registrations
        // collectionGroup query finds teammates via array-contains on memberIds.
        memberIds: team.map((m) => m.id),
        openSpotsOptIn,
      });
      setRegistrations((prev) =>
        prev.map((r) => (r.id === regId ? { ...r, team, openSpotsOptIn } : r)),
      );
      addToast({
        title: "Saved",
        description: "Registration updated.",
        color: "success",
      });
      cancelEdit();
    } catch (err) {
      Sentry.captureException(err);
      addToast({
        title: "Error",
        description: "Failed to save registration.",
        color: "danger",
      });
    }
  };

  const submitNewRegistration = async () => {
    if (!tournament?.firestoreId) return;
    const cleaned = newMembers.filter(Boolean);
    if (!cleaned.length) {
      addToast({
        title: "Select members",
        description: "Choose at least one member.",
        color: "warning",
      });
      return;
    }
    setAdding(true);
    try {
      const minTeamSize = players > 1 ? 2 : 1;
      if (cleaned.length < minTeamSize) {
        addToast({
          title: "Team too small",
          description:
            minTeamSize === 1
              ? "Please add at least one player."
              : "Teams must have at least 2 players for this tournament.",
          color: "danger",
        });
        return;
      }

      const { db } = await import("@/config/firebase");
      const { collection, addDoc, serverTimestamp } =
        await import("firebase/firestore");
      const team = cleaned.map((id) => {
        const u = allUsers.find((x) => x.id === id);
        return { id, displayName: u?.displayName || u?.email || id };
      });
      const colRef = collection(
        db,
        "tournaments",
        tournament.firestoreId,
        "registrations",
      );
      const ownerId = cleaned[0] || "__admin__";
      const docRef = await addDoc(colRef, {
        ownerId,
        team,
        memberIds: team.map((m) => m.id),
        openSpotsOptIn: newOpenSpotsOptIn,
        registeredAt: serverTimestamp(),
      });
      setRegistrations((prev) => [
        ...prev,
        { id: docRef.id, ownerId, team, openSpotsOptIn: newOpenSpotsOptIn },
      ]);
      addToast({
        title: "Added",
        description: "Registration created.",
        color: "success",
      });
      setAddOpen(false);
      setNewMembers([""]); // reset
      setNewOpenSpotsOptIn(false);
    } catch (err) {
      console.error("Failed to add registration", err);
      addToast({
        title: "Error",
        description: "Failed to add registration.",
        color: "danger",
      });
    } finally {
      setAdding(false);
    }
  };

  // Honor a deep link like #editor-section-entries once the editor has mounted.
  React.useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (hash.startsWith(sectionDomId(""))) {
      document.getElementById(hash)?.scrollIntoView?.({ block: "start" });
    }
  }, []);

  const dateLabel = formatTournamentDate(date);
  const subtitle = [
    dateLabel,
    isEditing && tournamentId
      ? `${registrations.length} ${registrations.length === 1 ? "team" : "teams"} registered`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-1 pb-2 pt-1">
        <div>
          <Button
            variant="ghost"
            size="sm"
            onPress={requestCancel}
            className="-ml-2 min-h-11 md:min-h-0 text-muted"
          >
            <Icon icon="lucide:chevron-left" className="w-4 h-4" />
            {isEditing ? tournament?.title || "Tournament" : "Tournaments"}
          </Button>
        </div>
        <h1 className="text-xl font-medium sm:text-2xl">
          {isEditing ? "Edit Tournament" : "New Tournament"}
        </h1>
        {subtitle && <p className="text-sm text-muted">{subtitle}</p>}
      </header>

      <EditorChipBar
        items={navItems}
        active={activeSection}
        className="sticky top-[calc(46px+env(safe-area-inset-top))] z-30 -mx-3 border-b border-border bg-background px-3 sm:-mx-4 sm:px-4 md:hidden"
      />

      <div className="mt-4 md:grid md:grid-cols-[180px_minmax(0,1fr)] md:gap-8 lg:grid-cols-[200px_minmax(0,1fr)]">
        <EditorSidebar
          items={navItems}
          active={activeSection}
          className="hidden md:block sticky top-[62px] self-start"
        />

        <form
          id="tournament-editor-form"
          onSubmit={handleSubmit}
          className="min-w-0 space-y-4"
        >
          <EditorSectionCard id="details" title="Details">
            <div className="space-y-6">
              <BasicInfoSection
                title={title}
                setTitle={setTitle}
                description={description}
                setDescription={setDescription}
                detailsMarkdown={detailsMarkdown}
                setDetailsMarkdown={setDetailsMarkdown}
                date={date}
                setDate={setDate}
                errors={errors}
                onPopoutOpen={() => setDetailsPopoutOpen(true)}
              />
              {!isEditing && (
                <TextField
                  isInvalid={!!errors.urlSlug}
                  value={urlSlug}
                  onChange={(v) => setUrlSlug(v, true)}
                >
                  <Label>URL Slug</Label>
                  <div className="flex items-center gap-0 rounded-md border border-border overflow-hidden focus-within:ring-2 focus-within:ring-primary">
                    <span className="px-3 py-2 text-sm text-muted bg-surface-2 select-none border-r border-border whitespace-nowrap">
                      /tournaments/
                    </span>
                    <Input
                      className="flex-1 min-w-0 border-none focus:outline-none px-3 py-2 text-sm bg-transparent"
                      placeholder="2026-tournament-name"
                      aria-label="URL slug"
                    />
                  </div>
                  {slugChecking && (
                    <p className="text-xs text-muted mt-1">
                      Checking availability…
                    </p>
                  )}
                  {!slugChecking && slugAvailable === true && urlSlug && (
                    <p className="text-xs text-success mt-1">✓ Available</p>
                  )}
                  {!slugChecking && slugAvailable === false && (
                    <p className="text-xs text-danger mt-1">✗ Already taken</p>
                  )}
                  <FieldError>{errors.urlSlug}</FieldError>
                </TextField>
              )}
            </div>
          </EditorSectionCard>

          <EditorSectionCard id="registration" title="Registration">
            <RegistrationWindowSection
              registrationStart={registrationStart}
              setRegistrationStart={setRegistrationStart}
              registrationEnd={registrationEnd}
              setRegistrationEnd={setRegistrationEnd}
              registrationOpeningNotificationEnabled={
                registrationOpeningNotificationEnabled
              }
              setRegistrationOpeningNotificationEnabled={
                setRegistrationOpeningNotificationEnabled
              }
              tournamentDate={date}
              errors={errors}
            />
          </EditorSectionCard>

          <EditorSectionCard id="format" title="Format & Settings">
            <SettingsSection
              players={players}
              setPlayers={setPlayers}
              maxTeams={maxTeams}
              setMaxTeams={setMaxTeams}
              prizePool={prizePool}
              setPrizePool={setPrizePool}
              tee={tee}
              setTee={setTee}
              assignedTeeTimes={assignedTeeTimes}
              setAssignedTeeTimes={setAssignedTeeTimes}
              goldTeesEnabled={goldTeesEnabled}
              setGoldTeesEnabled={setGoldTeesEnabled}
              bracketNotificationsDisabled={bracketNotificationsDisabled}
              setBracketNotificationsDisabled={setBracketNotificationsDisabled}
              previousTournamentId={previousTournamentId}
              setPreviousTournamentId={setPreviousTournamentId}
              allTournaments={allTournaments}
              currentTournamentId={tournament?.firestoreId}
              status={status}
              setStatus={setStatus}
              setCompleted={setCompleted}
              errors={errors}
            />
          </EditorSectionCard>

          {showResults && (
            <EditorSectionCard id="results" title="Results">
              <WinnersSection
                isEditing={isEditing}
                status={status}
                winnerGroups={manualWinnerGroups}
                setWinnerGroups={handleManualWinnerGroupsChange}
                players={players}
                prizePool={prizePool}
                completed={completed}
                bracketRoundPayouts={bracketRoundPayouts}
                setBracketRoundPayouts={setBracketRoundPayouts}
                onRecalculateBracketPayouts={
                  tournamentId ? handleRecalculateBracketPayouts : undefined
                }
                recalculatingBracketPayouts={recalculatingBracketPayouts}
                registrations={registrations}
                automatedBracketWinnerGroupsCount={
                  automatedBracketWinnerGroups.length
                }
                errors={errors}
              />
            </EditorSectionCard>
          )}

          <EditorSectionCard id="weather" title="Weather">
            <WeatherSection
              weather={weather}
              date={date}
              fetchingWeather={fetchingWeather}
              onFetchWeather={handleFetchWeather}
            />
          </EditorSectionCard>

          {isEditing && tournament?.firestoreId && (
            <>
              <EditorSectionCard id="entries" title="Entries" live>
                <RegistrationsSection
                  addOpen={addOpen}
                  setAddOpen={setAddOpen}
                  regsLoading={regsLoading}
                  registrations={registrations}
                  allUsers={allUsers}
                  activeUsers={activeUsers}
                  players={players}
                  editingRegId={editingRegId}
                  onStartEdit={startEdit}
                  onCancelEdit={cancelEdit}
                  onSaveEdit={handleSaveEdit}
                  onDelete={deleteRegistration}
                  newMembers={newMembers}
                  setNewMembers={setNewMembers}
                  newOpenSpotsOptIn={newOpenSpotsOptIn}
                  setNewOpenSpotsOptIn={setNewOpenSpotsOptIn}
                  adding={adding}
                  onSubmitNewRegistration={submitNewRegistration}
                />
              </EditorSectionCard>

              <EditorSectionCard id="bracket" title="Bracket" live>
                <BracketSection
                  publishingBracket={publishingBracket}
                  setPublishingBracket={setPublishingBracket}
                  tournament={tournament}
                  registrations={registrations}
                  allUsers={allUsers}
                />
              </EditorSectionCard>
            </>
          )}
        </form>
      </div>

      {/* Sticky save bar: sits at the bottom of the screen, clear of the home indicator. */}
      <div className="sticky bottom-0 z-30 -mx-3 mt-6 flex items-center gap-3 border-t border-border bg-background px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:-mx-4 sm:px-4">
        <p
          className="mr-auto flex min-w-0 items-center gap-2 text-sm text-muted"
          aria-live="polite"
        >
          {hasUnsavedChanges && (
            <span className="h-2 w-2 shrink-0 rounded-full bg-warning" />
          )}
          {hasUnsavedChanges
            ? `${unsavedCount} unsaved ${unsavedCount === 1 ? "change" : "changes"}`
            : isEditing
              ? "All changes saved"
              : "Not created yet"}
        </p>
        <Button
          variant="tertiary"
          onPress={requestCancel}
          className="hidden md:inline-flex"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          form="tournament-editor-form"
          isDisabled={isSubmitting}
          className="min-h-11 md:min-h-0"
        >
          {!isSubmitting && <Icon icon="lucide:save" />}
          {isEditing ? "Save Changes" : "Create Tournament"}
        </Button>
      </div>

      <DetailsPopoutModal
        isOpen={detailsPopoutOpen}
        onClose={() => setDetailsPopoutOpen(false)}
        value={detailsMarkdown}
        onChange={setDetailsMarkdown}
      />

      <Modal.Backdrop isOpen={discardOpen} onOpenChange={setDiscardOpen}>
        <Modal.Container size="sm">
          <Modal.Dialog>
            <Modal.Header>Discard unsaved changes?</Modal.Header>
            <Modal.Body>
              <p className="text-sm text-muted">
                You have {unsavedCount} unsaved{" "}
                {unsavedCount === 1 ? "change" : "changes"}. If you leave now,
                they will be lost.
              </p>
            </Modal.Body>
            <Modal.Footer>
              <Button variant="tertiary" onPress={() => setDiscardOpen(false)}>
                Keep Editing
              </Button>
              <Button
                variant="danger"
                onPress={() => {
                  setDiscardOpen(false);
                  onCancel();
                }}
              >
                Discard Changes
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </div>
  );
};

export default TournamentEditor;
