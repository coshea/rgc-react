import type { firestore as AdminFirestore } from "firebase-admin";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { verifyAndRecordDonationPayment } from "../verifyAndRecordDonationPayment";
import { verifyAndRecordMembershipPayment } from "../verifyAndRecordMembershipPayment";
import {
  recordPayPalDonationPayment,
  recordPayPalMembershipPayment,
} from "../firestoreMembership";

vi.mock("../firestoreMembership", async () => {
  const actual = await vi.importActual<typeof import("../firestoreMembership")>(
    "../firestoreMembership",
  );

  return {
    ...actual,
    recordPayPalDonationPayment: vi.fn(),
    recordPayPalMembershipPayment: vi.fn(),
  };
});

const recordPayPalDonationPaymentMock = vi.mocked(recordPayPalDonationPayment);
const recordPayPalMembershipPaymentMock = vi.mocked(
  recordPayPalMembershipPayment,
);

// Membership years are checked against today's date.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-03-08T00:00:00Z") });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("verifyAndRecordMembershipPayment", () => {
  beforeEach(() => {
    recordPayPalMembershipPaymentMock.mockReset();
  });

  it("returns ok=false when PayPal status not COMPLETED", async () => {
    // Dependency-inject fetch so PayPal calls are deterministic.
    const fetchImpl: typeof fetch = async (url, _init) => {
      const u = String(url);
      if (u.includes("/v1/oauth2/token")) {
        return new Response(JSON.stringify({ access_token: "token" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (u.includes("/v2/checkout/orders/")) {
        return new Response(
          JSON.stringify({
            id: "ORDER123",
            status: "CREATED",
            purchase_units: [
              {
                custom_id: "uid1:2026:full:renew",
                amount: { currency_code: "USD", value: "100.00" },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("not found", { status: 404 });
    };

    const resp = await verifyAndRecordMembershipPayment({
      uid: "uid1",
      request: {
        orderId: "ORDER123",
        year: 2026,
        membershipType: "full",
        purpose: "renew",
      },
      deps: {
        // db/now not used for non-completed status
        db: {} as unknown as import("firebase-admin").firestore.Firestore,
        now: {} as unknown as import("firebase-admin").firestore.FieldValue,
        paypal: {
          env: "SANDBOX",
          clientId: "id",
          clientSecret: "secret",
          fetchImpl,
        },
      },
    });

    expect(resp.ok).toBe(false);
    expect(resp.paypalStatus).toBe("CREATED");
    expect(resp.amount).toBe(100);
    expect(resp.currency).toBe("USD");
  });

  it("records COMPLETED membership orders without capture", async () => {
    recordPayPalMembershipPaymentMock.mockResolvedValue({ reused: false });

    const fetchImpl: typeof fetch = async (url, init) => {
      const requestUrl = String(url);

      if (requestUrl.includes("/v1/oauth2/token")) {
        return new Response(JSON.stringify({ access_token: "token" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }

      if (
        requestUrl.includes("/v2/checkout/orders/ORDER123") &&
        init?.method === "GET"
      ) {
        return new Response(
          JSON.stringify({
            id: "ORDER123",
            status: "COMPLETED",
            purchase_units: [
              {
                custom_id: "uid1:2026:full:renew",
                amount: { currency_code: "USD", value: "100.00" },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      return new Response("not found", { status: 404 });
    };

    const now = new Date("2026-03-08T00:00:00.000Z");

    const resp = await verifyAndRecordMembershipPayment({
      uid: "uid1",
      request: {
        orderId: "ORDER123",
        year: 2026,
        membershipType: "full",
        purpose: "renew",
      },
      deps: {
        db: {} as unknown as AdminFirestore.Firestore,
        now,
        paypal: {
          env: "SANDBOX",
          clientId: "id",
          clientSecret: "secret",
          fetchImpl,
        },
      },
    });

    expect(recordPayPalMembershipPaymentMock).toHaveBeenCalledWith({
      db: expect.any(Object),
      now,
      payment: {
        uid: "uid1",
        year: 2026,
        membershipType: "full",
        purpose: "renew",
        amount: 100,
        currency: "USD",
        paypalStatus: "COMPLETED",
        orderId: "ORDER123",
      },
    });

    expect(resp).toEqual({
      ok: true,
      reused: false,
      paypalStatus: "COMPLETED",
      amount: 100,
      currency: "USD",
    });
  });

  it("records 'new' membership orders with membershipType 'full' and purpose 'new'", async () => {
    recordPayPalMembershipPaymentMock.mockResolvedValue({ reused: false });

    const fetchImpl: typeof fetch = async (url, init) => {
      const requestUrl = String(url);

      if (requestUrl.includes("/v1/oauth2/token")) {
        return new Response(JSON.stringify({ access_token: "token" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }

      if (
        requestUrl.includes("/v2/checkout/orders/ORDER456") &&
        init?.method === "GET"
      ) {
        return new Response(
          JSON.stringify({
            id: "ORDER456",
            status: "COMPLETED",
            purchase_units: [
              {
                custom_id: "uid2:2026:full:new",
                amount: { currency_code: "USD", value: "150.00" },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      return new Response("not found", { status: 404 });
    };

    const now = new Date("2026-04-01T00:00:00.000Z");

    const resp = await verifyAndRecordMembershipPayment({
      uid: "uid2",
      request: {
        orderId: "ORDER456",
        year: 2026,
        membershipType: "full",
        purpose: "new",
      },
      deps: {
        db: {} as unknown as AdminFirestore.Firestore,
        now,
        paypal: {
          env: "SANDBOX",
          clientId: "id",
          clientSecret: "secret",
          fetchImpl,
        },
      },
    });

    expect(recordPayPalMembershipPaymentMock).toHaveBeenCalledWith({
      db: expect.any(Object),
      now,
      payment: {
        uid: "uid2",
        year: 2026,
        membershipType: "full",
        purpose: "new",
        amount: 150,
        currency: "USD",
        paypalStatus: "COMPLETED",
        orderId: "ORDER456",
      },
    });

    expect(resp).toEqual({
      ok: true,
      reused: false,
      paypalStatus: "COMPLETED",
      amount: 150,
      currency: "USD",
    });
  });

  it("captures APPROVED membership orders and uses the captured COMPLETED status", async () => {
    const requestedUrls: string[] = [];

    recordPayPalMembershipPaymentMock.mockResolvedValue({ reused: false });

    const fetchImpl: typeof fetch = async (url, init) => {
      const requestUrl = String(url);
      requestedUrls.push(`${init?.method ?? "GET"} ${requestUrl}`);

      if (requestUrl.includes("/v1/oauth2/token")) {
        return new Response(JSON.stringify({ access_token: "token" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }

      if (
        requestUrl.includes("/v2/checkout/orders/ORDER123/capture") &&
        init?.method === "POST"
      ) {
        return new Response(
          JSON.stringify({
            id: "ORDER123",
            status: "COMPLETED",
            purchase_units: [
              {
                custom_id: "uid1:2026:full:renew",
                amount: { currency_code: "USD", value: "100.00" },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (
        requestUrl.includes("/v2/checkout/orders/ORDER123") &&
        init?.method === "GET"
      ) {
        return new Response(
          JSON.stringify({
            id: "ORDER123",
            status: "APPROVED",
            purchase_units: [
              {
                custom_id: "uid1:2026:full:renew",
                amount: { currency_code: "USD", value: "100.00" },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      return new Response("not found", { status: 404 });
    };

    const now = new Date("2026-03-08T00:00:00.000Z");

    const resp = await verifyAndRecordMembershipPayment({
      uid: "uid1",
      request: {
        orderId: "ORDER123",
        year: 2026,
        membershipType: "full",
        purpose: "renew",
      },
      deps: {
        db: {} as unknown as AdminFirestore.Firestore,
        now,
        paypal: {
          env: "SANDBOX",
          clientId: "id",
          clientSecret: "secret",
          fetchImpl,
        },
      },
    });

    expect(requestedUrls).toEqual([
      "POST https://api-m.sandbox.paypal.com/v1/oauth2/token",
      "GET https://api-m.sandbox.paypal.com/v2/checkout/orders/ORDER123",
      "POST https://api-m.sandbox.paypal.com/v2/checkout/orders/ORDER123/capture",
    ]);

    expect(recordPayPalMembershipPaymentMock).toHaveBeenCalledWith({
      db: expect.any(Object),
      now,
      payment: {
        uid: "uid1",
        year: 2026,
        membershipType: "full",
        purpose: "renew",
        amount: 100,
        currency: "USD",
        paypalStatus: "COMPLETED",
        orderId: "ORDER123",
      },
    });

    expect(resp).toEqual({
      ok: true,
      reused: false,
      paypalStatus: "COMPLETED",
      amount: 100,
      currency: "USD",
    });
  });
});

describe("verifyAndRecordDonationPayment", () => {
  beforeEach(() => {
    recordPayPalDonationPaymentMock.mockReset();
  });

  it("captures APPROVED orders and uses the captured COMPLETED status", async () => {
    const requestedUrls: string[] = [];

    recordPayPalDonationPaymentMock.mockResolvedValue({ reused: false });

    const fetchImpl: typeof fetch = async (url, init) => {
      const requestUrl = String(url);
      requestedUrls.push(`${init?.method ?? "GET"} ${requestUrl}`);

      if (requestUrl.includes("/v1/oauth2/token")) {
        return new Response(JSON.stringify({ access_token: "token" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }

      if (
        requestUrl.includes("/v2/checkout/orders/ORDER123/capture") &&
        init?.method === "POST"
      ) {
        return new Response(
          JSON.stringify({
            id: "ORDER123",
            status: "COMPLETED",
            purchase_units: [
              { amount: { currency_code: "USD", value: "25.00" } },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (
        requestUrl.includes("/v2/checkout/orders/ORDER123") &&
        init?.method === "GET"
      ) {
        return new Response(
          JSON.stringify({
            id: "ORDER123",
            status: "APPROVED",
            purchase_units: [
              { amount: { currency_code: "USD", value: "25.00" } },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      return new Response("not found", { status: 404 });
    };

    const now = new Date("2026-03-08T00:00:00.000Z");

    const resp = await verifyAndRecordDonationPayment({
      uid: "uid1",
      request: {
        orderId: "ORDER123",
        year: 2026,
      },
      deps: {
        db: {} as unknown as AdminFirestore.Firestore,
        now,
        paypal: {
          env: "SANDBOX",
          clientId: "id",
          clientSecret: "secret",
          fetchImpl,
        },
      },
    });

    expect(requestedUrls).toEqual([
      "POST https://api-m.sandbox.paypal.com/v1/oauth2/token",
      "GET https://api-m.sandbox.paypal.com/v2/checkout/orders/ORDER123",
      "POST https://api-m.sandbox.paypal.com/v2/checkout/orders/ORDER123/capture",
    ]);

    expect(recordPayPalDonationPaymentMock).toHaveBeenCalledWith({
      db: expect.any(Object),
      now,
      payment: {
        uid: "uid1",
        year: 2026,
        amount: 25,
        currency: "USD",
        paypalStatus: "COMPLETED",
        orderId: "ORDER123",
      },
    });

    expect(resp).toEqual({
      ok: true,
      reused: false,
      paypalStatus: "COMPLETED",
      amount: 25,
      currency: "USD",
    });
  });
});

describe("rejected orders", () => {
  const calls: string[] = [];

  /** PayPal holding one APPROVED order with the given purchase unit. */
  function payPalWith(purchaseUnit: Record<string, unknown>, id = "ORDER1") {
    calls.length = 0;
    const fetchImpl: typeof fetch = async (url, init) => {
      calls.push(`${init?.method} ${String(url)}`);
      const body = String(url).includes("/oauth2/token")
        ? { access_token: "token" }
        : {
            id,
            status: String(url).endsWith("/capture") ? "COMPLETED" : "APPROVED",
            purchase_units: [
              {
                amount: { currency_code: "USD", value: "85.00" },
                custom_id: "uid1:2026:full:renew",
                payee: { merchant_id: "CLUB" },
                ...purchaseUnit,
              },
            ],
          };
      return new Response(JSON.stringify(body), { status: 200 });
    };
    return {
      db: {} as unknown as AdminFirestore.Firestore,
      now: new Date(),
      paypal: {
        env: "SANDBOX" as const,
        clientId: "id",
        clientSecret: "secret",
        merchantId: "CLUB",
        fetchImpl,
      },
    };
  }

  const renewal = {
    orderId: "ORDER1",
    year: 2026,
    membershipType: "full" as const,
    purpose: "renew" as const,
  };

  beforeEach(() => {
    recordPayPalMembershipPaymentMock.mockReset();
    recordPayPalMembershipPaymentMock.mockResolvedValue({ reused: false });
    recordPayPalDonationPaymentMock.mockReset();
    recordPayPalDonationPaymentMock.mockResolvedValue({ reused: false });
  });

  it("accepts the member's own order paid to the club", async () => {
    const resp = await verifyAndRecordMembershipPayment({
      uid: "uid1",
      request: renewal,
      deps: payPalWith({}),
    });
    expect(resp.ok).toBe(true);
    expect(recordPayPalMembershipPaymentMock).toHaveBeenCalledOnce();
  });

  it.each([
    ["another member's order", { custom_id: "uid2:2026:full:renew" }, {}],
    ["an order for another year", { custom_id: "uid1:2025:full:renew" }, {}],
    [
      "a handicap order used for full",
      { custom_id: "uid1:2026:handicap:handicap" },
      {},
    ],
    ["an order without a membership label", { custom_id: undefined }, {}],
    ["another currency", { amount: { currency_code: "JPY", value: "85" } }, {}],
    ["an order paid to someone else", { payee: { merchant_id: "OTHER" } }, {}],
    ["an order with no payee", { payee: undefined }, {}],
    ["a far-off year", { custom_id: "uid1:2100:full:renew" }, { year: 2100 }],
    ["a different order ID", {}, { orderId: "order1" }],
  ])(
    "rejects %s without charging or recording it",
    async (_name, unit, req) => {
      const deps = payPalWith(unit);
      await expect(
        verifyAndRecordMembershipPayment({
          uid: "uid1",
          request: { ...renewal, ...req },
          deps,
        }),
      ).rejects.toThrow(/PayPal/);
      expect(calls.some((c) => c.endsWith("/capture"))).toBe(false);
      expect(recordPayPalMembershipPaymentMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["a membership order", {}],
    [
      "another currency",
      { custom_id: undefined, amount: { currency_code: "JPY", value: "85" } },
    ],
    [
      "an order paid to someone else",
      { custom_id: undefined, payee: { merchant_id: "OTHER" } },
    ],
  ])("rejects a donation from %s", async (_name, unit) => {
    await expect(
      verifyAndRecordDonationPayment({
        uid: "uid1",
        request: { orderId: "ORDER1", year: 2026 },
        deps: payPalWith(unit),
      }),
    ).rejects.toThrow(/PayPal/);
    expect(calls.some((c) => c.endsWith("/capture"))).toBe(false);
    expect(recordPayPalDonationPaymentMock).not.toHaveBeenCalled();
  });
});
