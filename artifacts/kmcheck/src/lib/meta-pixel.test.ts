import { afterEach, describe, expect, it, vi } from "vitest";
import {
  trackMetaViewContent,
  trackMetaInitiateCheckout,
  trackMetaPurchase,
} from "./meta-pixel";

describe("meta-pixel helpers", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    try {
      sessionStorage.clear();
    } catch {
      /* ignore */
    }
  });

  it("no-ops when fbq is missing", () => {
    vi.stubGlobal("window", { ...window, fbq: undefined });
    expect(() => trackMetaViewContent("WVWZZZ3CZWE123456")).not.toThrow();
  });

  it("fires ViewContent with VIN product payload once per VIN", () => {
    const fbq = vi.fn();
    vi.stubGlobal("window", { ...window, fbq });
    trackMetaViewContent("WVWZZZ3CZWE123456");
    trackMetaViewContent("WVWZZZ3CZWE123456");
    expect(fbq).toHaveBeenCalledTimes(1);
    expect(fbq).toHaveBeenCalledWith("track", "ViewContent", {
      content_name: "VIN report",
      content_ids: ["WVWZZZ3CZWE123456"],
      content_type: "product",
    });
  });

  it("fires InitiateCheckout with eventID", () => {
    const fbq = vi.fn();
    vi.stubGlobal("window", { ...window, fbq });
    trackMetaInitiateCheckout({
      value: 9.99,
      currency: "eur",
      vin: "WVWZZZ3CZWE123456",
      orderOrSessionId: "ORDER123",
      paymentMethod: "paypal",
    });
    expect(fbq).toHaveBeenCalledWith(
      "track",
      "InitiateCheckout",
      {
        value: 9.99,
        currency: "EUR",
        content_ids: ["WVWZZZ3CZWE123456"],
        num_items: 1,
        payment_method: "paypal",
      },
      { eventID: "ic_ORDER123" },
    );
  });

  it("dedupes Purchase via sessionStorage", () => {
    const fbq = vi.fn();
    vi.stubGlobal("window", { ...window, fbq });
    const opts = {
      orderId: "PAYPAL1",
      value: 12.5,
      currency: "EUR",
      vin: "WVWZZZ3CZWE123456",
    };
    trackMetaPurchase(opts);
    trackMetaPurchase(opts);
    expect(fbq).toHaveBeenCalledTimes(1);
    expect(fbq).toHaveBeenCalledWith(
      "track",
      "Purchase",
      {
        value: 12.5,
        currency: "EUR",
        content_ids: ["WVWZZZ3CZWE123456"],
        content_type: "product",
      },
      { eventID: "purchase_PAYPAL1" },
    );
  });
});
