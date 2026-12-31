import React from "react";
import * as Sentry from "@sentry/react";
import { onLiveSnapshot } from "@/api/liveSnapshot";
import type { User } from "@/api/users";
import type { Registration } from "@/components/registrations-list";
import { addToast } from "@/providers/toast";
import { isActiveFullMember } from "@/utils/membership";

/**
 * The tournament's live registrations and the members to pick from, with the
 * admin actions to add, edit and delete teams. These save straight away.
 */
export function useEditorRegistrations(
  tournamentId: string | null,
  players: number,
) {
  const [registrations, setRegistrations] = React.useState<Registration[]>([]);
  const [regsLoading, setRegsLoading] = React.useState(false);
  const [editingRegId, setEditingRegId] = React.useState<string | null>(null);
  const [allUsers, setAllUsers] = React.useState<User[]>([]);
  const activeUsers = React.useMemo(
    () => allUsers.filter((u) => !u.isMigrated && isActiveFullMember(u)),
    [allUsers],
  );
  const [addOpen, setAddOpen] = React.useState(false);
  const [newMembers, setNewMembers] = React.useState<string[]>([""]); // start with one slot
  const [newOpenSpotsOptIn, setNewOpenSpotsOptIn] = React.useState(false);
  const [adding, setAdding] = React.useState(false);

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

  const startEdit = (reg: Registration) => setEditingRegId(reg.id);
  const cancelEdit = () => setEditingRegId(null);
  const deleteRegistration = async (regId: string) => {
    if (!tournamentId) return;
    try {
      const { doc, deleteDoc } = await import("firebase/firestore");
      const { db } = await import("@/config/firebase");
      const regRef = doc(
        db,
        "tournaments",
        tournamentId,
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
    if (!tournamentId) return;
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
        tournamentId,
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
    if (!tournamentId) return;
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
        tournamentId,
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

  return {
    registrations,
    allUsers,
    /** Everything RegistrationsSection needs. */
    sectionProps: {
      addOpen,
      setAddOpen,
      regsLoading,
      registrations,
      allUsers,
      activeUsers,
      players,
      editingRegId,
      onStartEdit: startEdit,
      onCancelEdit: cancelEdit,
      onSaveEdit: handleSaveEdit,
      onDelete: deleteRegistration,
      newMembers,
      setNewMembers,
      newOpenSpotsOptIn,
      setNewOpenSpotsOptIn,
      adding,
      onSubmitNewRegistration: submitNewRegistration,
    },
  };
}
