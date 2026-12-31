import React from "react";
import { onLiveSnapshot } from "@/api/liveSnapshot";
import type { Tournament } from "@/types/tournament";

/** Every tournament, newest first, for the previous tournament selector. */
export function useAllTournaments(): Tournament[] {
  const [allTournaments, setAllTournaments] = React.useState<Tournament[]>([]);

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

  return allTournaments;
}
