import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import "@testing-library/jest-dom";

const { addToastMock, trackEventMock } = vi.hoisted(() => ({
  addToastMock: vi.fn(),
  trackEventMock: vi.fn(),
}));

vi.mock("@/providers/toast", () => ({ addToast: addToastMock }));
vi.mock("@/utils/analytics", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/utils/analytics")>();
  return { ...actual, trackEvent: trackEventMock };
});

import { InstallAppPrompt } from "@/components/install-app-prompt";
import { NotificationPermissionPrompt } from "@/components/notification-permission-prompt";
import {
  INSTALL_PROMPT_DISMISSED_KEY,
  useInstallMode,
} from "@/hooks/useInstallPrompt";
import {
  checkForAppUpdate,
  installAppUpdateChecks,
  installInstallPromptCapture,
  resetPwaStateForTests,
} from "@/utils/pwa";

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

function fireBeforeInstallPrompt(outcome: "accepted" | "dismissed") {
  const event = Object.assign(new Event("beforeinstallprompt"), {
    prompt: vi.fn().mockResolvedValue(undefined),
    userChoice: Promise.resolve({ outcome, platform: "web" }),
  });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
}

describe("InstallAppPrompt", () => {
  beforeAll(() => {
    installInstallPromptCapture();
  });

  beforeEach(() => {
    resetPwaStateForTests();
    window.localStorage.clear();
    trackEventMock.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders nothing when the browser can't install and it isn't iOS", () => {
    render(<InstallAppPrompt />);
    expect(screen.queryByText(/get the rgc app/i)).not.toBeInTheDocument();
  });

  it("offers Install once Chrome fires beforeinstallprompt and opens its dialog", async () => {
    render(<InstallAppPrompt />);
    const event = fireBeforeInstallPrompt("accepted");

    expect(screen.getByText(/get the rgc app/i)).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /install/i }));
    });

    expect(event.prompt).toHaveBeenCalledOnce();
    expect(trackEventMock).toHaveBeenCalledWith("pwa_install_accepted", {
      method: "native",
    });
    // The event is single-use, so the banner goes away.
    expect(screen.queryByText(/get the rgc app/i)).not.toBeInTheDocument();
  });

  it("waits while the notifications prompt is on screen", () => {
    const { rerender } = render(
      <>
        <NotificationPermissionPrompt onAllow={vi.fn()} onDismiss={vi.fn()} />
        <InstallAppPrompt />
      </>,
    );
    fireBeforeInstallPrompt("accepted");
    expect(screen.queryByText(/get the rgc app/i)).not.toBeInTheDocument();

    rerender(<InstallAppPrompt />);
    expect(screen.getByText(/get the rgc app/i)).toBeInTheDocument();
  });

  it("snoozes after Not now", () => {
    render(<InstallAppPrompt />);
    fireBeforeInstallPrompt("dismissed");

    fireEvent.click(screen.getByRole("button", { name: /not now/i }));

    expect(screen.queryByText(/get the rgc app/i)).not.toBeInTheDocument();
    expect(
      window.localStorage.getItem(INSTALL_PROMPT_DISMISSED_KEY),
    ).not.toBeNull();
  });

  it("shows Add to Home Screen steps on iPhone Safari", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(IPHONE_UA);
    render(<InstallAppPrompt />);

    expect(screen.getByText(/add to home screen/i)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /install/i }),
    ).not.toBeInTheDocument();
  });

  it("stays hidden inside the installed app", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(IPHONE_UA);
    Object.defineProperty(navigator, "standalone", {
      value: true,
      configurable: true,
    });
    try {
      render(<InstallAppPrompt />);
      expect(screen.queryByText(/get the rgc app/i)).not.toBeInTheDocument();
    } finally {
      Object.defineProperty(navigator, "standalone", {
        value: undefined,
        configurable: true,
      });
    }
  });
});

describe("useInstallMode (Get the App in the menu and settings)", () => {
  beforeEach(() => {
    resetPwaStateForTests();
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("stays available after Not now on the card", () => {
    const { result } = renderHook(() => useInstallMode());
    expect(result.current).toBeNull();

    render(<InstallAppPrompt />);
    fireBeforeInstallPrompt("dismissed");
    fireEvent.click(screen.getByRole("button", { name: /not now/i }));

    expect(screen.queryByText(/get the rgc app/i)).not.toBeInTheDocument();
    expect(result.current).toBe("native");
  });

  it("offers iPhone steps in Safari but nothing inside the installed app", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(IPHONE_UA);
    expect(renderHook(() => useInstallMode()).result.current).toBe("ios");

    vi.spyOn(window, "matchMedia").mockReturnValue({
      matches: true,
    } as MediaQueryList);
    expect(renderHook(() => useInstallMode()).result.current).toBeNull();
  });
});

describe("checkForAppUpdate", () => {
  beforeEach(() => {
    resetPwaStateForTests();
    addToastMock.mockClear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubDeployedBuild(buildId: string) {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ buildId }), { status: 200 }),
        ),
    );
  }

  it("does nothing when the deployed build matches this one", async () => {
    stubDeployedBuild(__APP_BUILD_ID__);
    await expect(checkForAppUpdate()).resolves.toBe(false);
    expect(addToastMock).not.toHaveBeenCalled();
  });

  it("offers a refresh once when a new build is deployed", async () => {
    stubDeployedBuild("rgc-react@99.0.0+abc");
    const registration = { update: vi.fn().mockResolvedValue(undefined) };

    await expect(
      checkForAppUpdate(registration as unknown as ServiceWorkerRegistration),
    ).resolves.toBe(true);
    await checkForAppUpdate();

    expect(registration.update).toHaveBeenCalled();
    expect(addToastMock).toHaveBeenCalledOnce();
    expect(addToastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        timeout: 0,
        action: expect.objectContaining({ label: "Refresh" }),
      }),
    );
  });

  it("checks at launch, not only after the app has been open a while", async () => {
    vi.useFakeTimers();
    try {
      stubDeployedBuild("rgc-react@99.0.0+abc");
      installAppUpdateChecks();
      await vi.advanceTimersByTimeAsync(0);
      expect(addToastMock).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("checks on reconnecting after an offline launch", async () => {
    vi.useFakeTimers();
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      stubDeployedBuild("rgc-react@99.0.0+abc");
      installAppUpdateChecks();
      await vi.advanceTimersByTimeAsync(0);
      expect(fetch).not.toHaveBeenCalled();

      onLine.mockReturnValue(true);
      window.dispatchEvent(new Event("online"));
      await vi.advanceTimersByTimeAsync(0);
      expect(addToastMock).toHaveBeenCalledOnce();
    } finally {
      onLine.mockRestore();
      vi.useRealTimers();
    }
  });

  it("ignores a failed version check", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    await expect(checkForAppUpdate()).resolves.toBe(false);
    expect(addToastMock).not.toHaveBeenCalled();
  });
});
