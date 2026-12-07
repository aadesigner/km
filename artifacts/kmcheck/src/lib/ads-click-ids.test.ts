import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ADS_CLICK_IDS_STORAGE_KEY,
  captureAdsClickIdsFromUrl,
  isCheckoutAdsClickPath,
  maybeCaptureAdsClickIdsFromLocation,
  maybeRestoreAdsClickIdsOnCheckout,
  restoreAdsClickIdsToUrl,
} from "./ads-click-ids";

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

describe("ads-click-ids", () => {
  beforeEach(() => {
    const sessionStorage = memoryStorage();
    vi.stubGlobal("sessionStorage", sessionStorage);
    vi.stubGlobal("window", {
      location: { href: "https://kmcheck.com/en?utm_source=google", search: "?utm_source=google" },
      history: { state: null, replaceState: vi.fn() },
      sessionStorage,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("captures gclid from the landing URL", () => {
    captureAdsClickIdsFromUrl(
      "https://kmcheck.com/en/cars/korea?gclid=test456&utm_source=google",
    );
    expect(sessionStorage.getItem(ADS_CLICK_IDS_STORAGE_KEY)).toContain("test456");
  });

  it("no-ops capture when URL has no ads click ids", () => {
    maybeCaptureAdsClickIdsFromLocation();
    expect(sessionStorage.getItem(ADS_CLICK_IDS_STORAGE_KEY)).toBeNull();
  });

  it("restores gclid on checkout only", () => {
    captureAdsClickIdsFromUrl(
      "https://kmcheck.com/en/cars/korea?gclid=test456&utm_source=google",
    );
    const replaceState = vi.fn();
    vi.stubGlobal("window", {
      location: {
        href: "https://kmcheck.com/en/checkout?vin=ABC",
        search: "?vin=ABC",
      },
      history: { state: null, replaceState },
      sessionStorage,
    });

    expect(isCheckoutAdsClickPath("/en/checkout")).toBe(true);
    expect(isCheckoutAdsClickPath("/en/pricing")).toBe(false);

    maybeRestoreAdsClickIdsOnCheckout("/en/pricing");
    expect(replaceState).not.toHaveBeenCalled();

    maybeRestoreAdsClickIdsOnCheckout("/en/checkout");
    expect(replaceState).toHaveBeenCalledWith(
      null,
      "",
      expect.stringContaining("gclid=test456"),
    );
  });

  it("restoreAdsClickIdsToUrl keeps other params", () => {
    captureAdsClickIdsFromUrl("https://kmcheck.com/en/?gclid=test456");
    const replaceState = vi.fn();
    vi.stubGlobal("window", {
      location: { href: "https://kmcheck.com/en/checkout?vin=X", search: "?vin=X" },
      history: { state: null, replaceState },
      sessionStorage,
    });
    expect(restoreAdsClickIdsToUrl()).toBe(true);
    expect(replaceState.mock.calls[0][2]).toContain("vin=X");
    expect(replaceState.mock.calls[0][2]).toContain("gclid=test456");
  });
});
