import { describe, expect, it } from "vitest";
import { normalizeCatalogPrice } from "@workspace/db/schema";
import {
  LOYALTY_FLOOR,
  buildLoyaltySnapshot,
  computeLoyaltyProgressFromPayments,
  loyaltyLevel,
  loyaltyLevelLabel,
  loyaltyTimeline,
  nextLoyaltyPrice,
} from "./loyaltyPricing.js";

describe("loyalty ladder", () => {
  it("maps progress to prices from €15.99 down to €10.99 floor", () => {
    expect(nextLoyaltyPrice(15.99, 0)).toBe(15.99);
    expect(nextLoyaltyPrice(15.99, 1)).toBe(14.99);
    expect(nextLoyaltyPrice(15.99, 2)).toBe(13.99);
    expect(nextLoyaltyPrice(15.99, 3)).toBe(12.99);
    expect(nextLoyaltyPrice(15.99, 4)).toBe(11.99);
    expect(nextLoyaltyPrice(15.99, 5)).toBe(10.99);
    expect(nextLoyaltyPrice(15.99, 6)).toBe(10.99);
    expect(nextLoyaltyPrice(15.99, 100)).toBe(LOYALTY_FLOOR);
  });

  it("does not snap loyalty prices through normalizeCatalogPrice sale legacy", () => {
    const price = nextLoyaltyPrice(15.99, 1);
    expect(price).toBe(14.99);
    // Catalog normalize would wrongly snap 14.99 → 15.99 — loyalty must not use it.
    expect(normalizeCatalogPrice(14.99, "sale")).toBe(15.99);
    expect(price).not.toBe(normalizeCatalogPrice(price, "sale"));
  });

  it("maps levels 1–6 (Max)", () => {
    expect(loyaltyLevel(0)).toBe(1);
    expect(loyaltyLevel(1)).toBe(2);
    expect(loyaltyLevel(4)).toBe(5);
    expect(loyaltyLevel(5)).toBe(6);
    expect(loyaltyLevel(9)).toBe(6);
    expect(loyaltyLevelLabel(1)).toBe("Level 1");
    expect(loyaltyLevelLabel(6)).toBe("Level 6 · Max");
  });

  it("builds timeline with current/done/upcoming", () => {
    const steps = loyaltyTimeline(15.99, 2);
    expect(steps).toHaveLength(6);
    expect(steps[0]).toMatchObject({ level: 1, price: 15.99, status: "done" });
    expect(steps[1]).toMatchObject({ level: 2, price: 14.99, status: "done" });
    expect(steps[2]).toMatchObject({ level: 3, price: 13.99, status: "current" });
    expect(steps[3]).toMatchObject({ level: 4, price: 12.99, status: "upcoming" });
    expect(steps[5]).toMatchObject({ level: 6, price: 10.99, status: "upcoming" });
  });

  it("marks floor as current when progress ≥ 5", () => {
    const snap = buildLoyaltySnapshot(7, 15.99, "EUR");
    expect(snap.nextPrice).toBe(10.99);
    expect(snap.atFloor).toBe(true);
    expect(snap.level).toBe(6);
    expect(snap.timeline[5]?.status).toBe("current");
    expect(snap.timeline.filter((s) => s.status === "done")).toHaveLength(5);
  });
});

describe("computeLoyaltyProgressFromPayments (option C)", () => {
  it("counts paid singles + pack credits; excludes free/redemption", () => {
    const progress = computeLoyaltyProgressFromPayments([
      { kind: "vin_report", status: "completed", amount: 15.99 },
      { kind: "vin_report", status: "completed", amount: 0 }, // free coupon
      { kind: "vin_report", status: "pending", amount: 15.99 },
      { kind: "credit_pack", status: "completed", credits: 3, amount: 41.97 },
      { kind: "credit_pack", status: "failed", credits: 5, amount: 64.95 },
      { kind: "credit_redemption", status: "completed", credits: 1, amount: 0 },
      { kind: "vin_report", status: "completed", amount: 14.99 },
    ]);
    // 2 paid singles + 3 pack credits
    expect(progress).toBe(5);
  });

  it("treats null kind as vin_report", () => {
    expect(
      computeLoyaltyProgressFromPayments([
        { kind: null, status: "completed", amount: 15.99 },
      ]),
    ).toBe(1);
  });
});
