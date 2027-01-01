import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { TournamentList } from "@/components/tournament-list";
import { TournamentSection } from "@/components/tournament-section";
import type { Tournament } from "@/types/tournament";
import { getSeasonYear } from "@/utils/season";

const { yearly } = vi.hoisted(() => ({ yearly: vi.fn() }));

vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ user: null, userLoggedIn: false, loading: false }),
}));

vi.mock("@/hooks/useYearlyTournaments", () => ({
  useYearlyTournaments: (options: { year: number }) => {
    yearly(options.year);
    return { tournaments: [], isLoading: false };
  },
}));

function tournament(title: string, date: string): Tournament {
  return {
    firestoreId: title,
    title,
    description: "",
    players: 2,
    prizePool: 0,
    tee: "Blue",
    date: new Date(`${date}T00:00:00.000Z`),
  } as unknown as Tournament;
}

/** `latest` is the year of the newest tournament in the database. */
function renderPage(page: ReactElement, latest: number) {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  client.setQueryData(["latestTournamentYear"], latest);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{page}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const setToday = (...date: [number, number, number]) =>
  vi.setSystemTime(new Date(...date, 12));

describe("golf season year", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    yearly.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it("moves on in March, not on New Year's Day", () => {
    expect(getSeasonYear(new Date(2026, 11, 31, 23, 59))).toBe(2026);
    expect(getSeasonYear(new Date(2027, 0, 1))).toBe(2026);
    expect(getSeasonYear(new Date(2027, 1, 28, 23, 59))).toBe(2026);
    expect(getSeasonYear(new Date(2027, 2, 1))).toBe(2027);
  });

  const tournaments = [
    tournament("Fall Classic", "2026-09-12"),
    tournament("Spring Opener", "2027-04-10"),
  ];

  it("keeps the tournament list on last season in January", () => {
    setToday(2027, 0, 15);
    renderPage(<TournamentList tournaments={tournaments} />, 2027);
    expect(screen.getAllByText("Fall Classic").length).toBeGreaterThan(0);
    expect(screen.queryByText("Spring Opener")).toBeNull();
  });

  it("keeps the home page on last season once next year's events exist", () => {
    setToday(2027, 0, 15);
    renderPage(<TournamentSection />, 2027);
    expect(screen.getByText("2026 Featured Tournaments")).toBeTruthy();
    expect(yearly).toHaveBeenLastCalledWith(2026);
  });

  it("moves the home page to the new season in March", () => {
    setToday(2027, 2, 1);
    renderPage(<TournamentSection />, 2027);
    expect(screen.getByText("2027 Featured Tournaments")).toBeTruthy();
  });
});
