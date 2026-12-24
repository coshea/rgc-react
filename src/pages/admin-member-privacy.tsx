import { useState } from "react";
import { Alert, Button, Card, Spinner } from "@heroui/react";
import * as Sentry from "@sentry/react";
import { useQueryClient } from "@tanstack/react-query";

import {
  applyMemberPrivacyChanges,
  loadMemberPrivacyPlan,
  type MemberPrivacyPlan,
} from "@/api/memberPrivacyMigration";
import { MEMBER_PRIVATE_KEY } from "@/hooks/useMemberPrivateDetails";
import { usePageTracking } from "@/hooks/usePageTracking";
import { addToast } from "@/providers/toast";
import { memberName } from "@/utils/memberDirectory";

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl bg-surface-secondary p-4">
      <dd className="text-2xl font-bold tabular-nums">{value}</dd>
      <dt className="text-sm text-muted">{label}</dt>
    </div>
  );
}

/**
 * One-time update after member profiles were limited to paid members: moves
 * birth years and shirt sizes to `memberPrivate`, and records a paid year for
 * members who have a confirmed payment but no `lastPaidYear`. Safe to re-run.
 */
export default function AdminMemberPrivacyPage() {
  usePageTracking("Admin Member Privacy");
  const queryClient = useQueryClient();
  const [plan, setPlan] = useState<MemberPrivacyPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function run(apply: boolean) {
    setBusy(true);
    setFailed(false);
    try {
      if (apply && plan) {
        await applyMemberPrivacyChanges(plan.changes);
        queryClient.invalidateQueries({ queryKey: ["users"] });
        queryClient.invalidateQueries({ queryKey: MEMBER_PRIVATE_KEY });
        addToast({
          title: "Members updated",
          description: `${plan.changes.length} member records were updated.`,
          color: "success",
        });
      }
      setPlan(await loadMemberPrivacyPlan());
    } catch (error) {
      Sentry.captureException(error);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const changes = plan?.changes ?? [];
  const missingYear = changes.filter((c) => c.lastPaidYear);

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <h1 className="text-2xl font-bold sm:text-3xl">Member privacy update</h1>
      <p className="mt-2 text-muted">
        Moves birth years and shirt sizes to where only the member and admins
        can see them, and restores access for members whose payment is on record
        but whose profile has no paid year. Nothing changes until you press
        Update, and it&apos;s safe to run again.
      </p>

      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
        <Button
          className="h-11"
          variant={changes.length > 0 ? "tertiary" : "primary"}
          isDisabled={busy}
          onPress={() => run(false)}
        >
          {plan ? "Check again" : "Check members"}
        </Button>
        {changes.length > 0 && (
          <Button className="h-11" isDisabled={busy} onPress={() => run(true)}>
            Update {changes.length}{" "}
            {changes.length === 1 ? "member" : "members"}
          </Button>
        )}
        {busy && <Spinner size="sm" aria-label="Working" />}
      </div>

      {failed && (
        <Alert status="danger" className="mt-5">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>That didn&apos;t finish</Alert.Title>
            <Alert.Description>
              Check your connection and try again. Members already updated are
              skipped.
            </Alert.Description>
          </Alert.Content>
        </Alert>
      )}

      {plan && (
        <div className="mt-6 flex flex-col gap-6">
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Stat
              label="with details to move"
              value={changes.filter((c) => c.movesDetails).length}
            />
            <Stat label="missing a paid year" value={missingYear.length} />
            <Stat
              label="with no dues on record"
              value={plan.withoutAccess.length}
            />
          </dl>

          {missingYear.length > 0 && (
            <Card className="p-4">
              <h2 className="font-semibold">Paid year to add</h2>
              <ul className="mt-2 divide-y">
                {missingYear.map(({ user, lastPaidYear }) => (
                  <li
                    key={user.id}
                    className="flex justify-between gap-3 py-2 text-sm"
                  >
                    <span className="min-w-0 truncate">{memberName(user)}</span>
                    <span className="tabular-nums">{lastPaidYear}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {plan.withoutAccess.length > 0 && (
            <Card className="p-4">
              <h2 className="font-semibold">Can&apos;t see other members</h2>
              <p className="mt-1 text-sm text-muted">
                These accounts have no confirmed dues payment. If someone here
                has paid, record it in the Members tab and their access opens.
                Admins on this list still have access.
              </p>
              <ul className="mt-2 divide-y">
                {plan.withoutAccess.map((user) => (
                  <li key={user.id} className="py-2 text-sm">
                    <span className="block truncate">{memberName(user)}</span>
                    <span className="block truncate text-muted">
                      {user.email}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
