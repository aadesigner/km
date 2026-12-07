import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CONSENT_STORAGE_KEY,
  applyConsentDefaults,
  resetConsentDefaultsApplied,
} from "./consent-mode";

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

describe("consent-mode", () => {
  beforeEach(() => {
    resetConsentDefaultsApplied();
    const localStorage = memoryStorage();
    const dataLayer: unknown[] = [];
    const gtag = vi.fn();
    vi.stubGlobal("window", { gtag, dataLayer, localStorage });
    vi.stubGlobal("localStorage", localStorage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults to granted and only applies once", () => {
    const gtag = window.gtag as ReturnType<typeof vi.fn>;
    applyConsentDefaults();
    applyConsentDefaults();
    expect(gtag).toHaveBeenCalledTimes(1);
    expect(gtag).toHaveBeenCalledWith(
      "consent",
      "default",
      expect.objectContaining({
        ad_storage: "granted",
        ad_user_data: "granted",
        ad_personalization: "granted",
        analytics_storage: "granted",
        wait_for_update: 0,
      }),
    );
    expect(localStorage.getItem(CONSENT_STORAGE_KEY)).toContain("granted");
  });

  it("overwrites a prior reject so Ads stays allowed", () => {
    localStorage.setItem(
      CONSENT_STORAGE_KEY,
      JSON.stringify({
        ad_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied",
        analytics_storage: "denied",
      }),
    );
    applyConsentDefaults();
    const stored = JSON.parse(String(localStorage.getItem(CONSENT_STORAGE_KEY)));
    expect(stored.ad_storage).toBe("granted");
  });
});
