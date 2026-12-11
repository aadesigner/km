import { describe, expect, it } from "vitest";
import {
  isPokSdkOrderAlreadySettled,
  isPokSdkOrderReusableForGuestCheckout,
} from "./pokOrderReuse.js";

describe("isPokSdkOrderReusableForGuestCheckout", () => {
  it("allows fresh created orders", () => {
    expect(isPokSdkOrderReusableForGuestCheckout({ id: "a", status: "created" })).toBe(true);
    expect(isPokSdkOrderReusableForGuestCheckout({ id: "a" })).toBe(true);
  });

  it("rejects failed / terminal orders", () => {
    expect(isPokSdkOrderReusableForGuestCheckout({
      id: "a",
      status: "created",
      hasFailedPaymentFlow: true,
    })).toBe(false);
    expect(isPokSdkOrderReusableForGuestCheckout({ id: "a", isCompleted: true })).toBe(false);
    expect(isPokSdkOrderReusableForGuestCheckout({ id: "a", status: "expired" })).toBe(false);
    expect(isPokSdkOrderReusableForGuestCheckout({ id: "a", status: "paid" })).toBe(false);
    expect(isPokSdkOrderReusableForGuestCheckout({ id: "a", isCanceled: true })).toBe(false);
  });
});

describe("isPokSdkOrderAlreadySettled", () => {
  it("detects completed / paid / awaiting_capture", () => {
    expect(isPokSdkOrderAlreadySettled({ id: "a", isCompleted: true })).toBe(true);
    expect(isPokSdkOrderAlreadySettled({ id: "a", status: "paid" })).toBe(true);
    expect(isPokSdkOrderAlreadySettled({ id: "a", status: "awaiting_capture" })).toBe(true);
    expect(isPokSdkOrderAlreadySettled({ id: "a", status: "created" })).toBe(false);
    expect(isPokSdkOrderAlreadySettled({ id: "a", hasFailedPaymentFlow: true })).toBe(false);
  });
});
