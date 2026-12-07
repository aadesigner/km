import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ADS_CLICK_IDS_STORAGE_KEY,
  captureAdsClickIdsFromUrl,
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
      location: { href: "https://kmcheck.com/en?utm_source=google" },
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

  it("restores gclid when a later URL dropped it but kept utm", () => {
    captureAdsClickIdsFromUrl(
      "https://kmcheck.com/en/cars/korea?gclid=test456&utm_source=google",
    );
    const replaceState = vi.fn();
    vi.stubGlobal("window", {
      location: {
        href: "https://kmcheck.com/en/cars/korea?utm_source=google",
      },
      history: { state: null, replaceState },
      sessionStorage,
    });
    expect(restoreAdsClickIdsToUrl()).toBe(true);
    expect(replaceState).toHaveBeenCalledWith(
      null,
      "",
      expect.stringContaining("gclid=test456"),
    );
    expect(replaceState.mock.calls[0][2]).toContain("utm_source=google");
  });
});
