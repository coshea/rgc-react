import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentReference } from "firebase/firestore";

const { onSnapshot } = vi.hoisted(() => ({ onSnapshot: vi.fn() }));
vi.mock("firebase/firestore", () => ({ onSnapshot }));
vi.mock("@sentry/react", () => ({ captureException: vi.fn() }));

import { onLiveSnapshot } from "@/api/liveSnapshot";
import {
  markAppCheckFailed,
  markAppCheckSucceeded,
} from "@/utils/appCheckRecovery";
import { subscribeWithAuthRetry } from "@/utils/firebaseErrors";

const target = {} as DocumentReference;
const denied = { code: "permission-denied" };
const unsubscribe = vi.fn();

const refuse = (error: unknown = denied) => onSnapshot.mock.lastCall?.[2](error);
const recover = () => {
  markAppCheckFailed();
  markAppCheckSucceeded();
  vi.runAllTimers();
};

describe("onLiveSnapshot", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    unsubscribe.mockReset();
    onSnapshot.mockReset().mockReturnValue(unsubscribe);
  });

  it("starts a refused listener again when App Check recovers", () => {
    const next = vi.fn();
    const error = vi.fn();
    const stop = onLiveSnapshot(target, next, error);
    refuse();
    expect(error).toHaveBeenCalledWith(denied);
    expect(onSnapshot).toHaveBeenCalledTimes(1);

    recover();
    expect(onSnapshot).toHaveBeenCalledTimes(2);
    onSnapshot.mock.lastCall?.[1]("snap");
    expect(next).toHaveBeenCalledWith("snap");

    recover(); // it works now, so it must not be started twice
    expect(onSnapshot).toHaveBeenCalledTimes(2);
    stop();
  });

  it("leaves working, failed and stopped listeners alone", () => {
    const stopWorking = onLiveSnapshot(target, vi.fn(), vi.fn());
    const stopFailed = onLiveSnapshot(target, vi.fn(), vi.fn());
    refuse({ code: "unavailable" });
    const stop = onLiveSnapshot(target, vi.fn(), vi.fn());
    refuse();
    stop();

    recover();
    expect(onSnapshot).toHaveBeenCalledTimes(3);
    stopWorking();
    stopFailed();
  });

  it("starts again when another tab recovers", () => {
    const stop = onLiveSnapshot(target, vi.fn(), vi.fn());
    refuse();
    window.dispatchEvent(
      new StorageEvent("storage", { key: "rgc:app-check-recovered-at" }),
    );
    expect(onSnapshot).toHaveBeenCalledTimes(2);
    stop();
  });

  it("starts only once after the sign-in retries have run out", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const stop = subscribeWithAuthRetry("test", (onError) =>
      onLiveSnapshot(target, vi.fn(), onError),
    );
    for (let i = 0; i < 4; i++) {
      refuse();
      vi.runAllTimers();
    }
    expect(onSnapshot).toHaveBeenCalledTimes(4);

    recover();
    expect(onSnapshot).toHaveBeenCalledTimes(5);
    stop();
  });
});
