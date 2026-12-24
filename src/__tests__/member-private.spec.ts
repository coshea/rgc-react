import { beforeEach, describe, expect, it, vi } from "vitest";

const fs = vi.hoisted(() => ({
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  getDoc: vi.fn(),
  batch: { set: vi.fn(), update: vi.fn(), commit: vi.fn() },
}));

vi.mock("@/config/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "u1", email: "m@example.com" } },
}));
vi.mock("firebase/firestore", async (importOriginal) => ({
  ...(await importOriginal<typeof import("firebase/firestore")>()),
  doc: (_db: unknown, ...path: string[]) => path.join("/"),
  setDoc: fs.setDoc,
  updateDoc: fs.updateDoc,
  getDoc: fs.getDoc,
  writeBatch: () => fs.batch,
  serverTimestamp: () => "ts",
  deleteField: () => "DELETE",
}));

import { planMemberPrivacyMigration } from "@/api/memberPrivacyMigration";
import { saveUserProfile, updateUser, type User } from "@/api/users";

describe("private member details", () => {
  beforeEach(() => vi.clearAllMocks());

  it("saves a member's shirt size privately and clears the old copy", async () => {
    fs.getDoc.mockResolvedValue({ exists: () => true });
    await saveUserProfile("u1", { firstName: "Pat", tShirtSize: "L" });

    expect(fs.setDoc.mock.calls[0]).toEqual([
      "memberPrivate/u1",
      { tShirtSize: "L", updatedAt: "ts" },
      { merge: true },
    ]);
    const [path, payload] = fs.setDoc.mock.calls[1];
    expect(path).toBe("users/u1");
    expect(payload.tShirtSize).toBe("DELETE");
    expect(payload.firstName).toBe("Pat");
  });

  it("never puts private details in a new profile", async () => {
    fs.getDoc.mockResolvedValue({ exists: () => false });
    await saveUserProfile("u1", { firstName: "Pat", tShirtSize: "L" });

    const [path, payload, options] = fs.setDoc.mock.calls[1];
    expect(path).toBe("users/u1");
    expect(options).toEqual({ merge: false });
    expect(payload).not.toHaveProperty("tShirtSize");
  });

  it("writes an admin's edit to both places in one batch", async () => {
    await updateUser("u2", { phone: "1", birthYear: 1970 });
    expect(fs.batch.update).toHaveBeenCalledWith(
      "users/u2",
      expect.objectContaining({ phone: "1", birthYear: "DELETE" }),
    );
    expect(fs.batch.set).toHaveBeenCalledWith(
      "memberPrivate/u2",
      { birthYear: 1970, updatedAt: "ts" },
      { merge: true },
    );
    expect(fs.batch.commit).toHaveBeenCalledOnce();
  });

  it("leaves private details alone when an edit doesn't include them", async () => {
    await updateUser("u2", { phone: "1" });
    expect(fs.updateDoc).toHaveBeenCalledWith("users/u2", {
      phone: "1",
      updatedAt: "ts",
    });
    expect(fs.batch.commit).not.toHaveBeenCalled();
  });
});

describe("planMemberPrivacyMigration", () => {
  const users: User[] = [
    { id: "both", lastPaidYear: 2026, birthYear: 1960, tShirtSize: "M" },
    { id: "newer", lastPaidYear: 2026, tShirtSize: "M" },
    { id: "noYear" },
    { id: "donor" },
    { id: "board", boardMember: true },
    { id: "merged", isMigrated: true },
    { id: "done", lastPaidYear: 2025 },
  ];
  const { changes, withoutAccess } = planMemberPrivacyMigration(
    users,
    [
      { userId: "noYear", year: 2024 }, // older records have no purpose
      { userId: "noYear", year: 2022, purpose: "dues" },
      { userId: "donor", year: 2026, purpose: "donation" },
    ],
    new Map([["newer", { tShirtSize: "XL" as const }]]),
  );
  const change = (id: string) => changes.find((c) => c.user.id === id);

  it("moves details, keeping a newer private value", () => {
    expect(change("both")?.details).toEqual({
      birthYear: 1960,
      tShirtSize: "M",
    });
    expect(change("newer")).toMatchObject({ movesDetails: true, details: {} });
  });

  it("restores the latest paid year from confirmed dues, not donations", () => {
    expect(change("noYear")).toMatchObject({
      lastPaidYear: 2024,
      movesDetails: false,
    });
    expect(change("donor")).toBeUndefined();
  });

  it("skips finished members and lists accounts without access", () => {
    expect(changes).toHaveLength(3);
    expect(withoutAccess.map((u) => u.id)).toEqual(["donor"]);
  });
});
