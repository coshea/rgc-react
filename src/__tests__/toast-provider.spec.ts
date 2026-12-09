/**
 * Verifies the addToast wrapper delegates correctly to the underlying HeroUI v3
 * toast() helper methods based on the `color` argument.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// vi.mock is hoisted to the top of the file, so we must use vi.hoisted()
// to declare any variables referenced inside the factory.
const { toastMock } = vi.hoisted(() => {
  const toastMock = Object.assign(vi.fn(), {
    success: vi.fn(),
    danger: vi.fn(),
    warning: vi.fn(),
  });
  return { toastMock };
});

vi.mock("@heroui/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@heroui/react")>();
  return {
    ...actual,
    toast: toastMock,
  };
});

// Import after mock so the wrapper picks up the mocked toast
import { addToast } from "@/providers/toast";

describe("addToast provider wrapper", () => {
  beforeEach(() => {
    toastMock.mockClear();
    toastMock.success.mockClear();
    toastMock.danger.mockClear();
    toastMock.warning.mockClear();
  });

  it("passes title and color through to HeroUI addToast", () => {
    addToast({ title: "Saved", color: "success" });

    expect(toastMock.success).toHaveBeenCalledOnce();
    expect(toastMock.success).toHaveBeenCalledWith("Saved", undefined);
  });

  it("passes description through when supplied", () => {
    addToast({
      title: "Error",
      description: "Something went wrong",
      color: "danger",
    });

    expect(toastMock.danger).toHaveBeenCalledWith("Error", {
      description: "Something went wrong",
    });
  });

  it("calls toast.warning for warning color", () => {
    addToast({ title: "Heads up", color: "warning" });

    expect(toastMock.warning).toHaveBeenCalledWith("Heads up", undefined);
  });

  it("calls base toast() for default/unrecognized colors", () => {
    addToast({ title: "Info" });

    expect(toastMock).toHaveBeenCalledWith("Info", undefined);
  });
});

describe("addToast options", () => {
  beforeEach(() => {
    toastMock.mockReset();
    Object.assign(toastMock, { close: vi.fn() });
  });

  it("passes timeout and an action that closes its own toast", () => {
    toastMock.mockReturnValue("toast-1");
    const onPress = vi.fn();

    addToast({
      title: "Update",
      timeout: 0,
      action: { label: "Refresh", onPress },
    });

    const [, opts] = toastMock.mock.calls[0];
    expect(opts).toMatchObject({
      timeout: 0,
      actionProps: { children: "Refresh" },
    });

    opts.actionProps.onPress();
    expect(
      (toastMock as unknown as { close: ReturnType<typeof vi.fn> }).close,
    ).toHaveBeenCalledWith("toast-1");
    expect(onPress).toHaveBeenCalledOnce();
  });
});
