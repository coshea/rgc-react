import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import "@testing-library/jest-dom";

const { reloadMock } = vi.hoisted(() => ({ reloadMock: vi.fn() }));

vi.mock("@/utils/chunkLoadRecovery", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/utils/chunkLoadRecovery")>();
  return { ...actual, reloadOnceForChunkFailure: reloadMock };
});

import { RouteErrorBoundary } from "@/components/route-error-boundary";

function Throws({ error }: { error: Error }): never {
  throw error;
}

function renderWithError(error: Error) {
  return render(
    <MemoryRouter>
      <RouteErrorBoundary>
        <Throws error={error} />
      </RouteErrorBoundary>
    </MemoryRouter>,
  );
}

const chunkError = new TypeError(
  "Failed to fetch dynamically imported module: /assets/tournaments-abc.js",
);

describe("RouteErrorBoundary", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    reloadMock.mockClear();
  });

  it("explains that an unvisited page needs a connection when offline", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);

    renderWithError(chunkError);

    expect(
      screen.getByText(/this page isn't saved on this device yet/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /waiting for connection/i }),
    ).toBeDisabled();
  });

  it("hands chunk failures to the deploy recovery reload", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);

    renderWithError(chunkError);

    expect(reloadMock).toHaveBeenCalledWith(chunkError, { report: false });
  });

  it("shows a generic message for other errors", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);

    renderWithError(new Error("boom"));

    expect(
      screen.getByText(/something went wrong loading this page/i),
    ).toBeInTheDocument();
    expect(reloadMock).not.toHaveBeenCalled();
  });
});
