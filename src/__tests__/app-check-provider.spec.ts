import type { FirebaseApp } from "firebase/app";
import { ReCaptchaEnterpriseProvider } from "firebase/app-check";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";

import { FailFastRecaptchaProvider } from "@/config/appCheck";

const app = { name: "test" } as FirebaseApp;
const SCRIPT = 'script[src^="https://www.google.com/recaptcha/enterprise.js"]';

type Internals = {
  initialize(app: FirebaseApp): void;
  getToken(isLimitedUse?: boolean): Promise<unknown>;
};
const sdk = ReCaptchaEnterpriseProvider.prototype as unknown as Internals;

describe("FailFastRecaptchaProvider", () => {
  let sdkGetToken: MockInstance<Internals["getToken"]>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(sdk, "initialize").mockImplementation(() => {
      const script = document.createElement("script");
      script.type = "text/plain"; // keeps jsdom from fetching it
      script.src = "https://www.google.com/recaptcha/enterprise.js?render=explicit";
      document.head.appendChild(script);
    });
    // The SDK's behaviour when the script never loads.
    sdkGetToken = vi
      .spyOn(sdk, "getToken")
      .mockImplementation(() => new Promise(() => undefined));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    document.head.innerHTML = "";
  });

  function start() {
    const provider = new FailFastRecaptchaProvider("site-key");
    provider.initialize(app);
    return provider;
  }

  it("returns the SDK's token", async () => {
    const token = { token: "t", expireTimeMillis: 1 };
    sdkGetToken.mockResolvedValue(token);
    await expect(start().getToken()).resolves.toBe(token);
  });

  it("fails at once when the script is blocked, then retries later", async () => {
    const provider = start();
    const pending = provider.getToken();
    document.querySelector(SCRIPT)?.dispatchEvent(new Event("error"));
    await expect(pending).rejects.toThrow(/failed to load/);
    await expect(provider.getToken()).rejects.toThrow(/unavailable/);
    expect(document.querySelector(SCRIPT)).toBeNull();

    vi.advanceTimersByTime(30_000);
    sdkGetToken.mockResolvedValue({ token: "t", expireTimeMillis: 1 });
    await expect(provider.getToken()).resolves.toMatchObject({ token: "t" });
    expect(sdk.initialize).toHaveBeenCalledTimes(2);
  });

  it("gives up when reCAPTCHA never answers", async () => {
    const result = expect(start().getToken()).rejects.toThrow(/timed out/);
    await vi.advanceTimersByTimeAsync(10_000);
    await result;
  });
});

it("the SDK still has the methods the provider overrides", () => {
  expect(sdk.initialize).toBeTypeOf("function");
  expect(sdk.getToken).toBeTypeOf("function");
});
