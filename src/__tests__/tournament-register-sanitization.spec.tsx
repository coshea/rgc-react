import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import {
  findAutocompleteButton,
  pickOptionForCombobox,
} from "./helpers/autocomplete";

// --- Mocks (must be declared before importing component) ---
vi.mock("@/hooks/useMemberAccess", () => ({
  useMemberAccess: () => ({ canViewMembers: true, loading: false }),
}));

vi.mock("@/hooks/useUsers", () => {
  let usersState = [
    { id: "u1", displayName: "Alpha", membershipType: "full" },
    { id: "u2", displayName: "Bravo", membershipType: "full" },
  ];
  return {
    useUsers: () => ({ users: usersState }),
    // test helper export
    __setMockUsers: (u: any[]) => {
      usersState = u;
    },
  };
});

vi.mock("@/api/tournaments", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/api/tournaments")>();
  return {
    ...original,
    fetchTournament: vi.fn(async () => ({
      firestoreId: "t1",
      title: "Test Tournament",
      date: new Date(),
      description: "desc",
      players: 4,
      completed: false,
      canceled: false,
      registrationOpen: true,
      prizePool: 0,
      winners: [],
      tee: "Mixed",
    })),
    fetchUserRegistration: vi.fn(async () => null),
    upsertRegistration: vi.fn(async () => {}),
    deleteRegistration: vi.fn(async () => {}),
  };
});

// Mock Firebase Firestore functions
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(() => ({})),
  doc: vi.fn(() => ({})),
  query: vi.fn(() => ({})),
  where: vi.fn(() => ({})),
  getDocs: vi.fn(async () => ({ empty: true, docs: [] })),
  getDoc: vi.fn(async () => ({ exists: () => false })),
  addDoc: vi.fn(async () => ({ id: "mock-id" })),
  setDoc: vi.fn(async () => {}),
  deleteDoc: vi.fn(async () => {}),
  orderBy: vi.fn(() => ({})),
  serverTimestamp: vi.fn(() => new Date()),
  onSnapshot: vi.fn(() => () => {}),
}));

vi.mock("@/config/firebase", () => ({
  db: {
    _delegate: {
      app: { options: {} },
      settings: {},
    },
  },
  getAnalyticsInstance: () => null,
}));
vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ user: { uid: "u1", membershipType: "full" } }),
}));

// Import after mocks so they take effect
import TournamentRegister from "@/pages/tournament-register";
// Access mock helper (not in real module types)
import * as UsersHookModule from "@/hooks/useUsers";
const { __setMockUsers } = UsersHookModule as unknown as {
  __setMockUsers: (u: Array<unknown>) => void;
};

describe("TournamentRegister teammate selection sanitization", () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    warnSpy.mockRestore();
  });

  it("removes stale user ids without emitting Select key warnings", async () => {
    render(
      <MemoryRouter initialEntries={["/tournaments/t1/register"]}>
        <Routes>
          <Route
            path="/tournaments/:firestoreId/register"
            element={<TournamentRegister />}
          />
        </Routes>
      </MemoryRouter>,
    );

    // Wait for initial load
    const heading = await screen.findByText(/Register for\s+Test Tournament/i);
    expect(heading).toBeTruthy();

    // Interact with Autocomplete (Team Leader / You)
    const trigger = findAutocompleteButton(/team leader/i);
    await pickOptionForCombobox(trigger, "Bravo");

    // Remove Bravo from users list, leaving only Alpha
    await act(async () => {
      __setMockUsers([
        { id: "u1", displayName: "Alpha", membershipType: "full" },
      ]);
    });

    // Ensure no HeroUI missing key warnings were produced
    const warns = warnSpy.mock.calls.map((c: unknown[]) => c.join(" "));
    const hasSelectMissing = warns.some((w: string) => /Select: Keys/.test(w));
    expect(hasSelectMissing).toBe(false);
  });
});
