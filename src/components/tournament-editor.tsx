import React from "react";
import { Button } from "@heroui/react";
import { Icon } from "@iconify/react";
import * as Sentry from "@sentry/react";
import { addToast } from "@/providers/toast";
import type { Tournament } from "@/types/tournament";
import { auth } from "@/config/firebase";

import { BasicInfoSection } from "@/components/tournament-editor/BasicInfoSection";
import { RegistrationWindowSection } from "@/components/tournament-editor/RegistrationWindowSection";
import { SettingsSection } from "@/components/tournament-editor/SettingsSection";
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
import { DiscardChangesModal } from "@/components/tournament-editor/DiscardChangesModal";
import { EditorSaveBar } from "@/components/tournament-editor/EditorSaveBar";
import { UrlSlugField } from "@/components/tournament-editor/UrlSlugField";
import { formatTournamentDate } from "@/components/tournament-editor/formUtils";
import { saveTournament } from "@/components/tournament-editor/saveTournament";
import { useAllTournaments } from "@/components/tournament-editor/useAllTournaments";
import { useEditorRegistrations } from "@/components/tournament-editor/useEditorRegistrations";
import { useFetchWeather } from "@/components/tournament-editor/useFetchWeather";
import { useRecalculateBracketPayouts } from "@/components/tournament-editor/useRecalculateBracketPayouts";
import { useTournamentForm } from "@/components/tournament-editor/useTournamentForm";
import { useUrlSlug } from "@/components/tournament-editor/useUrlSlug";
import {
  sectionHasError,
  validateTournament,
  type EditorErrors,
} from "@/components/tournament-editor/validation";

const FORM_ID = "tournament-editor-form";

interface TournamentEditorProps {
  tournament?: Tournament | null;
  // When creating, optional initial values to prepopulate the form
  initialValues?: Partial<Tournament>;
  onSave: (tournament: Tournament) => void;
  onCancel: () => void;
}

export const TournamentEditor: React.FC<TournamentEditorProps> = ({
  tournament,
  initialValues,
  onSave,
  onCancel,
}) => {
  const isEditing = !!tournament;
  const tournamentId = tournament?.firestoreId ?? null;

  const form = useTournamentForm(tournament, initialValues);
  const { values, unsavedCount } = form;
  const hasUnsavedChanges = unsavedCount > 0;

  const [errors, setErrors] = React.useState<EditorErrors>({});
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [detailsPopoutOpen, setDetailsPopoutOpen] = React.useState(false);
  const [discardOpen, setDiscardOpen] = React.useState(false);
  const [publishingBracket, setPublishingBracket] = React.useState(false);

  const { urlSlug, setUrlSlug, slugChecking, slugAvailable } = useUrlSlug({
    isEditing,
    title: values.title,
    date: values.date,
  });
  const allTournaments = useAllTournaments();
  const {
    registrations,
    allUsers,
    sectionProps: registrationsSectionProps,
  } = useEditorRegistrations(tournamentId, values.players);
  const { fetchingWeather, handleFetchWeather } = useFetchWeather(
    values.date,
    form.setWeather,
  );
  const { recalculatingBracketPayouts, handleRecalculateBracketPayouts } =
    useRecalculateBracketPayouts({
      tournamentId,
      winnerGroups: values.winnerGroups,
      bracketRoundPayouts: values.bracketRoundPayouts,
      onRecalculated: form.applySavedPayouts,
      setErrors,
    });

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

  const showResults = shouldShowWinnersSection({
    isEditing,
    status: values.status,
    bracketRoundPayoutsCount: values.bracketRoundPayouts.length,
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

  const handleSubmit = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    const validationErrors = validateTournament(values, {
      isEditing,
      completed: form.completed,
      urlSlug,
      slugChecking,
      slugAvailable,
    });
    setErrors(validationErrors);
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
      const savedTournament = await saveTournament(values, {
        tournamentId,
        urlSlug,
      });
      form.markSaved();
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

  // Honor a deep link like #editor-section-entries once the editor has mounted.
  React.useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (hash.startsWith(sectionDomId(""))) {
      document.getElementById(hash)?.scrollIntoView?.({ block: "start" });
    }
  }, []);

  const dateLabel = formatTournamentDate(values.date);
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
          id={FORM_ID}
          onSubmit={handleSubmit}
          className="min-w-0 space-y-4"
        >
          <EditorSectionCard id="details" title="Details">
            <div className="space-y-6">
              <BasicInfoSection
                title={values.title}
                setTitle={form.setTitle}
                description={values.description}
                setDescription={form.setDescription}
                detailsMarkdown={values.detailsMarkdown}
                setDetailsMarkdown={form.setDetailsMarkdown}
                date={values.date}
                setDate={form.setDate}
                errors={errors}
                onPopoutOpen={() => setDetailsPopoutOpen(true)}
              />
              {!isEditing && (
                <UrlSlugField
                  value={urlSlug}
                  onChange={(v) => setUrlSlug(v, true)}
                  checking={slugChecking}
                  available={slugAvailable}
                  error={errors.urlSlug}
                />
              )}
            </div>
          </EditorSectionCard>

          <EditorSectionCard id="registration" title="Registration">
            <RegistrationWindowSection
              registrationStart={values.registrationStart}
              setRegistrationStart={form.setRegistrationStart}
              registrationEnd={values.registrationEnd}
              setRegistrationEnd={form.setRegistrationEnd}
              registrationOpeningNotificationEnabled={
                values.registrationOpeningNotificationEnabled
              }
              setRegistrationOpeningNotificationEnabled={
                form.setRegistrationOpeningNotificationEnabled
              }
              tournamentDate={values.date}
              errors={errors}
            />
          </EditorSectionCard>

          <EditorSectionCard id="format" title="Format & Settings">
            <SettingsSection
              players={values.players}
              setPlayers={form.setPlayers}
              maxTeams={values.maxTeams}
              setMaxTeams={form.setMaxTeams}
              prizePool={values.prizePool}
              setPrizePool={form.setPrizePool}
              tee={values.tee}
              setTee={form.setTee}
              assignedTeeTimes={values.assignedTeeTimes}
              setAssignedTeeTimes={form.setAssignedTeeTimes}
              goldTeesEnabled={values.goldTeesEnabled}
              setGoldTeesEnabled={form.setGoldTeesEnabled}
              bracketNotificationsDisabled={values.bracketNotificationsDisabled}
              setBracketNotificationsDisabled={
                form.setBracketNotificationsDisabled
              }
              previousTournamentId={values.previousTournamentId}
              setPreviousTournamentId={form.setPreviousTournamentId}
              allTournaments={allTournaments}
              currentTournamentId={tournament?.firestoreId}
              status={values.status}
              setStatus={form.setStatus}
              setCompleted={form.setCompleted}
              errors={errors}
            />
          </EditorSectionCard>

          {showResults && (
            <EditorSectionCard id="results" title="Results">
              <WinnersSection
                isEditing={isEditing}
                status={values.status}
                winnerGroups={form.manualWinnerGroups}
                setWinnerGroups={form.handleManualWinnerGroupsChange}
                players={values.players}
                prizePool={values.prizePool}
                completed={form.completed}
                bracketRoundPayouts={values.bracketRoundPayouts}
                setBracketRoundPayouts={form.setBracketRoundPayouts}
                onRecalculateBracketPayouts={
                  tournamentId ? handleRecalculateBracketPayouts : undefined
                }
                recalculatingBracketPayouts={recalculatingBracketPayouts}
                registrations={registrations}
                automatedBracketWinnerGroupsCount={
                  form.automatedBracketWinnerGroups.length
                }
                errors={errors}
              />
            </EditorSectionCard>
          )}

          <EditorSectionCard id="weather" title="Weather">
            <WeatherSection
              weather={values.weather}
              date={values.date}
              fetchingWeather={fetchingWeather}
              onFetchWeather={handleFetchWeather}
            />
          </EditorSectionCard>

          {isEditing && tournament?.firestoreId && (
            <>
              <EditorSectionCard id="entries" title="Entries" live>
                <RegistrationsSection {...registrationsSectionProps} />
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

      <EditorSaveBar
        formId={FORM_ID}
        isEditing={isEditing}
        isSubmitting={isSubmitting}
        unsavedCount={unsavedCount}
        onCancel={requestCancel}
      />

      <DetailsPopoutModal
        isOpen={detailsPopoutOpen}
        onClose={() => setDetailsPopoutOpen(false)}
        value={values.detailsMarkdown}
        onChange={form.setDetailsMarkdown}
      />

      <DiscardChangesModal
        isOpen={discardOpen}
        setIsOpen={setDiscardOpen}
        unsavedCount={unsavedCount}
        onDiscard={onCancel}
      />
    </div>
  );
};

export default TournamentEditor;
