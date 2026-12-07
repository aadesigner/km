import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GOOGLE_ADS_PURCHASE_SEND_TO,
  trackGoogleAdsPurchase,
  ensureGtag,
} from "./google-ads";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
  };
}

describe("google-ads helpers", () => {
  beforeEach(() => {
    const sessionStorage = memoryStorage();
    const dataLayer: unknown[] = [];
    const gtag = vi.fn((...args: unknown[]) => {
      dataLayer.push(args);
    });
    vi.stubGlobal("window", { gtag, dataLayer, sessionStorage });
    vi.stubGlobal("sessionStorage", sessionStorage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("ensureGtag creates a stub that queues to dataLayer", () => {
    vi.stubGlobal("window", { dataLayer: undefined, gtag: undefined, sessionStorage: memoryStorage() });
    ensureGtag();
    expect(typeof window.gtag).toBe("function");
    window.gtag!("event", "test");
    expect(window.dataLayer).toEqual([["event", "test"]]);
  });

  it("fires conversion once with value, currency, transaction_id", () => {
    const gtag = window.gtag as ReturnType<typeof vi.fn>;
    const dataLayer = window.dataLayer as unknown[];

    const opts = { transactionId: "ORDER99", value: 15.99, currency: "eur" };
    expect(trackGoogleAdsPurchase(opts)).toBe(true);
    expect(trackGoogleAdsPurchase(opts)).toBe(false);

    expect(gtag).toHaveBeenCalledTimes(1);
    expect(gtag).toHaveBeenCalledWith("event", "conversion", {
      send_to: GOOGLE_ADS_PURCHASE_SEND_TO,
      value: 15.99,
      currency: "EUR",
      transaction_id: "ORDER99",
    });
    expect(dataLayer).toContainEqual({
      event: "purchase",
      value: 15.99,
      currency: "EUR",
      transaction_id: "ORDER99",
    });
  });

  it("does not fire for free/zero value", () => {
    const gtag = window.gtag as ReturnType<typeof vi.fn>;
    expect(trackGoogleAdsPurchase({ transactionId: "FREE1", value: 0, currency: "EUR" })).toBe(false);
    expect(gtag).not.toHaveBeenCalled();
  });

  it("does not throw when gtag is missing — creates stub", () => {
    vi.stubGlobal("window", {
      gtag: undefined,
      dataLayer: undefined,
      sessionStorage: memoryStorage(),
    });
    vi.stubGlobal("sessionStorage", (window as { sessionStorage: Storage }).sessionStorage);
    expect(() =>
      trackGoogleAdsPurchase({ transactionId: "X1", value: 15.99, currency: "EUR" }),
    ).not.toThrow();
    expect(typeof window.gtag).toBe("function");
  });
});
