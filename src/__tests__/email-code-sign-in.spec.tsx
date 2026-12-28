import { act, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { requestMock, signInWithCodeMock, captureMock } = vi.hoisted(() => ({
  requestMock: vi.fn(),
  signInWithCodeMock: vi.fn(),
  captureMock: vi.fn(),
}));

vi.mock("@/config/firebase", () => ({ functions: {} }));
vi.mock("@/api/signInCode", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/signInCode")>()),
  requestSignInCode: requestMock,
}));
vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ signInWithCode: signInWithCodeMock }),
}));
vi.mock("@sentry/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sentry/react")>()),
  captureException: captureMock,
}));

import {
  EmailCodeSignIn,
  PENDING_CODE_KEY,
} from "@/components/email-code-sign-in";

const EMAIL = "pat@example.com";
const refusal = (reason: string) =>
  Object.assign(new Error(reason), { details: { reason } });

const show = () =>
  render(
    <MemoryRouter>
      <EmailCodeSignIn />
    </MemoryRouter>,
  );
const codeInput = () => screen.getByRole("textbox", { name: /6-digit code/i });

async function askForCode() {
  fireEvent.change(screen.getByLabelText("Email Address"), {
    target: { value: EMAIL },
  });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Email Me a Code" }));
  });
}

async function enterCode(code: string) {
  await act(async () => {
    fireEvent.change(codeInput(), { target: { value: code } });
  });
}

describe("EmailCodeSignIn", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // jsdom lacks this; the code input uses it.
    document.elementFromPoint ??= () => null;
    window.localStorage.clear();
    requestMock.mockReset().mockResolvedValue(undefined);
    signInWithCodeMock.mockReset().mockResolvedValue(undefined);
    captureMock.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("emails a code and signs in as soon as all six digits are in", async () => {
    show();
    await askForCode();
    expect(requestMock).toHaveBeenCalledWith(EMAIL);

    await enterCode("012345");
    expect(signInWithCodeMock).toHaveBeenCalledExactlyOnceWith(EMAIL, "012345");
    expect(window.localStorage.getItem(PENDING_CODE_KEY)).toBeNull();
  });

  it("comes back to the code entry after the app was closed", async () => {
    const { unmount } = show();
    await askForCode();
    unmount();

    show();
    expect(codeInput()).toBeInTheDocument();
    expect(screen.getByText(EMAIL)).toBeInTheDocument();
  });

  it("starts over once the code has expired", async () => {
    window.localStorage.setItem(
      PENDING_CODE_KEY,
      JSON.stringify({ email: EMAIL, sentAt: Date.now() - 10 * 60_000 }),
    );
    show();
    expect(screen.getByLabelText("Email Address")).toBeInTheDocument();
  });

  it.each([
    ["wrong-code", /isn't right/],
    ["expired-code", /no longer valid/],
  ])("explains %s and clears the code", async (reason, message) => {
    signInWithCodeMock.mockRejectedValue(refusal(reason));
    show();
    await askForCode();
    await enterCode("111111");
    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(codeInput()).toHaveValue("");
    expect(captureMock).not.toHaveBeenCalled();
  });

  it("lets you ask for a new code after a minute", async () => {
    show();
    await askForCode();
    expect(screen.getByRole("button", { name: /new code in/i })).toBeDisabled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(61_000);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send a new code" }));
    });
    expect(requestMock).toHaveBeenCalledTimes(2);
  });

  it("goes to the code entry when a code was sent moments ago", async () => {
    requestMock.mockRejectedValue(refusal("too-soon"));
    show();
    await askForCode();
    expect(codeInput()).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/just sent/);
  });

  it("stays on the email step at the hourly limit", async () => {
    requestMock.mockRejectedValue(refusal("too-many-codes"));
    show();
    await askForCode();
    expect(screen.getByRole("alert")).toHaveTextContent(/too many codes/i);
    expect(screen.getByLabelText("Email Address")).toHaveValue(EMAIL);
  });

  it("reports an unexpected failure without showing its text", async () => {
    signInWithCodeMock.mockRejectedValue(new Error("signBlob denied"));
    show();
    await askForCode();
    await enterCode("111111");
    expect(screen.getByRole("alert")).toHaveTextContent(/something went wrong/i);
    expect(captureMock).toHaveBeenCalledOnce();
  });
});
