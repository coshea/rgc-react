import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

import { useMemberAccess } from "@/hooks/useMemberAccess";

const state = vi.hoisted(() => ({
  user: null as { uid: string } | null,
  profile: undefined as Record<string, unknown> | undefined,
  isPending: false,
  admin: { isAdmin: false, loadingAdmin: false },
}));

vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ user: state.user }),
}));
vi.mock("@/hooks/useUserProfile", () => ({
  useUserProfile: () => ({
    userProfile: state.profile,
    isPending: state.isPending,
  }),
}));
vi.mock("@/components/membership/hooks", () => ({
  useAdminFlag: (user: unknown) =>
    user ? state.admin : { isAdmin: false, loadingAdmin: false },
}));

const access = () => renderHook(() => useMemberAccess()).result.current;

describe("useMemberAccess", () => {
  beforeEach(() => {
    state.user = { uid: "u1" };
    state.profile = {};
    state.isPending = false;
    state.admin = { isAdmin: false, loadingAdmin: false };
  });

  it.each([
    ["paid years ago", { lastPaidYear: 2019 }, true],
    ["paid, year stored as a string", { lastPaidYear: "2023" }, true],
    ["board member", { boardMember: true }, true],
    ["never paid", {}, false],
    ["type set while a check is pending", { membershipType: "full" }, false],
    ["blank year", { lastPaidYear: "" }, false],
    ["zero year", { lastPaidYear: 0 }, false],
  ])("%s", (_name, profile, expected) => {
    state.profile = profile;
    expect(access()).toEqual({ canViewMembers: expected, loading: false });
  });

  it("lets an admin who never paid in", () => {
    state.admin = { isAdmin: true, loadingAdmin: false };
    expect(access().canViewMembers).toBe(true);
  });

  it("keeps loading until both the profile and admin flag are known", () => {
    state.isPending = true;
    state.profile = undefined;
    expect(access()).toEqual({ canViewMembers: false, loading: true });
    state.isPending = false;
    state.admin = { isAdmin: false, loadingAdmin: true };
    expect(access().loading).toBe(true);
  });

  it("gives visitors nothing and doesn't load", () => {
    state.user = null;
    state.isPending = true;
    expect(access()).toEqual({ canViewMembers: false, loading: false });
  });
});
