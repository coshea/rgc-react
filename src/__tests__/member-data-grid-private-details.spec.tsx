import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { MemberDataGridTab } from "@/components/admin-dashboard/member-data-grid-tab";

const api = vi.hoisted(() => ({
  updateUser: vi.fn(async (_uid: string, _data: object) => undefined),
  getAll: vi.fn(),
}));

vi.mock("@/api/users", () => ({ updateUser: api.updateUser }));
vi.mock("@/api/memberPrivate", () => ({
  getAllMemberPrivateDetails: api.getAll,
  withPrivateDetails: (user: { id: string }, map?: Map<string, object>) => ({
    ...user,
    ...map?.get(user.id),
  }),
}));
vi.mock("@/api/emailIssues", () => ({ getEmailIssues: async () => new Map() }));
vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ user: { uid: "admin" } }),
}));
const data = vi.hoisted(() => ({ members: [] as object[] }));
const PAT = { id: "u1", displayName: "Pat", email: "p@example.com" };
vi.mock("@/hooks/useMembers", () => {
  return {
    useMembers: () => ({
      allMembers: data.members,
      loading: false,
      activeSet: new Set(),
    }),
  };
});
vi.mock("@/components/membership/hooks", () => ({
  useAdminFlag: () => ({ isAdmin: true, loadingAdmin: false }),
  useMembersPushStatus: () => ({ pushEnabledUids: new Set(), loading: false }),
}));
vi.mock("@heroui-pro/react/data-grid", () => ({
  DataGrid: ({
    columns,
    data,
  }: {
    columns: { id: string; cell?: (row: unknown) => React.ReactNode }[];
    data: { id: string }[];
  }) => (
    <div>
      {data.map((row) =>
        columns.map((c) => <div key={c.id}>{c.cell?.(row)}</div>),
      )}
    </div>
  ),
}));
vi.mock("@/components/membership", () => ({
  EditMemberModal: ({
    open,
    onSave,
  }: {
    open: boolean;
    onSave: () => Promise<unknown>;
  }) => (open ? <button onClick={() => void onSave()}>Save</button> : null),
}));

async function editAndSave() {
  fireEvent.click(screen.getByRole("button", { name: "Edit member" }));
  fireEvent.click(await screen.findByText("Save"));
  await waitFor(() => expect(api.updateUser).toHaveBeenCalled());
  return api.updateUser.mock.calls[0][1];
}

describe("MemberDataGridTab private details", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    data.members = [PAT];
  });

  const renderTab = () =>
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <MemoryRouter>
          <MemberDataGridTab />
        </MemoryRouter>
      </QueryClientProvider>,
    );

  it("shows them and saves them back", async () => {
    api.getAll.mockResolvedValue(
      new Map([["u1", { birthYear: 1970, tShirtSize: "L" }]]),
    );
    renderTab();
    expect(await screen.findByText("1970")).toBeInTheDocument();
    expect(await editAndSave()).toMatchObject({
      birthYear: 1970,
      tShirtSize: "L",
    });
  });

  it("links to the privacy update only while old copies remain", async () => {
    api.getAll.mockResolvedValue(new Map([["u1", { tShirtSize: "L" }]]));
    const link = () => screen.queryByRole("link", { name: /review and update/i });
    const { unmount } = renderTab();
    await screen.findByText("L");
    expect(link()).not.toBeInTheDocument();
    unmount();

    data.members = [{ ...PAT, tShirtSize: "L" }];
    renderTab();
    expect(link()).toHaveAttribute("href", "/admin/member-privacy");
  });

  it("doesn't blank them when they failed to load", async () => {
    api.getAll.mockRejectedValue(new Error("denied"));
    renderTab();
    const saved = await editAndSave();
    expect(saved).not.toHaveProperty("birthYear");
    expect(saved).not.toHaveProperty("tShirtSize");
  });
});
