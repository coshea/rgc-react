import React from "react";
import {
  Button,
  Separator,
  Input,
  Label,
  TextField,
  FieldError,
  ListBox,
  Select,
} from "@heroui/react";
import { Icon } from "@iconify/react";
import { addToast } from "@/providers/toast";
import UserSelect from "@/components/UserSelect";
import { NumberStepperField } from "@/components/number-stepper-field";
import { useUsersMap } from "@/hooks/useUsers";
import {
  deleteSeasonAward,
  onSeasonAwardsByYear,
  upsertSeasonAward,
} from "@/api/seasonAwards";
import {
  SeasonAward,
  SeasonAwardType,
  SEASON_AWARD_DEFAULT_AMOUNTS,
  SEASON_AWARD_LABELS,
} from "@/types/seasonAwards";
import { getSeasonYear } from "@/utils/season";

const MIN_AWARD_YEAR = 2000;
const MAX_AWARD_YEAR = 2100;
const HOLES = 18;

/** "" (no hole) or a whole number from 1 to 18. */
function parseHole(value: string): number | undefined | null {
  if (!value.trim()) return undefined;
  const hole = Number(value);
  return Number.isInteger(hole) && hole >= 1 && hole <= HOLES ? hole : null;
}

function toLocalDateInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function SeasonAwardsManager() {
  const awardTypes = React.useMemo(
    () => Object.values(SeasonAwardType) as SeasonAwardType[],
    [],
  );
  const currentYear = getSeasonYear();
  const [selectedYear, setSelectedYear] = React.useState<number>(currentYear);
  const [seasonAwards, setSeasonAwards] = React.useState<SeasonAward[]>([]);
  const [awardsLoading, setAwardsLoading] = React.useState(false);
  const [_awardSaving, setAwardSaving] = React.useState(false);
  const [_awardDeletingId, setAwardDeletingId] = React.useState<string | null>(
    null,
  );
  const [editingAwardId, setEditingAwardId] = React.useState<string | null>(
    null,
  );
  const [awardType, setAwardType] = React.useState<SeasonAwardType>(
    SeasonAwardType.HoleInOne,
  );
  const [awardAmountOverride, setAwardAmountOverride] = React.useState("");
  const [awardUserId, setAwardUserId] = React.useState("");
  const [awardDate, setAwardDate] = React.useState(`${currentYear}-01-01`);
  const [awardHole, setAwardHole] = React.useState("");
  const [awardError, setAwardError] = React.useState<string | null>(null);

  const { usersMap } = useUsersMap();
  const users = React.useMemo(() => Array.from(usersMap.values()), [usersMap]);

  const resetAwardForm = React.useCallback(
    (seedDate?: Date, seasonYear?: number) => {
      setEditingAwardId(null);
      setAwardType(SeasonAwardType.HoleInOne);
      setAwardAmountOverride("");
      setAwardUserId("");
      setAwardHole("");
      setAwardError(null);

      const targetYear = seasonYear ?? selectedYear;
      const sourceDate = seedDate ?? new Date(targetYear, 0, 1);
      const nextDate = new Date(sourceDate);
      nextDate.setFullYear(targetYear);
      setAwardDate(toLocalDateInputValue(nextDate));
    },
    [selectedYear],
  );

  React.useEffect(() => {
    if (
      !Number.isInteger(selectedYear) ||
      selectedYear < MIN_AWARD_YEAR ||
      selectedYear > MAX_AWARD_YEAR
    ) {
      setSeasonAwards([]);
      return;
    }

    setAwardsLoading(true);
    const unsub = onSeasonAwardsByYear(
      selectedYear,
      (items) => {
        setSeasonAwards(items);
        setAwardsLoading(false);
      },
      (error) => {
        console.error("Failed to load season awards", error);
        setAwardsLoading(false);
        addToast({
          title: "Error",
          description: "Failed to load season awards.",
          color: "danger",
        });
      },
    );

    return () => unsub();
  }, [selectedYear]);

  const saveAward = async () => {
    if (!Number.isInteger(selectedYear)) {
      setAwardError("Please enter a valid year.");
      return;
    }

    if (!awardUserId) {
      setAwardError("Please select a member.");
      return;
    }

    if (!awardType) {
      setAwardError("Please select an award type.");
      return;
    }

    if (!awardDate) {
      setAwardError("Please choose an award date.");
      return;
    }

    if (
      awardAmountOverride.trim() &&
      (!Number.isFinite(Number(awardAmountOverride)) ||
        Number(awardAmountOverride) <= 0)
    ) {
      setAwardError("Amount override must be a number greater than 0.");
      return;
    }

    const holeNumber = parseHole(awardHole);
    if (holeNumber === null) {
      setAwardError(`Hole must be a number from 1 to ${HOLES}.`);
      return;
    }

    const parsedDate = new Date(`${awardDate}T12:00:00`);
    if (Number.isNaN(parsedDate.getTime())) {
      setAwardError("Please enter a valid date.");
      return;
    }

    if (parsedDate.getFullYear() !== selectedYear) {
      setAwardError("Award date year must match the selected season year.");
      return;
    }

    const userRecord = usersMap.get(awardUserId);
    const userDisplayName =
      userRecord?.displayName || userRecord?.email || awardUserId;
    const defaultAmount = SEASON_AWARD_DEFAULT_AMOUNTS[awardType];
    const amount = awardAmountOverride.trim()
      ? Number(awardAmountOverride)
      : defaultAmount;

    setAwardSaving(true);
    try {
      await upsertSeasonAward({
        id: editingAwardId || undefined,
        userId: awardUserId,
        userDisplayName,
        awardType,
        amount,
        date: parsedDate,
        seasonYear: selectedYear,
        holeNumber,
      });

      addToast({
        title: editingAwardId ? "Award updated" : "Award added",
        description: "Season award saved successfully.",
        color: "success",
      });
      resetAwardForm(parsedDate, selectedYear);
    } catch (error) {
      console.error("Failed to save season award", error);
      addToast({
        title: "Error",
        description: "Failed to save season award.",
        color: "danger",
      });
    } finally {
      setAwardSaving(false);
    }
  };

  const beginEditAward = (award: SeasonAward) => {
    const defaultAmount = SEASON_AWARD_DEFAULT_AMOUNTS[award.awardType];
    setSelectedYear(award.seasonYear);
    setEditingAwardId(award.id);
    setAwardType(award.awardType);
    setAwardAmountOverride(
      award.amount !== defaultAmount ? String(award.amount) : "",
    );
    setAwardUserId(award.userId);
    setAwardDate(toLocalDateInputValue(award.date));
    setAwardHole(award.holeNumber ? String(award.holeNumber) : "");
    setAwardError(null);
  };

  const removeAward = async (awardId: string) => {
    setAwardDeletingId(awardId);
    try {
      await deleteSeasonAward(awardId);
      addToast({
        title: "Award removed",
        description: "Season award deleted.",
        color: "success",
      });
      if (editingAwardId === awardId) {
        resetAwardForm(undefined, selectedYear);
      }
    } catch (error) {
      console.error("Failed to delete season award", error);
      addToast({
        title: "Error",
        description: "Failed to delete season award.",
        color: "danger",
      });
    } finally {
      setAwardDeletingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <NumberStepperField
        label="Season year"
        value={selectedYear}
        onChange={(next) => {
          setSelectedYear(next);
          setAwardError(null);
          resetAwardForm(undefined, next);
        }}
        minValue={MIN_AWARD_YEAR}
        maxValue={MAX_AWARD_YEAR}
        isYear
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <Select
          value={awardType}
          onChange={(key) => {
            const next = key as SeasonAwardType | undefined;
            if (!next) return;
            setAwardError(null);
            setAwardType(next);
            setAwardAmountOverride("");
          }}
        >
          <Label>Award type</Label>
          <Select.Trigger>
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <Select.Popover>
            <ListBox>
              {awardTypes.map((type) => (
                <ListBox.Item
                  key={type}
                  id={type}
                  textValue={SEASON_AWARD_LABELS[type]}
                >
                  {SEASON_AWARD_LABELS[type]}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
        <UserSelect
          users={users}
          label="Member"
          placeholder="Select member"
          value={awardUserId}
          onChange={(value) => {
            setAwardError(null);
            setAwardUserId(Array.isArray(value) ? "" : value);
          }}
          required
          invalid={Boolean(awardError && !awardUserId)}
          errorMessage={awardError && !awardUserId ? awardError : undefined}
        />
        <TextField
          isInvalid={
            Boolean(awardError) &&
            awardAmountOverride.trim().length > 0 &&
            (!Number.isFinite(Number(awardAmountOverride)) ||
              Number(awardAmountOverride) <= 0)
          }
          value={awardAmountOverride}
          onChange={(v) => {
            setAwardError(null);
            setAwardAmountOverride(v);
          }}
        >
          <Label>Amount override (optional)</Label>
          <Input
            type="number"
            min={0}
            step="0.01"
            placeholder={`Default: $${SEASON_AWARD_DEFAULT_AMOUNTS[awardType]}`}
          />
          <FieldError>
            {awardError &&
            awardAmountOverride.trim().length > 0 &&
            (!Number.isFinite(Number(awardAmountOverride)) ||
              Number(awardAmountOverride) <= 0)
              ? awardError
              : undefined}
          </FieldError>
        </TextField>
        <TextField
          isInvalid={Boolean(awardError && !awardDate)}
          value={awardDate}
          onChange={(v) => {
            setAwardError(null);
            setAwardDate(v);
          }}
        >
          <Label>Award date</Label>
          <Input type="date" />
          <FieldError>
            {awardError && !awardDate ? awardError : undefined}
          </FieldError>
        </TextField>
        <TextField
          isInvalid={Boolean(awardError) && parseHole(awardHole) === null}
          value={awardHole}
          onChange={(v) => {
            setAwardError(null);
            setAwardHole(v);
          }}
        >
          <Label>Hole (optional)</Label>
          <Input type="number" inputMode="numeric" min={1} max={HOLES} />
          <FieldError>
            {awardError && parseHole(awardHole) === null
              ? awardError
              : undefined}
          </FieldError>
        </TextField>
      </div>

      {awardError &&
      awardUserId &&
      awardDate &&
      parseHole(awardHole) !== null ? (
        <p className="text-sm text-danger">{awardError}</p>
      ) : null}

      <div className="flex items-center gap-2">
        <Button onPress={saveAward}>
          {editingAwardId ? "Update award" : "Add award"}
        </Button>
        {editingAwardId && (
          <Button
            variant="tertiary"
            onPress={() => resetAwardForm(undefined, selectedYear)}
          >
            Cancel edit
          </Button>
        )}
      </div>

      <Separator />

      <div className="space-y-2">
        <h3 className="text-sm font-medium">Awards for {selectedYear}</h3>
        {awardsLoading ? (
          <p className="text-sm text-muted">Loading awards...</p>
        ) : seasonAwards.length === 0 ? (
          <p className="text-sm text-muted">No season awards recorded yet.</p>
        ) : (
          <div className="space-y-2">
            {seasonAwards.map((award) => (
              <div
                key={award.id}
                className="rounded-md border p-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">
                    {award.userDisplayName}
                  </p>
                  <p className="text-xs text-muted">
                    {SEASON_AWARD_LABELS[award.awardType]}
                    {award.holeNumber ? ` (hole ${award.holeNumber})` : ""}
                    {` • $${award.amount} • `}
                    {award.date.toLocaleDateString("en-US")}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    size="sm"
                    variant="tertiary"
                    onPress={() => beginEditAward(award)}
                  >
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="tertiary"
                    onPress={() => removeAward(award.id)}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center text-xs text-muted gap-2">
        <Icon icon="lucide:info" className="w-4 h-4" />
        Awards are standalone season entries and are not tied to a tournament.
      </div>
    </div>
  );
}
