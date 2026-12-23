import { describe, expect, it } from "vitest";
import type { ErrorEvent } from "@sentry/react";

import { isDroppedStreamNoise } from "@/config/sentry";

const UNHANDLED = "auto.browser.global_handlers.onunhandledrejection";

function makeEvent(
  value: string,
  { mechanism = UNHANDLED, frames = 0 } = {},
): ErrorEvent {
  return {
    type: undefined,
    exception: {
      values: [
        {
          type: "TypeError",
          value,
          mechanism: { type: mechanism, handled: false },
          stacktrace: frames
            ? { frames: [{ filename: "src/utils/weather.ts", lineno: 40 }] }
            : undefined,
        },
      ],
    },
  };
}

describe("isDroppedStreamNoise", () => {
  it("drops the stackless rejection from a cut Firestore stream", () => {
    expect(isDroppedStreamNoise(makeEvent("Failed to fetch"))).toBe(true);
  });

  it("keeps a failed fetch from app code, which has a stack", () => {
    expect(
      isDroppedStreamNoise(makeEvent("Failed to fetch", { frames: 1 })),
    ).toBe(false);
  });

  it("keeps errors the app captured itself", () => {
    expect(
      isDroppedStreamNoise(makeEvent("Failed to fetch", { mechanism: "generic" })),
    ).toBe(false);
  });

  it("keeps other stackless rejections", () => {
    expect(isDroppedStreamNoise(makeEvent("x is not a function"))).toBe(false);
  });
});
