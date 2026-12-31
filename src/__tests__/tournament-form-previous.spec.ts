import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useTournamentForm } from "@/components/tournament-editor/useTournamentForm";
import type { Tournament } from "@/types/tournament";

const tournament = (previousTournamentId?: string): Tournament => ({
  firestoreId: "t1",
  title: "Fall Classic",
  description: "",
  date: new Date("2026-10-18T00:00:00Z"),
  players: 2,
  prizePool: 0,
  previousTournamentId,
});

const renderForm = (initial: Tournament | null) =>
  renderHook(({ current }) => useTournamentForm(current, undefined), {
    initialProps: { current: initial },
  });

describe("useTournamentForm previous tournament", () => {
  it("keeps the picked tournament when creating", () => {
    const { result } = renderForm(null);
    act(() => result.current.setPreviousTournamentId("picked"));
    expect(result.current.values.previousTournamentId).toBe("picked");
  });

  it("keeps a changed or cleared pick through unrelated live updates", () => {
    const { result, rerender } = renderForm(tournament("saved"));
    act(() => result.current.setPreviousTournamentId("picked"));
    rerender({ current: tournament("saved") });
    expect(result.current.values.previousTournamentId).toBe("picked");
    expect(result.current.unsavedCount).toBe(1);

    act(() => result.current.setPreviousTournamentId(undefined));
    rerender({ current: tournament("saved") });
    expect(result.current.values.previousTournamentId).toBeUndefined();
  });

  it("follows a change to the saved tournament", () => {
    const { result, rerender } = renderForm(tournament("saved"));
    rerender({ current: tournament("changed") });
    expect(result.current.values.previousTournamentId).toBe("changed");
  });
});
