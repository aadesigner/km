import { describe, expect, it } from "vitest";
import {
  isPokSdkOrderAlreadySettled,
  isPokSdkOrderFailedAttemptStillOpen,
  isPokSdkOrderReusableForGuestCheckout,
  isPokSdkOrderTerminalUnpaid,
  pokSdkOrderLikelyCancelable,
} from "./pokOrderReuse.js";

describe("isPokSdkOrderReusableForGuestCheckout", () => {
  it("allows fresh created orders", () => {
    expect(isPokSdkOrderReusableForGuestCheckout({ id: "a", status: "created" })).toBe(true);
    expect(isPokSdkOrderReusableForGuestCheckout({ id: "a" })).toBe(true);
  });

  it("still remounts created orders even when hasFailedPaymentFlow is true", () => {
    // POK docs: that flag is also true mid-attempt — must not alone force a second charge.
    expect(isPokSdkOrderReusableForGuestCheckout({
      id: "a",
      status: "created",
      hasFailedPaymentFlow: true,
    })).toBe(true);
  });

  it("rejects settled / terminal orders", () => {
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

describe("isPokSdkOrderFailedAttemptStillOpen", () => {
  it("flags created + failed-attempt for cancel-before-recreate", () => {
    expect(isPokSdkOrderFailedAttemptStillOpen({
      id: "a",
      status: "created",
      hasFailedPaymentFlow: true,
    })).toBe(true);
    expect(isPokSdkOrderFailedAttemptStillOpen({ id: "a", status: "created" })).toBe(false);
    expect(isPokSdkOrderFailedAttemptStillOpen({
      id: "a",
      status: "paid",
      hasFailedPaymentFlow: true,
    })).toBe(false);
  });
});

describe("isPokSdkOrderTerminalUnpaid / pokSdkOrderLikelyCancelable", () => {
  it("detects expired and canceled", () => {
    expect(isPokSdkOrderTerminalUnpaid({ id: "a", status: "expired" })).toBe(true);
    expect(isPokSdkOrderTerminalUnpaid({ id: "a", isCanceled: true })).toBe(true);
    expect(isPokSdkOrderTerminalUnpaid({ id: "a", status: "created" })).toBe(false);
  });

  it("respects can.cancel when present", () => {
    expect(pokSdkOrderLikelyCancelable({ id: "a", status: "created", can: { cancel: true } })).toBe(true);
    expect(pokSdkOrderLikelyCancelable({ id: "a", status: "created", can: { cancel: false } })).toBe(false);
    expect(pokSdkOrderLikelyCancelable({ id: "a", status: "paid" })).toBe(false);
  });
});
