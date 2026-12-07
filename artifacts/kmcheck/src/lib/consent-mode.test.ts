import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CONSENT_STORAGE_KEY,
  applyConsentDefaults,
  consentAcceptAll,
  readStoredConsent,
  resetConsentDefaultsApplied,
  updateGoogleConsent,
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

  it("defaults to denied when nothing stored", () => {
    const gtag = window.gtag as ReturnType<typeof vi.fn>;
    applyConsentDefaults();
    applyConsentDefaults();
    expect(gtag).toHaveBeenCalledTimes(1);
    expect(gtag).toHaveBeenCalledWith(
      "consent",
      "default",
      expect.objectContaining({
        ad_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied",
        analytics_storage: "denied",
        wait_for_update: 500,
      }),
    );
  });

  it("persists and updates granted consent", () => {
    const gtag = window.gtag as ReturnType<typeof vi.fn>;
    const dataLayer = window.dataLayer as unknown[];
    updateGoogleConsent(consentAcceptAll());
    expect(readStoredConsent()).toEqual(consentAcceptAll());
    expect(gtag).toHaveBeenCalledWith("consent", "update", consentAcceptAll());
    expect(dataLayer.some((e) => (e as { event?: string }).event === "consent_update")).toBe(true);
    expect(localStorage.getItem(CONSENT_STORAGE_KEY)).toBeTruthy();
  });
});
