import { describe, expect, it } from "vitest";

import { parsePayPalOrderSummary } from "../paypal";
import { parseMembershipCustomId } from "../paypalOrderChecks";

describe("parsePayPalOrderSummary", () => {
  it("extracts id, status, amount and currency", () => {
    const order = {
      id: "ORDER123",
      status: "COMPLETED",
      purchase_units: [
        {
          amount: {
            currency_code: "USD",
            value: "100.00",
          },
        },
      ],
    };

    expect(parsePayPalOrderSummary(order)).toEqual({
      id: "ORDER123",
      status: "COMPLETED",
      amount: 100,
      currency: "USD",
    });
  });

  it("throws on missing id", () => {
    expect(() => parsePayPalOrderSummary({ status: "COMPLETED" })).toThrow(
      /missing id/i
    );
  });
});

describe("parseMembershipCustomId", () => {
  // The purposes the site writes in createPayPalOrder.
  it.each([
    ["renew", "full"],
    ["new", "full"],
    ["handicap", "handicap"],
  ])("reads a %s order", (purpose, membershipType) => {
    expect(
      parseMembershipCustomId(`uid1:2026:${membershipType}:${purpose}`),
    ).toEqual({ uid: "uid1", year: 2026, membershipType, purpose });
  });

  it.each(["", "uid1:2026:full", ":2026:full:renew", "uid1::full:renew", "uid1:2026:gold:renew"])(
    "rejects %j",
    (value) => {
      expect(parseMembershipCustomId(value)).toBeNull();
    },
  );
});
