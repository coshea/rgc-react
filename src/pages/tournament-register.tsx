import React from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
  Alert,
  Card,
  Button,
  Separator,
  Checkbox,
  Label,
  Modal,
} from "@heroui/react";
import { usePageTracking } from "@/hooks/usePageTracking";
import { addToast } from "@/providers/toast";
import { Tournament } from "@/types/tournament";
import { isRegistrationOpen } from "@/utils/tournamentStatus";
import type { User } from "@/api/users";
// Firestore access now centralized in '@/api/tournaments'. We dynamically import for
// potential bundle splitting since registration flow is a narrower usage path.
import { useMemberAccess } from "@/hooks/useMemberAccess";
import { useUsers } from "@/hooks/useUsers";
import { useAuth } from "@/providers/AuthProvider";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import RegistrationEditor from "@/components/registration-editor";
// Static import for registrations list to ensure test mocks attach
import { fetchAllRegistrations, upsertRegistration } from "@/api/tournaments";
import { Icon } from "@iconify/react";
import { saveUserProfile } from "@/api/users";
import { AnalyticsEvent, trackEvent } from "@/utils/analytics";

const TournamentRegister: React.FC = () => {
  const { firestoreId } = useParams<{ firestoreId: string }>();
  const navigate = useNavigate();

  const [tournament, setTournament] = React.useState<Tournament | null>(null);
  const [loading, setLoading] = React.useState(true);
  const { users, isLoading: usersLoading } = useUsers();
  const { canViewMembers, loading: loadingAccess } = useMemberAccess();

  // registration-related state must be declared before effects that use them
  const [teammates, setTeammates] = React.useState<string[]>([""]);
  const [submitting, setSubmitting] = React.useState(false);
  // Offline, Firestore would queue the write and the button would spin until
  // reception returns, without checking the field is still open.
  const online = useOnlineStatus();
  const [goldTees, setGoldTees] = React.useState<string[]>([]);
  const { user } = useAuth();
  const [hasEditedExistingTeam, setHasEditedExistingTeam] =
    React.useState(false);
  const [registrationId, setRegistrationId] = React.useState<string | null>(
    null,
  );
  const [deleting, setDeleting] = React.useState(false);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  // Duplicate conflict confirmation modal state
  const [conflictModalOpen, setConflictModalOpen] = React.useState(false);
  const [conflicts, setConflicts] = React.useState<
    {
      playerId: string;
      playerName: string;
      teamRegistrationId: string;
      teamMembers: string[];
    }[]
  >([]);
  // Track if user has acknowledged conflicts to allow proceeding without re-check modal during this submission attempt
  const [conflictsAcknowledged, setConflictsAcknowledged] =
    React.useState(false);
  // Store prepared members for submission when conflicts need user confirmation
  const pendingMembersRef = React.useRef<{
    members: { id: string; displayName: string }[];
    ownerId: string;
    openSpotsOptIn: boolean;
  } | null>(null);

  // Explicit opt-in: only advertise open spots when the user chooses to.
  const [openSpotsOptIn, setOpenSpotsOptIn] = React.useState(false);
  const [goldDefaultPromptOpen, setGoldDefaultPromptOpen] =
    React.useState(false);
  const [savingGoldDefault, setSavingGoldDefault] = React.useState(false);
  const [hasAskedGoldDefault, setHasAskedGoldDefault] = React.useState(false);

  const finalizeRegistration = React.useCallback(
    async (
      members: { id: string; displayName: string }[],
      ownerId: string,
      nextOpenSpotsOptIn: boolean,
    ) => {
      if (!tournament?.firestoreId) return;
      setSubmitting(true);
      try {
        await upsertRegistration(tournament.firestoreId, registrationId, {
          team: members,
          ownerId,
          openSpotsOptIn: nextOpenSpotsOptIn,
        });
        trackEvent(
          registrationId
            ? AnalyticsEvent.TOURNAMENT_REGISTRATION_UPDATE
            : AnalyticsEvent.TOURNAMENT_REGISTER,
          {
            tournament_id: tournament.firestoreId,
            tournament_name: tournament.title,
            team_size: members.length,
            open_spots_opt_in: nextOpenSpotsOptIn,
          },
        );
        addToast({
          title: "Registered",
          description: "Your team has been registered.",
          color: "success",
        });
        pendingMembersRef.current = null;
        setConflictsAcknowledged(false);
        navigate(`/tournaments/${tournament.firestoreId}`, { replace: true });
      } catch (err) {
        console.error("Failed to register:", err);
        addToast({
          title: "Error",
          description: "Failed to register team.",
          color: "danger",
        });
      } finally {
        setSubmitting(false);
      }
    },
    [navigate, registrationId, tournament?.firestoreId],
  );
  // store registrations for conflict detection
  const [registrations, setRegistrations] = React.useState<any[]>([]);

  const memberRegistration = React.useMemo(() => {
    if (!user?.uid) return null;
    return registrations.find((reg) => {
      if (!Array.isArray(reg.team)) return false;
      return reg.team.some((m: { id?: string }) => m?.id === user.uid);
    });
  }, [registrations, user?.uid]);

  const ownerRegistration = React.useMemo(() => {
    if (!user?.uid) return null;
    return registrations.find((reg) => reg?.ownerId === user.uid) ?? null;
  }, [registrations, user?.uid]);

  const currentUserRegistration = ownerRegistration ?? memberRegistration;

  const isTeamMemberNonLeader = Boolean(
    !ownerRegistration &&
    memberRegistration?.ownerId &&
    memberRegistration.ownerId !== user?.uid,
  );

  const memberTeam = React.useMemo(
    () =>
      Array.isArray(currentUserRegistration?.team)
        ? currentUserRegistration.team
        : [],
    [currentUserRegistration?.team],
  );

  const ownerTeam = React.useMemo(
    () =>
      Array.isArray(ownerRegistration?.team) ? ownerRegistration.team : [],
    [ownerRegistration?.team],
  );

  const savedOwnerTeamIds = React.useMemo<string[]>(() => {
    const maybeMemberIds = (ownerRegistration as Record<string, unknown> | null)
      ?.memberIds;
    if (Array.isArray(maybeMemberIds)) {
      const memberIds = maybeMemberIds
        .map((id) => (typeof id === "string" ? id : ""))
        .filter(Boolean);
      if (memberIds.length > 0) {
        return memberIds;
      }
    }

    return ownerTeam
      .map((member: unknown) => {
        if (typeof member !== "object" || member === null) return "";
        const record = member as Record<string, unknown>;
        return typeof record.id === "string" ? record.id : "";
      })
      .filter(Boolean);
  }, [ownerRegistration, ownerTeam]);

  const restoredTeamUsers = React.useMemo<User[]>(() => {
    const byId = new Map<string, User>();

    ownerTeam.forEach((member: unknown) => {
      if (typeof member !== "object" || member === null) return;
      const record = member as Record<string, unknown>;
      const id = typeof record.id === "string" ? record.id : "";
      if (!id) return;
      const displayName =
        typeof record.displayName === "string" ? record.displayName : undefined;
      byId.set(id, { id, displayName });
    });

    savedOwnerTeamIds.forEach((id: string) => {
      if (byId.has(id)) return;
      const existingUser = users.find((userEntry) => userEntry.id === id);
      byId.set(id, existingUser ?? { id });
    });

    return Array.from(byId.values());
  }, [ownerTeam, savedOwnerTeamIds, users]);

  const editorTeammates: string[] =
    registrationId && !hasEditedExistingTeam && savedOwnerTeamIds.length > 0
      ? savedOwnerTeamIds
      : teammates;

  // Tournament registration is open to all authenticated users.
  // Seed the options list with the saved team so restored members can render
  // even when the users directory arrives later or is temporarily incomplete.
  const selectableUsers = React.useMemo(() => {
    if (restoredTeamUsers.length === 0) return users;
    const byId = new Map<string, User>();
    users.forEach((existing) => byId.set(existing.id, existing));
    restoredTeamUsers.forEach((existing) => {
      if (!byId.has(existing.id)) {
        byId.set(existing.id, existing);
      }
    });
    return Array.from(byId.values());
  }, [restoredTeamUsers, users]);

  const usersById = React.useMemo(() => {
    const byId = new Map<string, User>();
    selectableUsers.forEach((entry) => {
      byId.set(entry.id, entry);
    });
    return byId;
  }, [selectableUsers]);

  const leaderName = currentUserRegistration?.ownerId
    ? memberTeam.find(
        (m: { id?: string; displayName?: string }) =>
          m?.id === currentUserRegistration.ownerId,
      )?.displayName || "team leader"
    : "team leader";

  usePageTracking(tournament?.title || "Tournament Registration", loading);

  React.useEffect(() => {
    const fetchTournament = async () => {
      if (!firestoreId) {
        addToast({
          title: "Error",
          description: "Missing tournament id",
          color: "danger",
        });
        setLoading(false);
        return;
      }

      try {
        const api = await import("@/api/tournaments");
        const data = await api.fetchTournament(firestoreId);
        if (!data) {
          addToast({
            title: "Not found",
            description: "Tournament not found",
            color: "danger",
          });
          setLoading(false);
          return;
        }
        setTournament(data as Tournament);
      } catch (error) {
        console.error("Error loading tournament:", error);
        addToast({
          title: "Error",
          description: "Failed to load tournament",
          color: "danger",
        });
      } finally {
        setLoading(false);
      }
    };

    fetchTournament();
  }, [firestoreId]);

  // Load all registrations for duplicate detection (static import so mocks work in tests)
  React.useEffect(() => {
    let cancelled = false;
    if (!firestoreId) return;
    (async () => {
      try {
        const all = await fetchAllRegistrations(firestoreId);
        if (!cancelled) setRegistrations(all);
      } catch (e) {
        console.warn("Failed to load registrations for conflict detection", e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [firestoreId]);

  // Redirect unauthenticated users to login when they land on the register page
  React.useEffect(() => {
    // If we've loaded the tournament and the auth state is known and there is no user, redirect
    // We only redirect when loading is finished to avoid flicker.
    if (!loading && !user) {
      const fromPath = firestoreId
        ? `/tournaments/${firestoreId}/register`
        : "/tournaments";
      navigate("/login", {
        state: {
          from: fromPath,
          message: "You must be logged in to register for a tournament",
        },
        replace: true,
      });
    }
  }, [loading, user, navigate, firestoreId]);

  // Restore existing registration state from the already-loaded registrations list.
  // memberRegistration is derived from fetchAllRegistrations (loaded for conflict detection),
  // so no separate Firestore query is needed. This also eliminates the race condition between
  // the two independent queries that caused teammates to not be pre-populated.
  React.useEffect(() => {
    // Only pre-populate for the current user as team leader; non-leaders are handled separately
    if (!ownerRegistration || ownerRegistration.ownerId !== user?.uid) return;
    // Only initialize once — don't overwrite the user's edits after initial load
    if (registrationId) return;

    setRegistrationId(ownerRegistration.id as string);
    setHasEditedExistingTeam(false);

    const maybeOptIn = (ownerRegistration as Record<string, unknown>)
      .openSpotsOptIn;
    setOpenSpotsOptIn(maybeOptIn === true);

    if (savedOwnerTeamIds.length > 0) {
      setTeammates(savedOwnerTeamIds);
      // Restore gold tee selections
      const maybeTeam = (ownerRegistration as Record<string, unknown>).team;
      const teamMembers = Array.isArray(maybeTeam) ? maybeTeam : [];
      const goldTeeIds = teamMembers
        .filter(
          (m: unknown) =>
            typeof m === "object" &&
            m !== null &&
            (m as Record<string, unknown>).goldTee === true,
        )
        .map((m: unknown) => (m as Record<string, unknown>).id as string)
        .filter(Boolean);
      setGoldTees(goldTeeIds);
    }
  }, [ownerRegistration, registrationId, savedOwnerTeamIds, user?.uid]);

  const handleTeammatesChange = React.useCallback(
    (nextIds: string[]) => {
      if (registrationId) {
        setHasEditedExistingTeam(true);
      }
      setTeammates(nextIds);
      pendingMembersRef.current = null;
      setConflictsAcknowledged(false);

      if (!tournament?.goldTeesEnabled) {
        return;
      }

      const previousSelected = new Set(editorTeammates.filter(Boolean));
      const nextSelected = nextIds.filter(Boolean);

      setGoldTees((prev) => {
        const nextGold = new Set(
          prev.filter((id) => nextSelected.includes(id)),
        );

        nextSelected.forEach((id) => {
          const addedNow = !previousSelected.has(id);
          if (addedNow && usersById.get(id)?.defaultGoldTee === true) {
            nextGold.add(id);
          }
        });

        return Array.from(nextGold);
      });
    },
    [registrationId, tournament?.goldTeesEnabled, editorTeammates, usersById],
  );

  const handleGoldTeesChange = React.useCallback(
    (ids: string[]) => {
      setGoldTees(ids);

      if (!tournament?.goldTeesEnabled || !user?.uid) return;

      const currentUserInSelection = ids.includes(user.uid);
      if (!currentUserInSelection) return;

      const userEntry = usersById.get(user.uid);
      const hasExistingPreference =
        userEntry?.defaultGoldTee === true ||
        userEntry?.defaultGoldTee === false;

      if (!hasExistingPreference && !hasAskedGoldDefault) {
        setHasAskedGoldDefault(true);
        setGoldDefaultPromptOpen(true);
      }
    },
    [tournament?.goldTeesEnabled, user?.uid, usersById, hasAskedGoldDefault],
  );

  const saveCurrentUserGoldDefault = React.useCallback(
    async (nextValue: boolean) => {
      if (!user?.uid) return;
      setSavingGoldDefault(true);
      try {
        await saveUserProfile(user.uid, { defaultGoldTee: nextValue });
      } catch (error) {
        console.error("Failed to save default gold tee preference", error);
        addToast({
          title: "Preference not saved",
          description:
            "You can update your Gold Tees default later in your profile.",
          color: "warning",
        });
      } finally {
        setSavingGoldDefault(false);
        setGoldDefaultPromptOpen(false);
      }
    },
    [user?.uid],
  );

  const maxTeamSize = tournament?.players ?? 1;
  const minTeamSize = maxTeamSize <= 1 ? 1 : 2;

  // Ensure we render at least the minimum number of slots for this tournament.
  // This keeps the UI aligned with the min team size requirement (e.g., show 2 slots for team events).
  React.useEffect(() => {
    if (!tournament) return;
    setTeammates((prev) => {
      const next = Array.isArray(prev) ? [...prev] : [""];
      while (next.length < minTeamSize) next.push("");
      return next;
    });
    // We intentionally key this to tournament/minTeamSize changes only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tournament?.firestoreId, minTeamSize]);

  const selectedCount = editorTeammates.filter(
    (t: string) => t && t.trim().length > 0,
  ).length;
  const effectiveSelectedCount =
    selectedCount > 0
      ? selectedCount
      : user?.uid && users.some((m) => m.id === user.uid)
        ? 1
        : 0;
  const hasMinTeamSize = effectiveSelectedCount >= minTeamSize;

  const openSlotsCount = Math.max(maxTeamSize - effectiveSelectedCount, 0);

  // Sanitize teammate IDs if users list changes (remove ids not present anymore).
  // Do not clear restored registration ids while the users list is still empty or still loading.
  React.useEffect(() => {
    if (registrationId) return;
    if (!users || users.length === 0 || usersLoading) return;
    const valid = new Set(selectableUsers.map((u) => u.id));
    let changed = false;
    const cleaned = teammates.map((id) =>
      id && valid.has(id) ? id : id === "" ? "" : "",
    );
    // If a non-empty id was removed due to being invalid, mark changed
    if (cleaned.some((id, i) => id !== teammates[i])) changed = true;
    // Ensure at least one slot
    if (cleaned.length === 0) cleaned.push("");
    if (changed) setTeammates(cleaned);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registrationId, users, usersLoading]);

  if (loading) return <div>Loading...</div>;

  if (!tournament) {
    return <div>Unable to find tournament.</div>;
  }

  // teammates state now stores user IDs directly; RegistrationEditor provides add/remove

  const handleSubmit = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!tournament || !tournament.firestoreId) {
      addToast({
        title: "Error",
        description: "Invalid tournament",
        color: "danger",
      });
      return;
    }

    if (!online) {
      addToast({
        title: "You're offline",
        description:
          "Registering needs a connection. Try again when you have signal.",
        color: "warning",
      });
      return;
    }

    if (!isRegistrationOpen(tournament)) {
      addToast({
        title: "Closed",
        description: "Registration for this tournament is closed.",
        color: "danger",
      });
      return;
    }

    if (!user || !user.uid) {
      addToast({
        title: "Sign in",
        description: "You must be signed in to register.",
        color: "danger",
      });
      return;
    }

    if (isTeamMemberNonLeader) {
      addToast({
        title: "Already registered",
        description:
          "You're already registered on a team. Please contact your team leader to make changes.",
        color: "warning",
      });
      return;
    }

    // validate teammates - ensure no empty selections
    let selectedIds = editorTeammates.filter(
      (t: string) => t && t.trim().length > 0,
    );
    // Fallback: if nothing selected yet but the current user is in our users list,
    // auto-include them as team leader to avoid a race with the auto-select effect.
    if (
      selectedIds.length === 0 &&
      user?.uid &&
      users.some((m) => m.id === user.uid)
    ) {
      selectedIds = [user.uid];
    }
    if (selectedIds.length < minTeamSize) {
      addToast({
        title: "Error",
        description:
          minTeamSize === 1
            ? "Please select at least one player."
            : "Teams must have at least 2 players for this tournament.",
        color: "danger",
      });
      return;
    }

    if (user.uid && !selectedIds.includes(user.uid)) {
      addToast({
        title: "Team leader required",
        description: "You must be included on your own team to register.",
        color: "danger",
      });
      return;
    }

    // map ids to display names (never surface raw id in UI; raw id only persisted behind the scenes)
    const members = selectedIds.map((id: string) => {
      const u = selectableUsers.find((x) => x.id === id);
      return {
        id,
        displayName: u?.displayName || u?.email || id,
        ...(goldTees.includes(id) ? { goldTee: true } : {}),
      };
    });

    // avoid duplicates
    const idsSet = new Set(members.map((m: { id: string }) => m.id));
    if (idsSet.size !== members.length) {
      addToast({
        title: "Error",
        description: "Duplicate users in team. Please select unique teammates.",
        color: "danger",
      });
      return;
    }

    // Conflict detection: check if any selectedIds already appear in another team (exclude current registration if updating)
    const lowerSelected = new Set(selectedIds);
    const foundConflicts: {
      playerId: string;
      playerName: string;
      teamRegistrationId: string;
      teamMembers: string[];
    }[] = [];
    registrations.forEach((reg) => {
      if (registrationId && reg.id === registrationId) return; // ignore own existing reg while updating
      if (Array.isArray(reg.team)) {
        const regMemberIds = reg.team.map((m: any) => m.id);
        regMemberIds.forEach((pid: string) => {
          if (lowerSelected.has(pid)) {
            const pUser = selectableUsers.find((u) => u.id === pid);
            foundConflicts.push({
              playerId: pid,
              playerName: pUser?.displayName || pUser?.email || pid,
              teamRegistrationId: reg.id,
              teamMembers: regMemberIds,
            });
          }
        });
      }
    });

    if (foundConflicts.length > 0 && !conflictsAcknowledged) {
      pendingMembersRef.current = {
        members,
        ownerId: user.uid,
        openSpotsOptIn,
      };
      setConflicts(foundConflicts);
      setConflictModalOpen(true);
      return; // wait for user confirmation
    }

    // Clear any stale pending members if conflicts are resolved
    if (foundConflicts.length === 0) {
      pendingMembersRef.current = null;
      setConflictsAcknowledged(false);
    }

    // Use stored members if we are completing after a conflict acknowledgement
    const finalMembers = pendingMembersRef.current?.members || members;
    const ownerId = user.uid;
    const finalOpenSpotsOptIn =
      pendingMembersRef.current?.openSpotsOptIn ?? openSpotsOptIn;

    await finalizeRegistration(finalMembers, ownerId, finalOpenSpotsOptIn);
  };

  const handleConfirmCancel = async () => {
    if (!registrationId || !tournament?.firestoreId) return;
    if (!isRegistrationOpen(tournament)) {
      setConfirmOpen(false);
      addToast({
        title: "Closed",
        description:
          "Registration has closed. Contact the club to cancel your registration.",
        color: "danger",
      });
      return;
    }
    setDeleting(true);
    try {
      const api = await import("@/api/tournaments");
      await api.deleteRegistration(tournament.firestoreId, registrationId);
      trackEvent(AnalyticsEvent.TOURNAMENT_WITHDRAW, {
        tournament_id: tournament.firestoreId,
        tournament_name: tournament.title,
      });
      addToast({
        title: "Cancelled",
        description: "Your registration has been removed.",
        color: "danger",
      });
      setRegistrationId(null);
      setHasEditedExistingTeam(false);
      setTeammates([""]);
      setOpenSpotsOptIn(false);
      setGoldTees([]);
      setConfirmOpen(false);
      // Navigate back to the tournament details page after successful cancellation
      navigate(`/tournaments/${tournament.firestoreId}`, { replace: true });
    } catch (err) {
      console.error("Failed to delete registration", err);
      addToast({
        title: "Error",
        description: "Failed to cancel registration.",
        color: "danger",
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto">
      <Card>
        <Card.Content className="p-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-xl font-medium">
                Register for {tournament.title}
              </h2>
              <p className="text-sm text-muted">
                Maximum players: {maxTeamSize}
              </p>
              {minTeamSize > 1 ? (
                <p className="text-sm text-muted">
                  Minimum players: {minTeamSize}
                </p>
              ) : null}
              {registrationId ? (
                <p className="text-sm text-muted mt-2">
                  You're already registered — update your team below.
                </p>
              ) : null}
            </div>
          </div>

          <Separator className="my-4" />

          <form onSubmit={handleSubmit} className="space-y-4">
            {isTeamMemberNonLeader ? (
              <div className="space-y-3">
                <Alert>
                  You&apos;re already registered with a team led by {leaderName}
                  . You can&apos;t create a new team. Contact your team leader
                  to make changes.
                </Alert>
                <div className="rounded-md border bg-surface/50 p-4">
                  <div className="text-sm text-foreground">Your team</div>
                  <ul className="mt-2 space-y-1 text-sm">
                    {memberTeam.map(
                      (member: { id?: string; displayName?: string }) => (
                        <li key={member.id ?? member.displayName}>
                          {member.displayName || member.id}
                          {member.id === memberRegistration?.ownerId
                            ? " (Leader)"
                            : ""}
                        </li>
                      ),
                    )}
                  </ul>
                </div>
              </div>
            ) : (
              <>
                {tournament.goldTeesEnabled && (
                  <Alert>
                    <span className="text-sm">
                      <strong>Gold tees</strong> are available for senior
                      players. To opt a player in, click the{" "}
                      <strong className="inline-flex items-center gap-0.5 text-warning">
                        <Icon icon="lucide:flag" className="text-sm" />
                        Gold
                      </strong>{" "}
                      button next to their name below.
                    </span>
                  </Alert>
                )}

                {maxTeamSize > 1 && !loadingAccess && !canViewMembers ? (
                  <Alert status="warning">
                    <Alert.Indicator />
                    <Alert.Content>
                      <Alert.Title>
                        You can&apos;t choose teammates yet
                      </Alert.Title>
                      <Alert.Description>
                        The member list opens once your first dues payment is
                        recorded. Until then, a paid member can register the
                        team and add you.
                      </Alert.Description>
                    </Alert.Content>
                  </Alert>
                ) : null}

                <RegistrationEditor
                  value={editorTeammates}
                  onChange={handleTeammatesChange}
                  users={selectableUsers}
                  selectedUsers={restoredTeamUsers}
                  maxSize={maxTeamSize}
                  labels={{ leader: "Team Leader / You" }}
                  disabled={!user?.uid}
                  goldTees={goldTees}
                  onGoldTeesChange={
                    tournament.goldTeesEnabled
                      ? handleGoldTeesChange
                      : undefined
                  }
                  preserveUnknownIds={Boolean(registrationId)}
                />

                {maxTeamSize > 1 && openSlotsCount > 0 && hasMinTeamSize ? (
                  <div
                    className={`w-full rounded-lg border p-3 transition-colors ${
                      openSpotsOptIn
                        ? "border-warning/60 bg-warning/5"
                        : "bg-surface-secondary/60 hover:bg-surface-secondary"
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <Checkbox
                        id="register-open-spots"
                        isSelected={openSpotsOptIn}
                        onChange={setOpenSpotsOptIn}
                        aria-label="Let others contact me to fill open spots"
                        className="mt-0.5 shrink-0"
                      >
                        <Checkbox.Content>
                          <Checkbox.Control>
                            <Checkbox.Indicator />
                          </Checkbox.Control>
                        </Checkbox.Content>
                      </Checkbox>
                      <div
                        className={`mt-0.5 shrink-0 rounded-full p-1.5 transition-colors ${
                          openSpotsOptIn
                            ? "bg-warning/15 text-warning"
                            : "bg-default/60 text-muted"
                        }`}
                      >
                        <Icon icon="lucide:user-plus" className="w-4 h-4" />
                      </div>
                      <Label
                        htmlFor="register-open-spots"
                        className="flex-1 min-w-0 cursor-pointer"
                      >
                        <div className="text-sm font-medium">
                          Open to new players
                        </div>
                        <div className="text-xs text-muted mt-0.5">
                          Let others know your team has open spots and contact
                          you to join.
                        </div>
                      </Label>
                    </div>
                  </div>
                ) : maxTeamSize === 2 && hasMinTeamSize ? (
                  <div
                    className={`w-full rounded-lg border p-3 transition-colors ${
                      openSpotsOptIn
                        ? "border-warning/60 bg-warning/5"
                        : "bg-surface-secondary/60 hover:bg-surface-secondary"
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <Checkbox
                        id="register-partner-team"
                        isSelected={openSpotsOptIn}
                        onChange={setOpenSpotsOptIn}
                        aria-label="Looking for a partner team to join our foursome"
                        className="mt-0.5 shrink-0"
                      >
                        <Checkbox.Content>
                          <Checkbox.Control>
                            <Checkbox.Indicator />
                          </Checkbox.Control>
                        </Checkbox.Content>
                      </Checkbox>
                      <div
                        className={`mt-0.5 shrink-0 rounded-full p-1.5 transition-colors ${
                          openSpotsOptIn
                            ? "bg-warning/15 text-warning"
                            : "bg-default/60 text-muted"
                        }`}
                      >
                        <Icon icon="lucide:users" className="w-4 h-4" />
                      </div>
                      <Label
                        htmlFor="register-partner-team"
                        className="flex-1 min-w-0 cursor-pointer"
                      >
                        <div className="text-sm font-medium">
                          Looking for a partner team
                        </div>
                        <div className="text-xs text-muted mt-0.5">
                          Advertise that your pair is looking for another team
                          to form a foursome.
                        </div>
                      </Label>
                    </div>
                  </div>
                ) : null}

                {minTeamSize > 1 && !hasMinTeamSize ? (
                  <div className="text-sm text-danger">
                    Add at least one teammate to register.
                  </div>
                ) : null}
              </>
            )}

            {!online ? (
              <div className="text-sm text-warning" role="status">
                You&apos;re offline. Registering or changing a registration
                needs a connection.
              </div>
            ) : null}

            {/* no free-text inputs: teammates are selected by user id via Select */}

            <div className="flex flex-col sm:flex-row justify-between items-center gap-2 pt-2">
              {/* Left: cancel registration (owner only). Full width on mobile */}
              <div className="w-full sm:w-auto">
                {registrationId ? (
                  <div className="w-full sm:w-auto">
                    <Button
                      className="w-full sm:w-auto"
                      variant="danger"
                      onPress={() => setConfirmOpen(true)}
                      isDisabled={deleting || !online}
                    >
                      <Icon
                        icon={deleting ? "lucide:loader" : "lucide:x-circle"}
                        className={deleting ? "animate-spin" : ""}
                      />
                      {deleting ? "Cancelling..." : "Cancel registration"}
                    </Button>
                  </div>
                ) : null}
              </div>

              {/* Right: navigation and submit. Stack on mobile, row on sm+ */}
              <div className="flex w-full sm:w-auto flex-col sm:flex-row items-center gap-2">
                <div className="w-full sm:w-auto">
                  <Button
                    className="w-full"
                    variant="tertiary"
                    onPress={() => navigate(-1)}
                  >
                    Cancel
                  </Button>
                </div>

                {!isTeamMemberNonLeader ? (
                  <div className="w-full sm:w-auto">
                    <Button
                      className="w-full"
                      variant="primary"
                      type="submit"
                      isDisabled={
                        submitting ||
                        !online ||
                        !user?.uid ||
                        (minTeamSize > 1 && !hasMinTeamSize)
                      }
                    >
                      {submitting
                        ? registrationId
                          ? "Updating..."
                          : "Registering..."
                        : registrationId
                          ? "Update registration"
                          : "Register"}
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>

            {/* Confirmation modal for cancelling registration */}
            <Modal.Backdrop
              isOpen={confirmOpen}
              onOpenChange={(open) => setConfirmOpen(open)}
            >
              <Modal.Container size="md">
                <Modal.Dialog aria-label="Cancel registration confirmation">
                  <>
                    <Modal.Header>Cancel registration</Modal.Header>
                    <Modal.Body>
                      <p className="text-sm text-muted">
                        Are you sure you want to cancel your registration? This
                        cannot be undone.
                      </p>
                    </Modal.Body>
                    <Modal.Footer>
                      <Button
                        variant="ghost"
                        onPress={() => setConfirmOpen(false)}
                      >
                        Close
                      </Button>
                      <Button
                        variant="danger"
                        onPress={handleConfirmCancel}
                        isDisabled={deleting}
                      >
                        {deleting ? "Cancelling..." : "Yes, cancel"}
                      </Button>
                    </Modal.Footer>
                  </>
                </Modal.Dialog>
              </Modal.Container>
            </Modal.Backdrop>
          </form>
          {/* Duplicate conflict confirmation modal */}
          <Modal.Backdrop
            isOpen={conflictModalOpen && conflicts.length > 0}
            onOpenChange={(open) => {
              setConflictModalOpen(open);
              if (!open) setConflicts([]);
            }}
          >
            <Modal.Container size="lg">
              <Modal.Dialog
                aria-label="Player already registered"
                data-testid="conflict-modal"
              >
                <>
                  <Modal.Header>Player Already Registered</Modal.Header>
                  <Modal.Body>
                    <p className="text-sm text-muted">
                      One or more selected teammates already appear on another
                      registered team.
                    </p>
                    <div className="space-y-4 max-h-72 overflow-auto px-3">
                      {conflicts.map((c, idx) => {
                        const resolveName = (id: string) => {
                          const u = selectableUsers.find((fm) => fm.id === id);
                          return (
                            u?.displayName ||
                            u?.email ||
                            (id === c.playerId
                              ? c.playerName
                              : "Unknown Player")
                          );
                        };
                        const teamMemberIds = Array.from(
                          new Set(c.teamMembers),
                        );
                        const conflictPlayerResolved = resolveName(c.playerId);
                        return (
                          <Alert
                            key={c.playerId + idx}
                            className="my-3"
                            status="warning"
                            data-testid="conflict-team-card"
                          >
                            <Alert.Indicator>
                              <div className="flex -space-x-2">
                                {teamMemberIds.map((mid) => {
                                  const memberUser = selectableUsers.find(
                                    (u) => u.id === mid,
                                  );
                                  const label = resolveName(mid);
                                  return (
                                    <div
                                      key={mid}
                                      className="w-8 h-8 rounded-full border flex items-center justify-center bg-default/60 text-[10px] font-medium"
                                      aria-label={label}
                                    >
                                      {memberUser?.displayName
                                        ? memberUser.displayName
                                            .split(/\s+/)
                                            .map((p) => p[0])
                                            .join("")
                                            .slice(0, 2)
                                        : label
                                            .split(/\s+/)
                                            .map((p) => p[0])
                                            .join("")
                                            .slice(0, 2)}
                                    </div>
                                  );
                                })}
                              </div>
                            </Alert.Indicator>
                            <Alert.Content>
                              <Alert.Title>
                                {conflictPlayerResolved} is already on this
                                team:
                              </Alert.Title>
                              <Alert.Description
                                className="space-y-0.5 mt-0.5"
                                data-testid="conflict-team-names"
                              >
                                {teamMemberIds.map((id) => (
                                  <div key={id}>{resolveName(id)}</div>
                                ))}
                              </Alert.Description>
                            </Alert.Content>
                          </Alert>
                        );
                      })}
                    </div>
                    <p className="text-sm text-warning-600 dark:text-warning">
                      Continuing will register a team containing a player
                      already on another team.
                    </p>
                  </Modal.Body>
                  <Modal.Footer>
                    <Button
                      variant="ghost"
                      onPress={() => {
                        setConflictModalOpen(false);
                        setConflicts([]);
                      }}
                    >
                      Go Back
                    </Button>
                    <Button
                      onPress={() => {
                        setConflictModalOpen(false);
                        setConflicts([]);
                        setConflictsAcknowledged(true);
                        const pending = pendingMembersRef.current;
                        if (pending) {
                          queueMicrotask(() =>
                            finalizeRegistration(
                              pending.members,
                              pending.ownerId,
                              pending.openSpotsOptIn,
                            ),
                          );
                        }
                      }}
                    >
                      Continue Anyway
                    </Button>
                  </Modal.Footer>
                </>
              </Modal.Dialog>
            </Modal.Container>
          </Modal.Backdrop>

          <Modal.Backdrop
            isOpen={goldDefaultPromptOpen}
            onOpenChange={(open) => {
              if (!savingGoldDefault) {
                setGoldDefaultPromptOpen(open);
              }
            }}
          >
            <Modal.Container size="md">
              <Modal.Dialog aria-label="Set default gold tees preference">
                <>
                  <Modal.Header>Save Gold Tees as your default?</Modal.Header>
                  <Modal.Body>
                    <p className="text-sm text-muted">
                      You selected yourself to play from the gold tees. Would
                      you like this to be your default whenever you register for
                      a tournament or are added to a team?
                    </p>
                    <p className="text-xs text-muted mt-2">
                      You can change this anytime on your profile page.
                    </p>
                  </Modal.Body>
                  <Modal.Footer>
                    <Button
                      variant="outline"
                      isDisabled={savingGoldDefault}
                      onPress={() => {
                        queueMicrotask(() => {
                          void saveCurrentUserGoldDefault(false);
                        });
                      }}
                    >
                      No, don't ask again
                    </Button>
                    <Button
                      variant="primary"
                      isDisabled={savingGoldDefault}
                      onPress={() => {
                        queueMicrotask(() => {
                          void saveCurrentUserGoldDefault(true);
                        });
                      }}
                    >
                      Yes, save as default
                    </Button>
                  </Modal.Footer>
                </>
              </Modal.Dialog>
            </Modal.Container>
          </Modal.Backdrop>
        </Card.Content>
      </Card>
    </div>
  );
};

export default TournamentRegister;
