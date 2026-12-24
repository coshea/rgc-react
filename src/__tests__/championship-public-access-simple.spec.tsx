import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ReactNode } from "react";
import {
  render,
  screen,
  renderHook,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom";
import { BrowserRouter } from "react-router-dom";

// Mock Firebase Auth first
vi.mock("firebase/auth", () => ({
  onAuthStateChanged: vi.fn(),
}));

// Mock Firebase config
vi.mock("@/config/firebase", () => ({
  auth: {},
  db: {},
  getAnalyticsInstance: () => null,
}));

// Mock API functions
vi.mock("@/api/users", () => ({
  getUsers: vi.fn(),
  getUsersByIds: vi.fn(),
}));

vi.mock("@/api/championships", () => ({
  fetchChampionshipsWithPagination: vi.fn(),
}));

// Mock admin hook
vi.mock("@/components/membership/hooks", () => ({
  useAdminFlag: () => ({ isAdmin: false, loadingAdmin: false }),
  useBoardMemberFlag: () => ({ isBoardMember: false, loadingBoard: false }),
}));

const access = vi.hoisted(() => ({ canViewMembers: true, loading: false }));
vi.mock("@/hooks/useMemberAccess", () => ({ useMemberAccess: () => access }));

// Mock championships hook
vi.mock("@/hooks/useChampionships", () => ({
  useInfiniteChampionships: () => ({
    championships: [],
    isLoading: false,
    isError: false,
    error: null,
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
    refetch: vi.fn(),
  }),
}));

// Mock intersection observer
vi.mock("@/hooks/useIntersectionObserver", () => ({
  useIntersectionObserver: () => ({
    targetRef: { current: null },
    isIntersecting: false,
  }),
}));

// Mock AuthProvider to avoid real onAuthStateChanged side-effects in test environment.
// Tests will control the global __TEST_AUTH_USER value to simulate auth state.
vi.mock("@/providers/AuthProvider", () => {
  return {
    AuthProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
    useAuth: () => {
      const user = globalThis.__TEST_AUTH_USER ?? null;
      return {
        user,
        userLoggedIn: !!user,
        loading: false,
        error: null,
        loginEmailAndPassword: async () => {},
        signupEmailAndPassword: async () => {},
        signInWithGoogle: async () => {},
        logout: async () => {},
      };
    },
  };
});

import { AuthProvider } from "@/providers/AuthProvider";
import type { UnifiedChampionship } from "@/types/championship";

const mockChampionship: UnifiedChampionship = {
  id: "champ-1",
  year: 2024,
  championshipType: "club-champion",
  winnerNames: ["John Champion", "Jane Winner"],
  winnerIds: ["user-1", "user-2"],
  runnerUpNames: ["Bob Runner"],
  runnerUpIds: ["user-3"],
  isHistorical: false,
};

const mockUsers = [
  { id: "user-1", displayName: "John Champion", email: "john@example.com" },
  { id: "user-2", displayName: "Jane Winner", email: "jane@example.com" },
  { id: "user-3", displayName: "Bob Runner", email: "bob@example.com" },
];

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
    },
  });
  const TestWrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>{children}</BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
  TestWrapper.displayName = "TestWrapper";
  return TestWrapper;
}

describe("Championship Public Access Integration", () => {
  let mockGetUsers: any;

  // Ensure a clean environment between tests to avoid mock/module pollution
  beforeEach(async () => {
    // Clear and reset mocks so previous test state doesn't leak
    vi.clearAllMocks();
    vi.resetAllMocks();

    // Import mocks after resetting modules
    const usersApi = await import("@/api/users");
    mockGetUsers = vi.mocked(usersApi.getUsers);
    mockGetUsers.mockResolvedValue(mockUsers);
    // Reset test auth global
    globalThis.__TEST_AUTH_USER = null;
    access.canViewMembers = true;
    // Clear DOM between runs
    document.body.innerHTML = "";
  });

  afterEach(() => {
    // Unmount any mounted components and clear DOM
    cleanup();
    vi.clearAllMocks();
  });

  it("can render championship card for unauthenticated users", async () => {
    // Ensure unauthenticated
    globalThis.__TEST_AUTH_USER = null;

    const { ChampionshipCard } =
      await import("@/components/championship-display");
    const wrapper = createWrapper();

    render(<ChampionshipCard championship={mockChampionship} />, { wrapper });

    // Await the visible texts
    await screen.findByText("John Champion", {}, { timeout: 10000 });
    expect(screen.getByText("Jane Winner")).toBeInTheDocument();
    expect(screen.getByText("Bob Runner")).toBeInTheDocument();
    // Should not have profile links for unauthenticated users
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  }, 15000);

  it("shows profile links for authenticated and verified users", async () => {
    // Mock authenticated and verified user
    const mockUser = {
      uid: "test-user",
      email: "test@example.com",
      emailVerified: true,
    };
    globalThis.__TEST_AUTH_USER = mockUser;

    const { ChampionshipCard } =
      await import("@/components/championship-display");
    const wrapper = createWrapper();

    render(<ChampionshipCard championship={mockChampionship} />, { wrapper });

    // Await the visible text and then check for profile links
    await screen.findByText("John Champion", {}, { timeout: 10000 });
    // Profile navigation uses <Link to="..."> which renders as <a href="...">
    const profileLinks = document.querySelectorAll('a[href*="/profile/"]');
    expect(profileLinks.length).toBeGreaterThan(0);
  }, 15000);

  it("renders past champions page for unauthenticated users", async () => {
    // Ensure unauthenticated
    globalThis.__TEST_AUTH_USER = null;

    const PastChampionsModule = await import("@/pages/past-champions");
    const PastChampions = PastChampionsModule.default;
    const wrapper = createWrapper();

    render(<PastChampions />, { wrapper });

    // Should render the page title
    expect(screen.getByText("Past Champions")).toBeInTheDocument();

    // Should not show error messages related to permissions
    expect(
      screen.queryByText(/Missing or insufficient permissions/),
    ).not.toBeInTheDocument();
  });

  it("loads every member for people who may see them", async () => {
    globalThis.__TEST_AUTH_USER = { uid: "user-1" };

    const { useUsers } = await import("@/hooks/useUsers");
    const wrapper = createWrapper();

    const { result } = renderHook(() => useUsers(), {
      wrapper,
    });

    await waitFor(() => {
      expect(result.current.users.length).toBeGreaterThan(0);
    });

    expect(result.current.users).toEqual(mockUsers);
  });

  it("loads only their own profile for accounts that have never paid", async () => {
    globalThis.__TEST_AUTH_USER = { uid: "user-1" };
    access.canViewMembers = false;
    const { getUsersByIds } = await import("@/api/users");
    vi.mocked(getUsersByIds).mockResolvedValue([mockUsers[0]]);
    const { useUsers } = await import("@/hooks/useUsers");

    const { result } = renderHook(() => useUsers(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.users).toEqual([mockUsers[0]]));
    expect(getUsersByIds).toHaveBeenCalledWith(["user-1"]);
    expect(mockGetUsers).not.toHaveBeenCalled();
  });

  it("doesn't query members for visitors", async () => {
    globalThis.__TEST_AUTH_USER = null;
    access.canViewMembers = false;
    const { useUsers } = await import("@/hooks/useUsers");

    const { result } = renderHook(() => useUsers(), {
      wrapper: createWrapper(),
    });

    expect(result.current.users).toEqual([]);
    expect(result.current.isLoading).toBe(false);
    expect(mockGetUsers).not.toHaveBeenCalled();
  });

  it("can test useUsersMap hook returns Map object", async () => {
    globalThis.__TEST_AUTH_USER = { uid: "user-1" };

    const { useUsersMap } = await import("@/hooks/useUsers");
    const wrapper = createWrapper();

    const { result } = renderHook(
      () => useUsersMap(),
      { wrapper },
    );

    await waitFor(() => {
      expect(result.current.usersMap.size).toBeGreaterThan(0);
    });

    expect(result.current.usersMap.get("user-1")).toEqual(mockUsers[0]);
    expect(result.current.usersMap.get("user-2")).toEqual(mockUsers[1]);
    expect(result.current.usersMap.get("user-3")).toEqual(mockUsers[2]);
  });

  it("handles API errors gracefully", async () => {
    // Mock API error
    mockGetUsers.mockRejectedValue(new Error("API Error"));

    globalThis.__TEST_AUTH_USER = { uid: "user-1" };

    const { useUsers } = await import("@/hooks/useUsers");
    const wrapper = createWrapper();

    const { result } = renderHook(() => useUsers(), {
      wrapper,
    });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });

    expect(result.current.error).toBeTruthy();
  });
});
